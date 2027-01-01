import {
	AssetClip,
	ClipWithTranslation,
	PredefinedSubtitleClip,
	type Clip
} from '$lib/classes/timeline/clips/Clip.svelte';
import {
	isSubtitleLayer,
	selectedTextClipIds,
	textSelection,
	timelineAssetSelection,
	usesTimelineSelection
} from './textSelection.svelte';
import { display } from '$lib/runes/display.svelte';
import { isStyleWorkspace, TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { TimedSubtitle } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';

/** @param {Project} project Active project. @returns {Subtitle[]} Live clips used by the merge and subtitle commands. */
export function styleSubtitles(project: Project): Subtitle[] {
	if (!usesTimelineSelection(project))
		return project.projectEditorState.stylesEditor.selectedSubtitles;
	const layer = textSelection(project).layer;
	if (!layer) return [];
	const track = project.content.timeline.getSubtitleTrack();
	return selectedTextClipIds(project, layer).flatMap((id) => {
		const clip = track.getClipById(id);
		return clip && isSubtitle(clip) ? [clip] : [];
	});
}

/** @param {Project} project Active project. @returns {AssetClip[]} Video clips that own overlay settings. */
export function styleVideos(project: Project): AssetClip[] {
	if (!usesTimelineSelection(project))
		return project.projectEditorState.stylesEditor.selectedVideos;
	const selection = timelineAssetSelection.current;
	if (
		selection?.project !== project ||
		(textSelection(project).layer && textSelection(project).layer !== 'overlay') ||
		selection.trackType !== TrackType.Video
	)
		return [];
	const ids = new Set(selection.ids ?? [selection.clipId]);
	return project.content.timeline.tracks
		.filter((t) => t.type === TrackType.Video)
		.flatMap((t) => t.clips.filter((c): c is AssetClip => c instanceof AssetClip && ids.has(c.id)));
}

type Subtitle = TimedSubtitle | PredefinedSubtitleClip;

/** @param {Clip} clip Timeline occurrence. @returns {boolean} Whether it supports subtitle styles. */
function isSubtitle(clip: Clip): clip is Subtitle {
	return isTimedSubtitle(clip) || clip instanceof PredefinedSubtitleClip;
}

/** @param {Project} project Owner of the edit and both style selections. @returns {void} */
export function clearSelection(project: Project): void {
	const { stylesEditor, subtitlesEditor } = project.projectEditorState;
	if (timelineAssetSelection.current?.project === project && timelineAssetSelection.current.layers)
		timelineAssetSelection.current = null;
	subtitlesEditor.editSubtitle = null;
	subtitlesEditor.pendingSplitEditNextId = null;
	stylesEditor.selectedSubtitles = [];
	stylesEditor.selectedVideos = [];
}

/** @param {Project} project Owner of the subtitle track. @returns {void} */
export function selectAllSubtitles(project: Project): void {
	const styles = project.projectEditorState.stylesEditor;
	const clips = project.content.timeline.getSubtitleTrack().clips.filter(isSubtitle);
	if (isStyleWorkspace(project.projectEditorState.currentTab)) {
		const selection = textSelection(project);
		if (!selection.layer || !isSubtitleLayer(project, selection.layer)) selection.layer = 'arabic';
		const ids = clips.map((c) => c.id);
		// Sur mobile, « Tout sélectionner » suit la même portée que le premier clip touché.
		if (display.compact && !usesTimelineSelection(project)) {
			styles.selectedSubtitles = [];
			styles.selectedVideos = [];
			selection.local = true;
		}
		const layers =
			display.compact || timelineAssetSelection.current?.layers
				? { [selection.layer]: ids }
				: undefined;
		timelineAssetSelection.current = clips.length
			? { project, clipId: clips[0].id, trackType: TrackType.Subtitle, ids, layers }
			: null;
		return;
	}
	styles.selectedVideos = [];
	styles.selectedSubtitles = clips;
}

/**
 * A plain click toggles the sole selected group. Additive clicks preserve other groups.
 * @param {Project} project Target document.
 * @param {Subtitle} clip Clicked occurrence.
 * @param {boolean} [additive] Toggle within the current selection.
 * @returns {void}
 */
export function selectSubtitle(project: Project, clip: Subtitle, additive = false): void {
	const track = project.content.timeline.getSubtitleTrack();
	if (!track.clips.includes(clip)) return;
	const styles = project.projectEditorState.stylesEditor;
	const group = track.getVisualMergeGroupForClipId(
		clip.id,
		styles.currentSelection === 'translation'
			? styles.currentSelectionTranslation || 'arabic'
			: 'arabic'
	)?.clips ?? [clip];
	const selected = new Set(styles.selectedSubtitles);
	const active = group.every((member) => selected.has(member));
	if (!additive && active && selected.size === group.length) return clearSelection(project);
	styles.selectedVideos = [];
	if (!additive) {
		styles.selectedSubtitles = group;
		return;
	}
	for (const member of group) {
		if (active) selected.delete(member);
		else selected.add(member);
	}
	styles.selectedSubtitles = track.clips.filter(
		(item): item is Subtitle => isSubtitle(item) && selected.has(item)
	);
}

/**
 * Deselect a merged group before deletion breaks its visual link.
 * @param {Project} project Target document.
 * @param {number} id Deleted subtitle.
 * @returns {void}
 */
export function removeSubtitleSelection(project: Project, id: number): void {
	const styles = project.projectEditorState.stylesEditor;
	if (!styles.isSelected(id)) return;
	const group = project.content.timeline
		.getSubtitleTrack()
		.getVisualMergeGroupForClipId(
			id,
			styles.currentSelection === 'translation'
				? styles.currentSelectionTranslation || 'arabic'
				: 'arabic'
		);
	const removed = new Set(group?.clips.map((item) => item.id) ?? [id]);
	styles.selectedSubtitles = styles.selectedSubtitles.filter((clip) => !removed.has(clip.id));
}

/**
 * @param {Project} project Target document.
 * @param {AssetClip} clip Video occurrence in this project.
 * @param {boolean} [additive] Preserve other videos when toggling.
 * @returns {void}
 */
export function selectVideo(project: Project, clip: AssetClip, additive = false): void {
	if (
		!project.content.timeline.tracks.some(
			(track) => track.type === TrackType.Video && track.clips.includes(clip)
		)
	)
		return;
	const styles = project.projectEditorState.stylesEditor;
	styles.selectedSubtitles = [];
	if (!additive) styles.selectedVideos = [clip];
	else if (styles.selectedVideos.includes(clip))
		styles.selectedVideos = styles.selectedVideos.filter((video) => video !== clip);
	else styles.selectedVideos.push(clip);
}

/**
 * Rebind selected objects after a timeline edit. Replacing the document invalidates all references.
 * @param {Project} project Edited document.
 * @param {boolean} replaced Whether the document was replaced.
 * @returns {void}
 */
export function reconcileSelection(project: Project, replaced: boolean): void {
	if (replaced) return clearSelection(project);
	const { subtitlesEditor, stylesEditor } = project.projectEditorState;
	const timeline = project.content.timeline;
	const selection = timelineAssetSelection.current;
	if (selection?.project === project && !selection.animation) {
		// Invalider le groupe entier pour qu'un raccourci ne vise pas seulement les survivants.
		const missing = new Set(selection.ids).add(selection.clipId);
		for (const track of timeline.tracks) {
			for (const clip of track.clips) missing.delete(clip.id);
			if (!missing.size) break;
		}
		if (missing.size) timelineAssetSelection.current = null;
	}
	if (
		subtitlesEditor.editSubtitle ||
		subtitlesEditor.pendingSplitEditNextId != null ||
		stylesEditor.selectedSubtitles.length
	) {
		const live = new Map(timeline.getSubtitleTrack().clips.map((clip) => [clip.id, clip]));
		if (subtitlesEditor.editSubtitle) {
			const clip = live.get(subtitlesEditor.editSubtitle.id);
			subtitlesEditor.editSubtitle = clip instanceof ClipWithTranslation ? clip : null;
		}
		if (
			subtitlesEditor.pendingSplitEditNextId != null &&
			!live.has(subtitlesEditor.pendingSplitEditNextId)
		)
			subtitlesEditor.pendingSplitEditNextId = null;
		stylesEditor.selectedSubtitles = stylesEditor.selectedSubtitles.flatMap((selected) => {
			const clip = live.get(selected.id);
			return clip && isSubtitle(clip) ? [clip] : [];
		});
	}
	if (stylesEditor.selectedVideos.length) {
		const live = new Map<number, AssetClip>();
		for (const track of timeline.tracks) {
			if (track.type !== TrackType.Video) continue;
			for (const clip of track.clips) if (clip instanceof AssetClip) live.set(clip.id, clip);
		}
		stylesEditor.selectedVideos = stylesEditor.selectedVideos.flatMap(
			({ id }) => live.get(id) ?? []
		);
	}
}
