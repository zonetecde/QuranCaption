import type { Style, StyleKeyframe, StyleName, StylesData } from '$lib/classes/styles';
import { interpolateKeyframeColor } from '$lib/classes/styles/styleRuntime';
import type { Project } from '$lib/classes/project/Project';
import { CustomClip, type Clip } from '$lib/classes/timeline/clips/Clip.svelte';
import { sampleCurve } from '$lib/core/keyframes';
import { normalizeTimeMs } from '$lib/core/time';
import { projectOf } from '../session/projectSession';

type Bounds = Pick<Clip, 'startTime' | 'endTime'>;

/**
 * Garde la courbe visible du fragment, y compris les valeurs interpolées aux coupes.
 * @param {StyleKeyframe[]} keys Clés absolues avant montage.
 * @param {Style | undefined} style Propriété animée.
 * @param {Bounds} bounds Bornes finales du fragment.
 * @param {number} delta Décalage de la source en millisecondes.
 * @returns {StyleKeyframe[]} Clés indépendantes dans le repère du montage.
 */
function retimeKeys(
	keys: StyleKeyframe[],
	style: Style | undefined,
	bounds: Bounds,
	delta: number
): StyleKeyframe[] {
	if (!keys.length) return [];
	const start = normalizeTimeMs(bounds.startTime - delta);
	const end = normalizeTimeMs(bounds.endTime - delta);
	const kept = keys.filter(({ time }) => time >= start && time <= end);
	const color = style?.valueType === 'color' ? interpolateKeyframeColor : undefined;
	if (keys[0].time < start && kept[0]?.time !== start)
		kept.unshift({ time: start, value: sampleCurve(keys, start, keys[0].value, color) });
	if (keys.at(-1)!.time > end && kept.at(-1)?.time !== end)
		kept.push({ time: end, value: sampleCurve(keys, end, keys[0].value, color) });
	return kept.map(({ time, value }, i) => ({
		time: normalizeTimeMs(time + delta),
		value,
		...(!i && keys[0].easing ? { easing: keys[0].easing } : {})
	}));
}

/**
 * @param {Style[]} styles Propriétés du texte et du composite.
 * @param {Bounds} bounds Bornes du fragment après montage.
 * @param {number} delta Décalage en millisecondes.
 * @returns {void}
 */
export function retimeStyleKeys(styles: Style[], bounds: Bounds, delta: number): void {
	for (const style of styles) {
		if (style.keyframes.length) style.keyframes = retimeKeys(style.keyframes, style, bounds, delta);
		if (style.valueType === 'composite' && Array.isArray(style.value))
			retimeStyleKeys(style.value as Style[], bounds, delta);
	}
}

/**
 * @param {StylesData} target Cible de sous-titres ou traduction.
 * @param {StylesData['overrideKeyframes'][number]} keys Courbes locales avant montage.
 * @param {Bounds & {id: number}} clip Destination des courbes.
 * @param {number} [delta] Décalage en millisecondes.
 * @returns {void}
 */
export function applyLocalKeys(
	target: StylesData,
	keys: StylesData['overrideKeyframes'][number],
	clip: Bounds & { id: number },
	delta = 0
): void {
	target.overrideKeyframes[clip.id] = Object.fromEntries(
		Object.entries(keys).map(([name, frames]) => [
			name,
			retimeKeys(frames, target.findStyle(name as StyleName), clip, delta)
		])
	);
}

/**
 * Recale les surcharges lors des éditions directes sur la piste de sous-titres.
 * @param {Clip} clip Segment d'origine avec ses nouvelles bornes.
 * @param {number} [delta] Décalage en millisecondes.
 * @param {Clip} [right] Seconde moitié d'une coupe.
 * @returns {void}
 */
export function retimeSubtitleStyles(clip: Clip, delta = 0, right?: Clip): void {
	for (const target of projectOf(clip)?.content.videoStyle.styles ?? []) {
		const keys = target.overrideKeyframes[clip.id];
		if (right && target.quickPresets[clip.id])
			target.quickPresets[right.id] = { ...target.quickPresets[clip.id] };
		if (right && target.overrides[clip.id])
			target.overrides[right.id] = { ...target.overrides[clip.id] };
		if (!keys) continue;
		if (right) applyLocalKeys(target, keys, right);
		if (
			!delta &&
			!Object.values(keys).some(
				(frames) =>
					frames.length && (frames[0].time < clip.startTime || frames.at(-1)!.time > clip.endTime)
			)
		)
			continue;
		applyLocalKeys(target, keys, clip, delta);
	}
}

/**
 * Recale le projet après un rognage, une fois les clips hors plage retirés.
 * @param {Project} project Projet rogné.
 * @param {number} start Début de la plage d'origine en millisecondes.
 * @param {number} end Fin de la plage d'origine en millisecondes.
 * @returns {void}
 */
export function cropTimelineStyles(project: Project, start: number, end: number): void {
	const { timeline, videoStyle } = project.content;
	const bounds = { startTime: 0, endTime: end - start };
	const kept = new Map<number, Clip>();
	for (const track of timeline.tracks) {
		for (const clip of track.clips) {
			kept.set(clip.id, clip);
			if (clip instanceof CustomClip && clip.category)
				retimeStyleKeys(clip.category.styles, clip, -start);
		}
	}
	for (const target of videoStyle.styles) {
		for (const category of target.categories) retimeStyleKeys(category.styles, bounds, -start);
		for (const id of Object.keys(target.quickPresets).map(Number))
			if (!kept.has(id)) delete target.quickPresets[id];
		for (const id of Object.keys(target.overrides).map(Number))
			if (!kept.has(id)) delete target.overrides[id];
		for (const id of Object.keys(target.overrideKeyframes).map(Number)) {
			const clip = kept.get(id);
			if (!clip) delete target.overrideKeyframes[id];
			else
				applyLocalKeys(
					target,
					target.overrideKeyframes[id],
					clip.endTime ? clip : { ...bounds, id },
					-start
				);
		}
	}
}
