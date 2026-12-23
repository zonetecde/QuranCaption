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
