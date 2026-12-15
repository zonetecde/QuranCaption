import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetType, TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
import { timelineStreams } from '$lib/classes/timeline/tracks/AssetTrack.svelte';
import type { Track } from '$lib/classes/timeline/tracks/Track.svelte';
import {
	transitionCatalog,
	transitionCutTime,
	transitionRange,
	validTrackTransition,
	type TrackTransition,
	type TransitionAlignment,
	type TransitionLook
} from '$lib/core/transitions';

export type TransitionCut = { outgoingId: number; incomingId: number; time: number };
export type TransitionPlan = {
	transition: TrackTransition;
	cutTime: number;
	start: number;
	end: number;
	maximum: number;
};

type TransitionPair = Pick<TrackTransition, 'outgoingId' | 'incomingId'>;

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

type CutBounds = TransitionCut & { start: number; end: number };

/**
 * Indexes editable boundaries for one projection. Prefix maxima and suffix minima
 * preserve the constraints of distant transitions even after a trim.
 * @param {Project} project Owning project.
 * @param {Track} track Media lane, unchanged throughout this calculation.
 * @param {TrackTransition} [ignore] Source removed by a move.
 * @returns {Map<number, CutBounds>} Cut and neighbor limits keyed by outgoing clip.
 */
function transitionBounds(project: Project, track: Track, ignore?: TrackTransition) {
	const cuts = transitionCuts(project, track);
	const bounds = new Map<number, CutBounds>();
	const ranges = new Map<number, { start: number; end: number }>();
	for (const cut of cuts) bounds.set(cut.outgoingId, { ...cut, start: 0, end: Infinity });
	for (const item of track.transitions) {
		const cut = bounds.get(item.outgoingId);
		if (!cut || !sameTransitionCut(item, cut) || (ignore && sameTransitionCut(item, ignore)))
			continue;
		ranges.set(item.outgoingId, transitionRange(cut.time, item.duration, item.alignment));
	}
	let start = 0;
	for (const cut of bounds.values()) {
		cut.start = start;
		start = Math.max(start, ranges.get(cut.outgoingId)?.end ?? 0);
	}
	let end = Infinity;
	for (let i = cuts.length - 1; i >= 0; i--) {
		const id = cuts[i].outgoingId;
		bounds.get(id)!.end = end;
		end = Math.min(end, ranges.get(id)?.start ?? Infinity);
	}
	return bounds;
}

/**
 * Resolves a batch against the same original neighbors, including temporary previews.
 * @param {Project} project Owning document.
 * @param {Track} track Media lane.
 * @param {TrackTransition[]} entries Transitions to project in caller order.
 * @returns {TransitionPlan[]} Renderable transitions with clamped durations.
 */
export function planTrackTransitions(project: Project, track: Track, entries: TrackTransition[]) {
	if (!entries.length) return [];
	const bounds = transitionBounds(project, track);
	const plans: TransitionPlan[] = [];
	for (const item of entries) {
		const plan = resolveTransition(project, track, item, false, bounds);
		if (plan) plans.push(plan);
	}
	return plans;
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
	return resolveTransition(
		project,
		track,
		transition,
		fallback,
		transitionBounds(project, track, ignore)
	);
}

/**
 * Applies source handles and neighbor limits to a requested transition.
 * @param {Project} project Owning document.
 * @param {Track} track Media lane.
 * @param {TrackTransition} transition Requested effect and geometry.
 * @param {boolean} fallback Allow one-sided placement.
 * @param {Map<number, CutBounds>} bounds Current cut constraints.
 * @returns {TransitionPlan | undefined} Valid placement if the source handles allow it.
 */
function resolveTransition(
	project: Project,
	track: Track,
	transition: TrackTransition,
	fallback: boolean,
	bounds: Map<number, CutBounds>
): TransitionPlan | undefined {
	let { alignment } = transition;
	if (
		!validTrackTransition(transition) ||
		transitionCatalog[transition.effect].kind !==
			(track.type === TrackType.Audio ? 'audio' : 'video')
	)
		return undefined;
	const boundary = bounds.get(transition.outgoingId);
	if (!boundary || !sameTransitionCut(boundary, transition)) return undefined;
	const { time } = boundary;
	const outgoing = track.getClipById(transition.outgoingId) as AssetClip;
	const incoming = track.getClipById(transition.incomingId) as AssetClip;
	const first = sourceLimits(project, track, outgoing);
	const second = sourceLimits(project, track, incoming);
	if (
		!first ||
		!second ||
		Math.max(first.start, second.start) > time ||
		Math.min(first.end, second.end) < time
	)
		return undefined;
	const start = Math.max(boundary.start, outgoing.startTime, first.start, second.start);
	const incomingEnd = incoming.loopUntilAudioEnd
		? project.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms
		: incoming.endTime;
	const end = Math.min(boundary.end, incomingEnd, first.end, second.end);
	if (start > time || end < time) return undefined;
	const before = Math.max(0, time - start);
	const after = Math.max(0, end - time);
	const limits = { start: after, center: 2 * Math.min(before, after), end: before };
	if (!limits[alignment] && fallback) alignment = after >= before ? 'start' : 'end';
	const maximum = limits[alignment];
	if (!(maximum > 0)) return undefined;
	const clamped = Math.min(transition.duration, maximum);
	return {
		transition:
			clamped === transition.duration && alignment === transition.alignment
				? transition
				: { ...transition, duration: clamped, alignment },
		cutTime: time,
		...transitionRange(time, clamped, alignment),
		maximum
	};
}
