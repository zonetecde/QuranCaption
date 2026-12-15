import type { AssetClip, Clip } from '$lib/classes/timeline/clips/Clip.svelte';

/**
 * Associe les segments aux occurrences audio qui ont participé à l'analyse.
 * À recouvrement égal, les candidats restent dans l'ordre des pistes.
 * @param {readonly Clip[]} subtitles Segments préparés par l'analyse.
 * @param {readonly AssetClip[]} candidates Clips effectivement analysés.
 * @returns {void}
 */
export function bindAnalyzedSubtitles(
	subtitles: readonly Clip[],
	candidates: readonly AssetClip[]
): void {
	for (const subtitle of subtitles) {
		let audioId: number | null = null;
		let best = 0;
		for (const audio of candidates) {
			const overlap =
				Math.min(subtitle.endTime, audio.endTime) - Math.max(subtitle.startTime, audio.startTime);
			if (overlap > best) {
				best = overlap;
				audioId = audio.id;
			}
		}
		subtitle.audioClipId = audioId;
	}
}
