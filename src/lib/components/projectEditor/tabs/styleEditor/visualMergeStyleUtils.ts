import type { Project } from '$lib/classes/project/Project';
import { TrackType } from '$lib/classes/enums';
import { styleSubtitles } from '$lib/editor/selection/selection';
import {
	textSelection,
	timelineAssetSelection,
	usesTimelineSelection
} from '$lib/editor/selection/textSelection.svelte';

/** @param {Project} project Projet ouvert. @returns {import('$lib/classes/timeline/tracks').VisualMergeSelection | null} Sélection contiguë sur une seule piste modifiable. */
export function styleMergeSelection(project: Project) {
	const { timeline } = project.content;
	const track = timeline.getSubtitleTrack();
	const layer = textSelection(project).layer;
	if (track.locked || (layer && timeline.translations[layer]?.locked)) return null;
	if (!usesTimelineSelection(project)) return null;
	const selected = timelineAssetSelection.current;
	// Un clic sur un groupe étend la portée du style, pas la sélection explicite.
	if (
		selected?.project !== project ||
		selected.trackType !== TrackType.Subtitle ||
		(selected.ids?.length ?? 0) < 2 ||
		(selected.layers && Object.keys(selected.layers).length !== 1)
	)
		return null;
	const range = track.getVisualMergeSelection(styleSubtitles(project));
	return range && track.canUseArabicVisualMerge(range.clips) ? range : null;
}
