import { CustomTextClip, type CustomClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { TrackType } from '$lib/classes/enums';
import { validTextFades } from '$lib/core/clipParameters';
import { saveText, readText } from '$lib/classes/styles/styleDocument';
import { CustomTextTrack } from '$lib/classes/timeline/tracks';
import type { Style, StyleName } from '$lib/classes/styles';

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
			adjustments: { ...clip.adjustments },
			category: saveText(clip.category!)
		}));
}

/**
 * Importe des contenus personnalisés sérialisés dans un projet.
 * @param {ProjectContent} projectContent Projet cible.
 * @param {Array<Record<string, unknown>>} rawClips Clips issus d'un preset existant.
 * @returns {Map<string,string[]>} Correspondances de calques.
 */
export function importCustomStyleClips(
	projectContent: ProjectContent,
	rawClips: Array<Record<string, unknown>>
): Map<string, string[]> {
	const ids = new Map<string, string[]>();
	const { timeline } = projectContent;
	for (const raw of rawClips) {
		const { startTime, endTime } = raw;
		if (
			raw.type !== 'Custom Text' ||
			typeof startTime !== 'number' ||
			typeof endTime !== 'number' ||
			!Number.isFinite(startTime) ||
			!Number.isFinite(endTime) ||
			startTime < 0 ||
			endTime <= startTime
		)
			throw new TypeError('Invalid text interval');
		if (!validTextFades(raw.adjustments)) throw new TypeError('Invalid text fades');
		const clip = new CustomTextClip(
			readText(raw.category as Record<string, unknown>, true),
			startTime,
			endTime
		);
		if (typeof raw.presetOrigin === 'string') clip.presetOrigin = raw.presetOrigin;
		clip.adjustments = { ...raw.adjustments };
		ids.set('custom:' + raw.id, ['custom:' + clip.id]);
		let track = timeline.tracks.find(
			(t) =>
				t instanceof CustomTextTrack &&
				!t.footnoteEdition &&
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
	return ids;
}
