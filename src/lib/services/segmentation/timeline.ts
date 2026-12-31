import { durationBetweenMs, timelineMsToSeconds } from '$lib/core/time';
import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';

/**
 * Ajuste les collisions produites par la segmentation en conservant les intervalles non sous-titrés.
 * @param {readonly (SubtitleClip | PredefinedSubtitleClip)[]} clips Sous-titres triés par début.
 * @returns {void}
 */
export function resolveSubtitleOverlaps(
	clips: readonly (SubtitleClip | PredefinedSubtitleClip)[]
): void {
	for (let index = 1; index < clips.length; index++) {
		const previous = clips[index - 1];
		const next = clips[index];
		const start = previous.endTime;
		if (start <= next.startTime) continue;
		if (next instanceof SubtitleClip) {
			if (start >= next.endTime) next.setEndTimeSilently(start + next.duration);
			next.setStartTimeSilently(start);
		} else {
			if (start >= next.endTime) next.setEndTime(start + next.duration);
			next.setStartTime(start);
		}
	}
}

/**
 * Prolonge chaque sous-titre jusqu'au suivant sans décaler les mots de la récitation.
 * @param {readonly (SubtitleClip | PredefinedSubtitleClip)[]} clips Sous-titres triés du brouillon.
 * @returns {void}
 */
export function fillSilenceGaps(clips: readonly (SubtitleClip | PredefinedSubtitleClip)[]): void {
	for (let i = 1; i < clips.length; i++) {
		const previous = clips[i - 1];
		const end = clips[i].startTime;
		if (previous.endTime >= end) continue;
		previous.endTime = end;
		previous.duration = durationBetweenMs(previous.startTime, end);
		if (previous.alignmentMetadata) previous.alignmentMetadata.timeTo = timelineMsToSeconds(end);
	}
}
