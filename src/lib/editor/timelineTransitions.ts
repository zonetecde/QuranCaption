import { AssetClip } from '$lib/classes/Clip.svelte';
import { AssetType, TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/Project';
import { timelineStreams } from '$lib/classes/tracks/AssetTrack.svelte';
import type { Track } from '$lib/classes/tracks/Track.svelte';
import {
	transitionCatalog,
	transitionCutTime,
	transitionRange,
	validTrackTransition,
	type TrackTransition,
	type TransitionAlignment,
	type TransitionLook
} from '$lib/core/transitions';
import { getProjectSession, projectChanged } from './projectSession';

export type TransitionCut = { outgoingId: number; incomingId: number; time: number };
export type TransitionPlan = {
	transition: TrackTransition;
	cutTime: number;
	start: number;
	end: number;
	maximum: number;
};

type TransitionPair = Pick<TrackTransition, 'outgoingId' | 'incomingId'>;
type TransitionSource = { track: Track; transition: TrackTransition };

/**
 * Compares two cuts independently of their current timing and transition effect.
 * @param {TransitionPair} left First cut identifiers.
 * @param {TransitionPair} right Second cut identifiers.
 * @returns {boolean} Whether both transitions belong to the same cut.
 */
export function sameTransitionCut(left: TransitionPair, right: TransitionPair): boolean {
	return left.outgoingId === right.outgoingId && left.incomingId === right.incomingId;
}

/**
 * Lists editable cut locations on a single media track.
 * @param {Project} project Project whose timeline defines effective loop lengths.
 * @param {Track} track Track containing the cuts.
 * @returns {TransitionCut[]} Adjacent pairs in timeline order.
 */
export function transitionCuts(project: Project, track: Track): TransitionCut[] {
	if (track.type !== TrackType.Video && track.type !== TrackType.Audio) return [];
	const clips = track.clips
		.filter((clip): clip is AssetClip => clip instanceof AssetClip)
		.sort((left, right) => left.startTime - right.startTime);
	return clips.flatMap((outgoing, index) => {
		const incoming = clips[index + 1];
		if (!incoming) return [];
		const time = transitionCutTime(outgoing, incoming);
		if (
			time === undefined ||
			(outgoing.loopUntilAudioEnd &&
				project.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms > time)
		)
			return [];
		// Some older clips start one tick after the previous clip ends.
		// Use the earlier boundary only when the incoming media can actually play there.
		const head = time > outgoing.endTime && sourceLimits(project, track, incoming);
		const cutTime =
			head && head.start <= outgoing.endTime && outgoing.endTime < head.end
				? outgoing.endTime
				: time;
		return [{ outgoingId: outgoing.id, incomingId: incoming.id, time: cutTime }];
	});
}

/**
 * Resolves the timeline positions at which a clip can read a real frame or sample.
 * @param {Project} project Project owning the source asset.
 * @param {Track} track Media lane determining the stream type.
 * @param {AssetClip} clip Timeline occurrence.
 * @returns {{start:number;end:number} | undefined} Readable range before editing bounds.
 */
function sourceLimits(project: Project, track: Track, clip: AssetClip) {
	const asset = project.content.getAssetById(clip.assetId);
	if (!asset) return undefined;
	if (asset.type === AssetType.Image)
		return track.type === TrackType.Video ? { start: -Infinity, end: Infinity } : undefined;
	const kind = track.type === TrackType.Audio ? 'audio' : 'video';
	const stream = timelineStreams(asset).find((candidate) => candidate.type === kind);
	if (!stream && Array.isArray(asset.metadata.timelineStreams)) return undefined;
	const sourceStart = stream?.sourceStartMs ?? stream?.startMs ?? 0;
	const sourceDuration = stream?.durationMs ?? asset.duration?.ms ?? 0;
	if (!(sourceDuration > 0)) return undefined;
	const start = clip.startTime + sourceStart - (clip.sourceStartTime ?? 0);
	return { start, end: clip.loopUntilAudioEnd ? Infinity : start + sourceDuration };
}

/**
 * Plans a transition limited by source media, edited clip lengths, and neighboring transitions.
 * @param {Project} project Project owning the clips.
 * @param {Track} track Destination media track.
 * @param {TransitionPair} cut Candidate cut identifiers.
 * @param {TransitionLook} look Effect, easing and settings.
 * @param {number} duration Requested duration in milliseconds.
 * @param {TransitionAlignment} alignment Requested placement relative to the cut.
 * @param {boolean} [fallback] Try an available one-sided alignment when the chosen one cannot fit.
 * @param {TrackTransition} [ignore] Existing transition being moved on this track.
 * @returns {TransitionPlan | undefined} Valid placement with its maximum supported duration.
 */
export function planTransition(
	project: Project,
	track: Track,
	cut: TransitionPair,
	look: TransitionLook,
	duration: number,
	alignment: TransitionAlignment,
	fallback = false,
	ignore?: TrackTransition
): TransitionPlan | undefined {
	const transition = {
		effect: look.effect,
		curve: look.curve,
		settings: look.settings,
		outgoingId: cut.outgoingId,
		incomingId: cut.incomingId,
		duration,
		alignment
	};
	if (
		!validTrackTransition(transition) ||
		transitionCatalog[look.effect].kind !== (track.type === TrackType.Audio ? 'audio' : 'video')
	)
		return undefined;
	const cuts = transitionCuts(project, track);
	const boundary = cuts.find((candidate) => sameTransitionCut(candidate, cut));
	if (!boundary) return undefined;
	const { time } = boundary;
	const outgoing = track.getClipById(cut.outgoingId) as AssetClip;
	const incoming = track.getClipById(cut.incomingId) as AssetClip;
	const first = sourceLimits(project, track, outgoing);
	const second = sourceLimits(project, track, incoming);
	if (
		!first ||
		!second ||
		Math.max(first.start, second.start) > time ||
		Math.min(first.end, second.end) < time
	)
		return undefined;
	let start = Math.max(0, outgoing.startTime, first.start, second.start);
	const incomingEnd = incoming.loopUntilAudioEnd
		? project.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms
		: incoming.endTime;
	let end = Math.min(incomingEnd, first.end, second.end);
	for (const neighbor of track.transitions) {
		if (sameTransitionCut(neighbor, cut) || (ignore && sameTransitionCut(neighbor, ignore)))
			continue;
		const neighborCut = cuts.find((candidate) => sameTransitionCut(candidate, neighbor));
		if (!neighborCut) continue;
		const range = transitionRange(neighborCut.time, neighbor.duration, neighbor.alignment);
		if (neighborCut.time < time) start = Math.max(start, range.end);
		if (neighborCut.time > time) end = Math.min(end, range.start);
	}
	if (start > time || end < time) return undefined;
	const before = Math.max(0, time - start);
	const after = Math.max(0, end - time);
	const limits = { start: after, center: 2 * Math.min(before, after), end: before };
	if (!limits[alignment] && fallback) alignment = after >= before ? 'start' : 'end';
	const maximum = limits[alignment];
	if (!(maximum > 0)) return undefined;
	const clamped = Math.min(duration, maximum);
	return {
		transition: { ...transition, duration: clamped, alignment },
		cutTime: time,
		...transitionRange(time, clamped, alignment),
		maximum
	};
}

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
	const valid = track.transitions.flatMap((item) => {
		const next = planTransition(project, track, item, item, item.duration, item.alignment);
		return next ? [next.transition.duration === item.duration ? item : next.transition] : [];
	});
	if (
		valid.length !== track.transitions.length ||
		valid.some((item, index) => item !== track.transitions[index])
	)
		track.transitions = valid;
}
