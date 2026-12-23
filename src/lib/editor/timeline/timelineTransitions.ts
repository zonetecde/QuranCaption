import type { Project } from '$lib/classes/project/Project';
import type { Track } from '$lib/classes/timeline/tracks/Track.svelte';
import type { TrackTransition } from '$lib/core/transitions';
import { getProjectSession, projectChanged } from '../session/projectSession';
import { planTransition, sameTransitionCut, planTrackTransitions } from './transitionPlan';

type TransitionSource = { track: Track; transition: TrackTransition };

/**
 * Adds or edits a transition, optionally moving or copying it in the same history command.
 * @param {Project} project Project owning both cuts.
 * @param {Track} track Destination media track.
 * @param {TrackTransition} transition Transition to publish.
 * @param {TransitionSource} [source] Existing transition used for a move or copy.
 * @param {boolean} [duplicate] Retain the source transition when copying.
 * @returns {boolean} Whether the transition could be applied.
 */
export function setTransition(
	project: Project,
	track: Track,
	transition: TrackTransition,
	source?: TransitionSource,
	duplicate = false
): boolean {
	const tracks = project.content.timeline.tracks;
	if (!tracks.includes(track) || track.locked) return false;
	if (
		source &&
		(!tracks.includes(source.track) ||
			(!duplicate && source.track.locked) ||
			!source.track.transitions.some((existing) => sameTransitionCut(existing, source.transition)))
	)
		return false;
	const plan = planTransition(
		project,
		track,
		transition,
		transition,
		transition.duration,
		transition.alignment,
		false,
		!duplicate && track === source?.track ? source.transition : undefined
	);
	if (!plan) return false;
	const next = plan.transition;
	const previous = track.transitions.find((existing) => sameTransitionCut(existing, transition));
	if (
		(!source ||
			duplicate ||
			(track === source.track && sameTransitionCut(transition, source.transition))) &&
		previous?.effect === next.effect &&
		previous.duration === next.duration &&
		previous.alignment === next.alignment &&
		previous.curve[0] === next.curve[0] &&
		previous.curve[1] === next.curve[1] &&
		previous.settings.angle === next.settings.angle &&
		previous.settings.softness === next.settings.softness &&
		previous.settings.strength === next.settings.strength &&
		previous.settings.color === next.settings.color
	)
		return true;
	getProjectSession(project).history.track('set transition', () => {
		if (source && !duplicate)
			source.track.transitions = source.track.transitions.filter(
				(existing) => !sameTransitionCut(existing, source.transition)
			);
		track.transitions = [
			...track.transitions.filter((existing) => !sameTransitionCut(existing, transition)),
			{
				...next,
				settings: { ...next.settings },
				curve: [...next.curve]
			}
		];
	});
	projectChanged(project, 'clips');
	return true;
}

/**
 * Removes one transition and keeps both clips in place.
 * @param {Project} project Project owning the cut.
 * @param {Track} track Media track containing the transition.
 * @param {TrackTransition} transition Transition to remove.
 * @returns {boolean} Whether a transition was removed.
 */
export function removeTransition(
	project: Project,
	track: Track,
	transition: TrackTransition
): boolean {
	if (
		track.locked ||
		!project.content.timeline.tracks.includes(track) ||
		!track.transitions.some((existing) => sameTransitionCut(existing, transition))
	)
		return false;
	getProjectSession(project).history.track('remove transition', () => {
		track.transitions = track.transitions.filter(
			(existing) => !sameTransitionCut(existing, transition)
		);
	});
	projectChanged(project, 'clips');
	return true;
}

/**
 * Restores transition invariants after an edit that updates media clips directly.
 * @param {Project} project Owning document.
 * @param {Track} track Media lane already updated by the caller's history command.
 * @returns {void}
 */
export function revalidateTrackTransitions(project: Project, track: Track): void {
	if (!track.transitions.length) return;
	const valid = planTrackTransitions(project, track, track.transitions).map(
		(plan) => plan.transition
	);
	if (
		valid.length !== track.transitions.length ||
		valid.some((item, index) => item !== track.transitions[index])
	)
		track.transitions = valid;
}
