import type { Project } from '$lib/classes/project/Project';
import type { Track } from '$lib/classes/timeline/tracks';
import { TrackType } from '$lib/classes/enums';
import Settings from '$lib/classes/settings/Settings.svelte';
import {
	transitionCatalog,
	type TrackTransition,
	type TransitionAlignment,
	type TransitionEffect,
	type TransitionLook
} from '$lib/core/transitions';
import { display } from '$lib/runes/display.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import {
	applyTimelineEdit,
	MINIMUM_CLIP_MS,
	planTimelineMove
} from '$lib/editor/timeline/timelineEdits';
import {
	planTransition,
	transitionCuts,
	type TransitionCut,
	type TransitionPlan
} from '$lib/editor/timeline/transitionPlan';
import { setTransition } from '$lib/editor/timeline/timelineTransitions';
import { transitionLabels } from '$lib/i18n/touchTimeline';
import { globalState } from '$lib/runes/globalState.svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { selectTimelineTransition } from './timelineAssetClipboard.svelte';

export type TransitionSource = { track: Track; transition: TrackTransition };
export type TransitionItem = TransitionLook & {
	id: string;
	name?: string;
	duration?: number;
	alignment?: TransitionAlignment;
};
export type TransitionDrag = Omit<TransitionItem, 'id'> & { source?: TransitionSource };
type Hover = {
	project: Project;
	trackId: number;
	transition: TrackTransition;
	time: number;
	auditionEnd?: number;
};

export const transitionUi = $state<{ drag?: TransitionDrag; hover?: Hover }>({});

/** @param {TransitionEffect} effect Built-in transition. @returns {TransitionItem} Default appearance. */
export function builtInTransition(effect: TransitionEffect): TransitionItem {
	return { id: effect, effect, curve: [1 / 3, 2 / 3], settings: {} };
}

/** @returns {TransitionItem[]} Built-in and saved transitions in display order. */
export function transitionItems(): TransitionItem[] {
	const builtIns = (Object.keys(transitionCatalog) as TransitionEffect[]).map(builtInTransition);
	return [...builtIns, ...(globalState.settings?.transitionSettings.presets ?? [])];
}

/** @param {'video'|'audio'} kind Stream type. @returns {TransitionItem} Configured standard transition. */
export function standardTransition(kind: 'video' | 'audio'): TransitionItem {
	const preferred = globalState.settings?.transitionSettings[kind];
	return (
		transitionItems().find(
			(item) => item.id === preferred && transitionCatalog[item.effect].kind === kind
		) ?? builtInTransition(kind === 'audio' ? 'cross-fade-0db' : 'cross-dissolve')
	);
}

/** @returns {number} Initial transition duration in timeline milliseconds. */
export function transitionDefaultDuration(): number {
	const seconds = globalState.settings?.transitionSettings.durationSeconds;
	return seconds && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 2000;
}

/** @param {Track} track Destination track. @returns {'audio'|'video'|undefined} Compatible media stream. */
export function transitionTrackKind(track: Track): 'audio' | 'video' | undefined {
	if (track.type === TrackType.Audio) return 'audio';
	if (track.type === TrackType.Video) return 'video';
}

/**
 * Finds the closest existing edit, optionally skipping occupied cuts.
 * @param {Project} project Owning project.
 * @param {Track} track Candidate media track.
 * @param {number} time Probe in milliseconds.
 * @param {boolean} emptyOnly Skip cuts with a transition.
 * @returns {import('$lib/editor/timeline/transitionPlan').TransitionCut|undefined} Nearest cut.
 */
export function nearestTransitionCut(
	project: Project,
	track: Track,
	time: number,
	emptyOnly = false
) {
	return transitionCuts(project, track).reduce<
		ReturnType<typeof transitionCuts>[number] | undefined
	>((best, cut) => {
		if (emptyOnly && track.transitions.some((item) => item.outgoingId === cut.outgoingId))
			return best;
		return !best || Math.abs(cut.time - time) < Math.abs(best.time - time) ? cut : best;
	}, undefined);
}

/**
 * Preview the overlap needed when both clips use all their frames.
 * @param {Track} track Target lane.
 * @param {TransitionCut} cut Adjacent clips.
 * @param {TransitionDrag} item New library effect.
 * @returns {TransitionPlan | undefined} Overlap ending at the original cut.
 */
export function overlapPreview(
	track: Track,
	cut: TransitionCut,
	item: TransitionDrag
): TransitionPlan | undefined {
	if (!display.compact || item.source || track.locked || track.type !== TrackType.Video) return;
	const left = track.getClipById(cut.outgoingId);
	const right = track.getClipById(cut.incomingId);
	const maximum = Math.floor(Math.min(left.duration - MINIMUM_CLIP_MS, right.duration));
	const duration = Math.min(maximum, item.duration ?? transitionDefaultDuration());
	if (duration <= 0) return;
	const start = cut.time - duration;
	const { effect, settings, curve } = item;
	return {
		start,
		end: cut.time,
		cutTime: start,
		maximum,
		transition: {
			effect,
			settings,
			curve,
			outgoingId: left.id,
			incomingId: right.id,
			duration,
			alignment: 'start'
		}
	};
}

/**
 * Ask before shifting clips, then publish the overlap and effect in one undo step.
 * @param {Project} project Owning project.
 * @param {Track} track Video lane.
 * @param {TransitionPlan} preview Proposed overlap.
 * @returns {Promise<void>}
 */
export async function confirmOverlap(
	project: Project,
	track: Track,
	preview: TransitionPlan
): Promise<void> {
	const { transition, start, end } = preview;
	const following = track.clips.filter((clip) => clip.startTime >= end).map((clip) => clip.id);
	const plan = planTimelineMove(project, transition.incomingId, following, start);
	const labels = get(transitionLabels);
	if (!plan || plan.movingIds.includes(transition.outgoingId)) {
		toast.error(labels.locked());
		return;
	}
	// Never overwrite unrelated audio or captions when a linked video moves.
	const link = track.getClipById(transition.outgoingId).linkId;
	for (const [lane, placements] of plan.clips) {
		if (lane === track) continue;
		if (
			lane.type !== TrackType.Audio ||
			placements.length !== lane.clips.length ||
			lane.clips.some((clip) => !placements.some((item) => item.id === clip.id)) ||
			placements.some(({ clip, slice }) => slice && (link == null || clip.linkId !== link))
		) {
			toast.error(labels.noHandles());
			return;
		}
	}
	if (
		!(await ModalManager.confirmModal(
			labels.overlap({ seconds: transition.duration / 1000 }),
			true
		))
	)
		return;
	if (await applyTimelineEdit(project, { ...plan, overlap: transition }))
		selectTimelineTransition(track, transition);
	else toast.error(labels.noHandles());
}

/**
 * Applies a transition at the closest cut to the playhead.
 * @param {TransitionItem} [item] Effect or preset to insert.
 * @param {Track} [target] Explicit destination.
 * @param {number} [time] Explicit position in milliseconds.
 * @param {boolean} [emptyOnly] Skip occupied cuts when duplicating.
 * @returns {boolean} Whether a cut was updated.
 */
export function addTransitionAtCursor(
	item?: TransitionItem,
	target?: Track,
	time = globalState.currentProject?.projectEditorState.timeline.cursorPosition,
	emptyOnly = false
): boolean {
	const project = globalState.currentProject;
	if (!project || time === undefined) return false;
	const tracks = target ? [target] : project.content.timeline.tracks;
	const requestedKind = item && transitionCatalog[item.effect].kind;
	const cuts = tracks
		.flatMap((track) => {
			const kind = transitionTrackKind(track);
			if (
				!kind ||
				track.locked ||
				(!target && track.hidden) ||
				(requestedKind && kind !== requestedKind)
			)
				return [];
			const cut = nearestTransitionCut(project, track, time, emptyOnly);
			return cut ? [{ cut, kind, track }] : [];
		})
		.sort((a, b) => Math.abs(a.cut.time - time) - Math.abs(b.cut.time - time));
	for (const { cut, track, kind } of cuts) {
		const choice = item ?? standardTransition(kind);
		const result = planTransition(
			project,
			track,
			cut,
			choice,
			choice.duration ?? transitionDefaultDuration(),
			choice.alignment ?? 'center',
			true
		);
		if (!result && !emptyOnly && (target || item)) {
			const preview = overlapPreview(track, cut, choice);
			if (preview) {
				void confirmOverlap(project, track, preview);
				return true;
			}
		}
		if (result && setTransition(project, track, result.transition)) {
			selectTimelineTransition(track, result.transition);
			return true;
		}
	}
	toast.error(cuts.length ? get(transitionLabels).noHandles() : get(transitionLabels).noCut());
	return false;
}

/**
 * Uses the same native scene on hover while keeping the document and its cursor untouched.
 * @param {TransitionItem} item Effect to audition.
 * @param {number} progress Horizontal position across the row in the range [0, 1].
 * @returns {void}
 */
export function previewTransition(item: TransitionItem, progress: number): void {
	const project = globalState.currentProject;
	if (!project || transitionUi.drag || globalState.getVideoPreviewState.isPlaying) return;
	const cursor = project.projectEditorState.timeline.cursorPosition;
	const kind = transitionCatalog[item.effect].kind;
	const picks = project.content.timeline.tracks
		.flatMap((track) => {
			if (track.hidden || track.locked || transitionTrackKind(track) !== kind) return [];
			const cut = nearestTransitionCut(project, track, cursor);
			return cut ? [{ track, cut }] : [];
		})
		.sort((a, b) => Math.abs(a.cut.time - cursor) - Math.abs(b.cut.time - cursor));
	for (const { cut, track } of picks) {
		const plan = planTransition(
			project,
			track,
			cut,
			item,
			item.duration ?? transitionDefaultDuration(),
			item.alignment ?? 'center',
			true
		);
		if (!plan) continue;
		transitionUi.hover = {
			project,
			trackId: track.id,
			transition: plan.transition,
			time:
				kind === 'audio'
					? plan.start
					: plan.start + (plan.end - plan.start) * Math.max(0, Math.min(0.999, progress)),
			auditionEnd: kind === 'audio' ? plan.end : undefined
		};
		return;
	}
	transitionUi.hover = undefined;
}

/** @param {TransitionItem} item Effect or preset to favor. @returns {void} */
export function toggleTransitionFavorite(item: TransitionItem): void {
	const settings = globalState.settings!.transitionSettings;
	const active = settings.favorites.includes(item.id);
	settings.favorites = active
		? settings.favorites.filter((id) => id !== item.id)
		: [...settings.favorites, item.id];
	void Settings.save();
}

/** @param {TransitionItem} item Effect or preset to use by default for its stream. @returns {void} */
export function setStandardTransition(item: TransitionItem): void {
	globalState.settings!.transitionSettings[transitionCatalog[item.effect].kind] = item.id;
	void Settings.save();
}
