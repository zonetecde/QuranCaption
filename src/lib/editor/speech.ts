import type { Project } from '$lib/classes/Project';
import type { SpeechTrack } from '$lib/classes/tracks/SpeechTrack.svelte';

/**
 * @param {Project} project Document de transcription.
 * @returns {SpeechTrack} Piste source des segments parlés.
 */
export function getSpeechTrack(project: Project): SpeechTrack {
	if (project.kind !== 'speech') throw new TypeError('Expected speech project');
	return project.content.timeline.getSubtitleTrack() as SpeechTrack;
}
