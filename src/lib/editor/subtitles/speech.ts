import type { Project } from '$lib/classes/project/Project';
import type { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';

/**
 * @param {Project} project Document de transcription.
 * @returns {SpeechTrack} Piste source des segments parlés.
 */
export function getSpeechTrack(project: Project): SpeechTrack {
	if (project.kind !== 'speech') throw new TypeError('Expected speech project');
	const track = project.content.timeline.getSubtitleTrack();
	if (!('rawTranscription' in track)) throw new TypeError('Expected speech track');
	return track;
}
