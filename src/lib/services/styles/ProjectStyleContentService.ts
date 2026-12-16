import { CustomTextClip, type CustomClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { TrackType } from '$lib/classes/enums';
import { saveText, readText } from '$lib/classes/styles/styleDocument';
import { CustomTextTrack } from '$lib/classes/timeline/tracks';
import type { Style, StyleName } from '$lib/classes/styles';
import type { RawCategoryDefinition, RawStyleDefinition } from './StyleDefinitionCatalog';
import { getTimedOverlayRangesFromStyles } from './TimedOverlayRanges';

/**
 * Retourne les contenus personnalisés stylés d'un projet.
 * @param {ProjectContent} projectContent Projet propriétaire des contenus.
 * @returns {CustomClip[]} Clips personnalisés du projet.
 */
export function getCustomStyleClips(projectContent: ProjectContent): CustomClip[] {
	return projectContent.timeline.tracks
		.filter((track) => track.type === TrackType.CustomClip)
		.flatMap((track) => track.clips as CustomClip[]);
}

/**
 * Complète le schéma des contenus personnalisés sans écraser les valeurs existantes.
 * @param {ProjectContent} projectContent Projet à mettre à niveau.
 * @param {RawCategoryDefinition} defaults Catégorie textuelle par défaut.
 * @param {RawStyleDefinition[]} compositeDefaults Valeurs composites par défaut.
 * @param {(definition: RawStyleDefinition) => Style} createStyle Fabrique du modèle propriétaire.
 * @returns {boolean} `true` si le projet a été complété.
 */
export function ensureCustomStyleSchema(
	projectContent: ProjectContent,
	defaults: RawCategoryDefinition,
	compositeDefaults: RawStyleDefinition[],
	createStyle: (definition: RawStyleDefinition) => Style
): boolean {
	let hasChanges = false;
	for (const clip of getCustomStyleClips(projectContent)) {
		if (!clip.category) continue;
		const stylesToEnsure = defaults.styles ?? [];
		for (const defaultStyle of stylesToEnsure) {
			if (defaultStyle.id === 'custom-text-composite') {
				const suffix = clip.category.id.startsWith('custom-text-')
					? clip.category.id.slice('custom-text-'.length)
					: '';
				const resolvedId = suffix ? `custom-text-composite-${suffix}` : defaultStyle.id;
				const exists = clip.category.styles.some(
					(style) =>
						style.id === defaultStyle.id ||
						style.id === resolvedId ||
						style.id.startsWith('custom-text-composite-')
				);
				if (!exists) {
					clip.category.styles.push(
						createStyle({
							...defaultStyle,
							id: resolvedId,
							value: compositeDefaults.map(createStyle)
						})
					);
					hasChanges = true;
				}
				continue;
			}

			if (!clip.category.styles.some((style) => style.id === defaultStyle.id)) {
				clip.category.styles.push(createStyle(defaultStyle));
				hasChanges = true;
			}
		}
	}
	return hasChanges;
}

/**
 * Retourne les valeurs d'un style composite appartenant à un texte personnalisé.
 * @param {ProjectContent} projectContent Projet à parcourir.
 * @param {string} compositeStyleId Identifiant composite recherché.
 * @returns {Style[]} Valeurs composites ou liste vide.
 */
export function getCustomCompositeStyles(
	projectContent: ProjectContent,
	compositeStyleId: string
): Style[] {
	for (const clip of getCustomStyleClips(projectContent)) {
		if (!(clip instanceof CustomTextClip)) continue;
		const style = clip.category?.getStyle(compositeStyleId as StyleName);
		if (style) return style.value as Style[];
	}
	return [];
}

/**
 * Sérialise uniquement les contenus personnalisés inclus dans un preset.
 * @param {ProjectContent} projectContent Projet source.
 * @param {Set<number>} includedClipIds Identifiants à inclure.
 * @returns {Array<Record<string, unknown>>} Clips sérialisés compatibles avec le format existant.
 */
export function exportCustomStyleClips(
	projectContent: ProjectContent,
	includedClipIds: Set<number>
): Array<Record<string, unknown>> {
	return getCustomStyleClips(projectContent)
		.filter((clip) => includedClipIds.has(clip.id))
		.map((clip) => ({
			type: 'Custom Text',
			id: clip.id,
			startTime: clip.startTime,
			endTime: clip.endTime,
			category: saveText(clip.category!)
		}));
}

/** @param {Record<string,unknown>} raw Données du clip. @param {number} duration Durée du montage.
 * @param {number} fade Ancien fondu. @param {boolean} [fresh] Nouvelle instance de preset.
 * @returns {CustomTextClip[]} Une occurrence indépendante par intervalle historique. */
export function readTextClips(
	raw: Record<string, unknown>,
	duration: number,
	fade: number,
	fresh = false
): CustomTextClip[] {
	const category = (raw.category ?? {}) as Record<string, unknown>;
	const legacy = category.styles as { id: string; value: unknown }[] | undefined;
	const ranges = legacy?.find((s) => s.id === 'always-show')?.value
		? [{ startTime: 0, endTime: duration || Number(raw.endTime) || 3000 }]
		: getTimedOverlayRangesFromStyles(legacy ?? []);
	if (!ranges.length)
		ranges.push({ startTime: Number(raw.startTime ?? 0), endTime: Number(raw.endTime ?? 3000) });
	return ranges.map(({ startTime, endTime }, index) => {
		if (
			!Number.isFinite(startTime) ||
			!Number.isFinite(endTime) ||
			endTime <= startTime ||
			startTime < 0
		)
			throw new TypeError('Invalid text interval');
		const copy = fresh || index > 0;
		const clip = new CustomTextClip(readText(category, fade, copy), startTime, endTime);
		if (!copy && typeof raw.id === 'number') clip.id = raw.id;
		if (!fresh && typeof raw.audioClipId === 'number') clip.audioClipId = raw.audioClipId;
		if (!copy && typeof raw.linkId === 'number') clip.linkId = raw.linkId;
		return clip;
	});
}

/**
 * Importe des contenus personnalisés sérialisés dans un projet.
 * @param {ProjectContent} projectContent Projet cible.
 * @param {Array<Record<string, unknown>>} rawClips Clips issus d'un preset existant.
 * @param {number} fade Ancienne durée de fondu. @returns {Map<string,string[]>} Correspondances de calques.
 */
export function importCustomStyleClips(
	projectContent: ProjectContent,
	rawClips: Array<Record<string, unknown>>,
	fade: number
): Map<string, string[]> {
	const ids = new Map<string, string[]>();
	const { timeline } = projectContent;
	const duration = timeline.getLongestTrackDuration().ms;
	for (const raw of rawClips) {
		const clips = readTextClips(raw, duration, fade, true);
		ids.set(
			'custom:' + raw.id,
			clips.map((clip) => 'custom:' + clip.id)
		);
		for (const clip of clips) {
			let track = timeline.tracks.find(
				(t) =>
					t instanceof CustomTextTrack &&
					!t.freeSubtitle &&
					!t.locked &&
					!t.clips.some((c) => clip.startTime < c.endTime && clip.endTime > c.startTime)
			);
			if (!track) {
				track = new CustomTextTrack();
				timeline.addTrack(track);
			}
			track.clips.push(clip);
			track.clips.sort((a, b) => a.startTime - b.startTime);
		}
	}
	return ids;
}
