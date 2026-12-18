import type { Project } from '$lib/classes/project/Project';
import { transitionCatalog } from '$lib/core/transitions';
import {
	planTransition,
	sameTransitionCut,
	transitionCuts
} from '$lib/editor/timeline/transitionPlan';
import { pixelsToTime, timeToPixels } from '$lib/editor/timeline/timelineGeometry';
import {
	nearestTransitionCut,
	overlapPreview,
	transitionDefaultDuration,
	transitionTrackKind,
	type TransitionDrag
} from './timelineTransitions.svelte';

/**
 * Resolve a pointer against the same clip boundaries for hover and release.
 * @param {Project} project Gesture owner.
 * @param {TransitionDrag} item Effect being moved or created.
 * @param {PointerEvent} event Pointer and copy modifiers.
 * @param {Element} target Element under the pointer.
 * @param {HTMLElement} timelineTracksDiv Scrollable tracks.
 * @param {number} headerWidth Width of the sticky header.
 * @returns {object} Candidate placement and feedback for the view.
 */
export function planTransitionDrop(
	project: Project,
	item: TransitionDrag,
	event: PointerEvent,
	target: Element,
	timelineTracksDiv: HTMLElement,
	headerWidth: number
) {
	const row = target.closest<HTMLElement>('[data-lane]:not([data-provisional])');
	const track = project.content.timeline.tracks.find(({ id }) => id === Number(row?.dataset.lane));
	const rect = timelineTracksDiv.getBoundingClientRect();
	const left = event.clientX - rect.left - headerWidth + timelineTracksDiv.scrollLeft;
	const kind = track && transitionTrackKind(track);
	const typeMatches = track && kind === transitionCatalog[item.effect].kind;
	const overClip = event.clientX >= rect.left + headerWidth;
	const time = pixelsToTime(left, project.projectEditorState.timeline.zoom);
	const overlay = target.closest<HTMLElement>('[data-transition-outgoing]');
	const existing = track?.transitions.find(
		(entry) => entry.outgoingId === Number(overlay?.dataset.transitionOutgoing)
	);
	const cut =
		track && overClip && typeMatches
			? existing
				? transitionCuts(project, track).find((candidate) => sameTransitionCut(candidate, existing))
				: nearestTransitionCut(project, track, time)
			: undefined;
	const distance = cut
		? timeToPixels(time - cut.time, project.projectEditorState.timeline.zoom)
		: Infinity;
	const near = cut && (existing || Math.abs(distance) <= 24);
	const alignment =
		existing?.alignment ?? (distance < -5 ? 'end' : distance > 5 ? 'start' : 'center');
	const duplicate = !!item.source && (event.altKey || event.ctrlKey || event.metaKey);
	const ignore = !duplicate && item.source?.track === track ? item.source?.transition : undefined;
	const planned =
		track && !track.locked && cut && near
			? planTransition(
					project,
					track,
					cut,
					item,
					existing?.duration ?? item.duration ?? transitionDefaultDuration(),
					alignment,
					true,
					ignore
				)
			: undefined;
	const overlap =
		!planned && track && near && cut && !existing ? overlapPreview(track, cut, item) : undefined;
	return { track, planned: planned ?? overlap, overlap, near, duplicate };
}
