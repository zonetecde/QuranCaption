import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import type { SubtitleTrack, VisualMergeSelection } from '$lib/classes/timeline/tracks';

/**
 * Indique si les modes merge impliquant l'arabe sont autorises.
 * @param {VisualMergeSelection | null} mergeSelection Selection merge candidate.
 * @param {SubtitleTrack} subtitleTrack Piste de sous-titres.
 * @returns {boolean} `true` si l'arabe est mergeable.
 */
export function canMergeArabicVisualModes(
	mergeSelection: VisualMergeSelection | VisualMergeSelection<SpeechClip> | null,
	subtitleTrack: SubtitleTrack | SpeechTrack
): boolean {
	if (!mergeSelection) return false;
	return subtitleTrack.canUseArabicVisualMerge(mergeSelection.clips);
}
