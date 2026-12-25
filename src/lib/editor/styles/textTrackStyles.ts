import type { History } from '$lib/core/History';
import { TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
import type { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Style } from '$lib/classes/styles';
import type { TextSelection } from '../selection/textSelection.svelte';

export const selections = new WeakMap<Project, TextSelection>();

/** @param {CustomTextClip} clip Texte de la piste.
 * @returns {Style[]} Propriétés directes et typographiques, sans le contenu. */
function appearance(clip: CustomTextClip): Style[] {
	return (
		clip.category?.styles.flatMap((style) =>
			style.id === 'text'
				? []
				: style.valueType === 'composite'
					? (style.value as Style[])
					: [style]
		) ?? []
	);
}

/**
 * @param {Project} project Projet actif.
 * @param {string} layer Calque sélectionné.
 * @returns {CustomTextClip | undefined} Texte éditable du calque.
 */
export function customTextClip(project: Project, layer: string): CustomTextClip | undefined {
	if (!layer.startsWith('custom:')) return;
	const id = Number(layer.slice(7));
	for (const track of project.content.timeline.tracks) {
		if (track.type !== TrackType.CustomClip) continue;
		const clip = track.getClipById(id);
		if (clip) return clip as CustomTextClip;
	}
}

/**
 * @param {CustomTextClip} clip Texte sélectionné.
 * @param {Style} style Propriété locale à réinitialiser dans la commande courante.
 * @returns {void} Rétablit la dernière valeur de piste et son animation.
 */
export function resetTextOverride(clip: CustomTextClip, style: Style): void {
	const base = clip.inheritedStyles.find((s) => s.id === style.id);
	if (!base) return;
	style.value = base.value;
	style.quickPreset = base.quickPreset;
	style.keyframes = base.keyframes;
	clip.inheritedStyles = clip.inheritedStyles.filter((s) => s !== base);
}

/**
 * Partage les seules propriétés éditées dans la commande, avant son inscription dans l'historique.
 * @param {Project} project Document actif.
 * @param {ReadonlyMap<object, ReadonlyMap<PropertyKey, unknown>>} changes Champs touchés.
 * @param {History} history Journal propriétaire des tableaux observés.
 * @returns {void}
 */
export function syncTextTrackStyles(
	project: Project,
	changes: ReadonlyMap<object, ReadonlyMap<PropertyKey, unknown>>,
	history: History
): void {
	const selection = selections.get(project);
	if (!selection?.layer?.startsWith('custom:')) return;
	const id = Number(selection.layer.slice(7));
	const track = project.content.timeline.tracks.find(
		(t) => t.type === TrackType.CustomClip && t.getClipById(id)
	);
	if (!track || track.locked) return;
	const source = track.getClipById(id) as CustomTextClip;
	if (
		changes.get(source)?.has('startTime') ||
		changes.get(source)?.has('endTime') ||
		changes.get(source)?.has('inheritedStyles') ||
		project.content.layerFlags[selection.layer]?.locked
	)
		return;
	// Les mutations de tableaux sont enregistrées sur leur cible, avant observation.
	const touched = new Map(
		[...changes].map(([target, fields]) => [history.identity(target), fields])
	);
	for (const actual of appearance(source)) {
		const inherited = source.inheritedStyles.find((s) => s.id === actual.id);
		const style = selection.localText ? actual : (inherited ?? actual);
		const fields = changes.get(style);
		const keys =
			fields?.has('keyframes') ||
			touched.has(style.keyframes) ||
			style.keyframes.some((k) => touched.has(k));
		if (!fields?.has('value') && !fields?.has('quickPreset') && !keys) continue;
		if (selection.localText) {
			if (inherited) continue;
			const base = style.clone();
			if (fields?.has('value')) base.value = fields.get('value') as Style['value'];
			if (fields?.has('quickPreset'))
				base.quickPreset = fields.get('quickPreset') as Style['quickPreset'];
			// Les clés peuvent être remplacées, ajoutées ou modifiées en place.
			if (keys) {
				const frames = (fields?.get('keyframes') ?? style.keyframes) as Style['keyframes'];
				const previous = touched.get(history.identity(frames));
				const length = Number(previous?.get('length') ?? frames.length);
				base.keyframes = Array.from({ length }, (_, i) => {
					const frame = (previous?.get(String(i)) ?? frames[i]) as Style['keyframes'][number];
					const before = touched.get(history.identity(frame));
					const easing = before?.has('easing') ? before.get('easing') : frame.easing;
					return {
						...(typeof easing === 'string' ? { easing: easing as typeof frame.easing } : {}),
						time: Number(before?.get('time') ?? frame.time),
						value: (before?.get('value') ?? frame.value) as Style['value']
					};
				});
			}
			source.inheritedStyles.push(base);
			continue;
		}
		for (const clip of track.clips as CustomTextClip[]) {
			if (clip === source || project.content.layerFlags['custom:' + clip.id]?.locked) continue;
			const target =
				clip.inheritedStyles.find((s) => s.id === style.id) ??
				appearance(clip).find((s) => s.id === style.id);
			if (!target) continue;
			if (fields?.has('value'))
				target.value =
					typeof style.value === 'object' ? JSON.parse(JSON.stringify(style.value)) : style.value;
			if (fields?.has('quickPreset'))
				target.quickPreset = style.quickPreset && JSON.parse(JSON.stringify(style.quickPreset));
			if (keys)
				target.keyframes = style.keyframes.map((k) => ({
					...k,
					time: Math.max(0, clip.startTime + (k.time - source.startTime))
				}));
		}
	}
}
