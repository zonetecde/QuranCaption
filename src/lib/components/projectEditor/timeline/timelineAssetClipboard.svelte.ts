import { getTimelineAnimationClips } from './track/timelineCustomClip';
import { notifySubtitleLock, removeSubtitles } from '$lib/services/subtitles/SubtitleActions';
import { display } from '$lib/runes/display.svelte';
import type { TimelineClipboard } from '$lib/editor/timeline/timelineClipboard';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { isStyleWorkspace, ProjectEditorTabs, TrackType } from '$lib/classes/enums';
import { type Project } from '$lib/classes/project/Project';
import { type Track } from '$lib/classes/timeline/tracks';
import type { TrackTransition } from '$lib/core/transitions';
import { removeTransition } from '$lib/editor/timeline/timelineTransitions';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	selectionTouchesLockedSubtitles,
	copyTimelineClips,
	deleteTimelineClips,
	pasteTimelineClips,
	linkTimelineClips,
	unlinkTimelineClips,
	splitTimelineClips,
	duplicateTimelineClips
} from '$lib/editor/timeline/timelineEdits';

import {
	isSubtitleLayer,
	usesTimelineSelection,
	textSelection,
	timelineAssetSelection,
	transitionSelection,
	inspector
} from '$lib/editor/selection/textSelection.svelte';
export { timelineAssetSelection, inspector };

/** @returns {{track:Track,transition:TrackTransition}|undefined} Transition selected in the visible project. */
export function inspectedTransition(): { track: Track; transition: TrackTransition } | undefined {
	const selection = transitionSelection.current;
	const project = globalState.currentProject;
	if (!selection || selection.project !== project) return;
	const track = project.content.timeline.tracks.find(({ id }) => id === selection.trackId);
	const transition = track?.transitions.find(
		(item) => item.outgoingId === selection.outgoingId && item.incomingId === selection.incomingId
	);
	if (track && transition) return { track, transition };
}

/**
 * Selects a cut independently of clip and linked-clip selections.
 * @param {Track} track Transition owner.
 * @param {TrackTransition} transition Stored transition.
 * @returns {void}
 */
export function selectTimelineTransition(track: Track, transition: TrackTransition): void {
	const project = globalState.currentProject;
	if (!project?.content.timeline.tracks.includes(track)) return;
	textSelection(project).layer = undefined;
	timelineAssetSelection.current = null;
	transitionSelection.current = {
		project,
		trackId: track.id,
		outgoingId: transition.outgoingId,
		incomingId: transition.incomingId
	};
	inspector.open = true;
}

/** @returns {void} Clears the transition selection. */
export function clearTransitionSelection(): void {
	transitionSelection.current = undefined;
}

/** @param {boolean} [includeDismissed] Conserver le média dans l’inspecteur après désélection.
 * @returns {{track: Track, clip: AssetClip} | undefined} Dernier média pointé, y compris dans une paire liée. */
export function inspectedMedia(
	includeDismissed = false
): { track: Track; clip: AssetClip } | undefined {
	const project = globalState.currentProject;
	const selection = timelineAssetSelection.current;
	if (
		!project ||
		selection?.project !== project ||
		(!includeDismissed && !selectedClipIds().length)
	)
		return;
	for (const track of project.content.timeline.tracks) {
		if (track.type !== TrackType.Audio && track.type !== TrackType.Video) continue;
		const clip = track.clips.find((c) => c.id === selection.clipId);
		if (clip instanceof AssetClip) return { track, clip };
	}
}

/** @returns {ReturnType<typeof inspectedMedia> | ReturnType<typeof inspectedTransition>} Cible qui remplace la rubrique de Style ou d’Animations sur ordinateur. */
export function studioInspector() {
	const project = globalState.currentProject;
	if (!project || display.compact || textSelection(project).layer) return;
	return (
		inspectedTransition() ??
		(timelineAssetSelection.current?.studioPanel ? undefined : inspectedMedia(true))
	);
}

let clipboard = $state.raw<{ type: TrackType; data: TimelineClipboard } | null>(null);

/** @param {Project} project Projet actif. @returns {void} Retire les poignées et les cibles des raccourcis sans changer l’inspecteur. */
export function dismissClipSelection(project: Project): void {
	const text = textSelection(project);
	text.dismissedLayer = text.compositionId ?? text.layer;
	const selection = timelineAssetSelection.current;
	if (selection?.project === project) {
		// Seul l’inspecteur média a besoin de garder le clip de référence.
		if (selection.trackType === TrackType.Audio || selection.trackType === TrackType.Video)
			selection.ids = [];
		else timelineAssetSelection.current = null;
	}
	project.projectEditorState.stylesEditor.selectedSubtitles = [];
	project.projectEditorState.stylesEditor.selectedVideos = [];
}

/** @returns {number[]} Occurrences explicitement choisies dans la session visible. */
export function selectedClipIds(): number[] {
	const project = globalState.currentProject;
	const selection = timelineAssetSelection.current;
	if (!project || !selection || selection.project !== project || selection.animation) return [];
	return selection.ids ?? [selection.clipId];
}

/** @param {Project} project Document affiché. @returns {void} Suit le dernier clip explicitement visé. */
function syncTextLayer(project: Project): void {
	const selection = timelineAssetSelection.current;
	const track =
		selection &&
		project.content.timeline.tracks.find((track) =>
			track.clips.some((clip) => clip.id === selection.clipId)
		);
	textSelection(project).compositionId = undefined;
	textSelection(project).layer =
		track?.type === TrackType.Subtitle
			? 'arabic'
			: track?.type === TrackType.CustomClip
				? `custom:${selection!.clipId}`
				: undefined;
}

/** @returns {Set<number>} Sélection étendue aux médias liés et aux sous-titres dépendants. */
function expandedSelection(): Set<number> {
	const ids = new Set(selectedClipIds());
	if (!ids.size) return ids;
	const clips = globalState.currentProject!.content.timeline.tracks.flatMap((track) => track.clips);
	const links = new Set(
		clips.filter((c) => ids.has(c.id) && c.linkId != null).map((c) => c.linkId)
	);
	for (const c of clips) if (links.has(c.linkId)) ids.add(c.id);
	for (const c of clips) if (c.audioClipId != null && ids.has(c.audioClipId)) ids.add(c.id);
	return ids;
}
const highlighted = $derived.by(expandedSelection);

/** @param {Track} track Piste active. @param {number|null} clipId Occurrence. @param {boolean} additive Bascule le groupe.
 * @param {boolean} preserve Préserve un groupe déjà sélectionné au début d'un glissement. @param {string} layer Calque du sous-titre cliqué. @returns {void} */
export function selectTimelineClip(
	track: Track,
	clipId: number | null,
	additive = false,
	preserve = false,
	layer = 'arabic'
): void {
	const project = globalState.currentProject;
	if (project && !project.content.timeline.tracks.includes(track)) return;
	clearTransitionSelection();
	if (!project || clipId === null) {
		if (project) textSelection(project).layer = undefined;
		timelineAssetSelection.current = null;
		return;
	}
	const ids = selectedClipIds();
	const previous = timelineAssetSelection.current;
	const text = textSelection(project);
	text.dismissedLayer = undefined;
	const compactStyle = display.compact && isStyleWorkspace(project.projectEditorState.currentTab);
	if (
		track.type === TrackType.Subtitle &&
		(compactStyle ||
			(additive &&
				usesTimelineSelection(project) &&
				(previous?.layers || (text.layer && text.layer !== layer)))) &&
		((compactStyle && !additive) ||
			!ids.length ||
			(previous?.trackType === TrackType.Subtitle && ids.every((id) => track.getClipById(id))))
	) {
		const active = text.layer && isSubtitleLayer(project, text.layer) ? text.layer : 'arabic';
		const next: Record<string, number[]> = !additive
			? {}
			: previous?.project === project && previous.layers?.[active]
				? { ...previous.layers }
				: ids.length
					? { [active]: ids }
					: {};
		const current = next[layer] ?? [];
		next[layer] = current.includes(clipId)
			? current.filter((id) => id !== clipId)
			: [...current, clipId];
		if (!next[layer].length) delete next[layer];
		const focus = next[layer] ? layer : Object.keys(next).at(-1);
		// Les commandes de montage continuent à manipuler chaque clip source une seule fois.
		timelineAssetSelection.current = focus
			? {
					project,
					trackType: track.type,
					clipId: next[focus].at(-1)!,
					ids: [...new Set(Object.values(next).flat())],
					layers: compactStyle || Object.keys(next).length > 1 ? next : undefined
				}
			: null;
		if (compactStyle) {
			text.local = true;
			const { stylesEditor, timeline } = project.projectEditorState;
			stylesEditor.selectedSubtitles = [];
			// Montrer le texte hors des transitions sans déplacer le curseur lors d’un glissement.
			if (!additive && !preserve) {
				const clip = track.getClipById(clipId);
				if (
					clip &&
					(timeline.cursorPosition < clip.startTime || timeline.cursorPosition >= clip.endTime)
				)
					timeline.movePreviewTo = timeline.cursorPosition = Math.round(
						(clip.startTime + clip.endTime) / 2
					);
			}
		}
		text.compositionId = undefined;
		text.layer = focus;
		if (focus && !display.touchControls) inspector.open = true;
		return;
	}
	const link = track.clips.find((c) => c.id === clipId)?.linkId;
	const group = new Set([clipId]);
	if (link != null)
		for (const lane of project.content.timeline.tracks)
			for (const c of lane.clips) if (c.linkId === link) group.add(c.id);
	const already = ids.some((id) => group.has(id));
	const next = additive
		? already
			? ids.filter((id) => !group.has(id))
			: [...ids, clipId]
		: preserve &&
			  already &&
			  !(track.type === TrackType.Subtitle && (previous?.layers || text.layer !== layer))
			? ids
			: [clipId];
	timelineAssetSelection.current = next.length
		? {
				project,
				trackType: track.type,
				clipId: additive && already ? next.at(-1)! : clipId,
				ids: next
			}
		: null;
	syncTextLayer(project);
	if (text.layer === 'arabic') text.layer = layer;
	if (next.length && !display.touchControls && usesTimelineSelection(project))
		inspector.open = true;
}

/** @param {Track} track Piste du clip. @param {number|null} clipId Identifiant. @returns {boolean} Surbrillance du groupe. */
export function isTimelineClipSelected(track: Track, clipId: number | null): boolean {
	return clipId !== null && highlighted.has(clipId);
}

/** @param {TrackType} [type] Piste visée. @returns {boolean} Disponibilité dans la session courante. */
export function canPasteTimelineAsset(type?: TrackType): boolean {
	return (
		!!clipboard &&
		clipboard.data.project === globalState.currentProject &&
		(!type || clipboard.type === type)
	);
}

/** @param {'copy'|'cut'|'delete'} action Commande. @param {Track} [track] Piste du menu.
 * @param {number} [id] Occurrence du menu. @returns {boolean} Commande traitée. */
export function editTimelineAsset(
	action: 'copy' | 'cut' | 'delete',
	track?: Track,
	id?: number
): boolean {
	const project = globalState.currentProject;
	const transition = !track && id === undefined ? inspectedTransition() : undefined;
	if (project && transition && action === 'delete')
		return removeTransition(project, transition.track, transition.transition);
	const selection = timelineAssetSelection.current;
	if (
		!track &&
		id === undefined &&
		project &&
		selection?.project === project &&
		selection.animation &&
		action === 'delete'
	) {
		const { source, rangeIndex } = selection.animation;
		const clip = getTimelineAnimationClips().find(
			(item) => item.animation === source && item.rangeIndex === rangeIndex
		);
		if (clip?.locked) return true;
		timelineAssetSelection.current = null;
		clip?.removeAnimationRange();
		return true;
	}
	const ids = id !== undefined && !highlighted.has(id) ? [id] : selectedClipIds();
	if (!project || !ids.length) return false;
	const owner =
		track ?? project.content.timeline.tracks.find((t) => t.clips.some((c) => c.id === ids[0]));
	if (!owner || !project.content.timeline.tracks.includes(owner)) return false;
	if (id !== undefined && !owner.getClipById(id)) return false;
	// L’éditeur de sous-titres doit aussi libérer la saisie et rétablir les repères de fin.
	if (
		action === 'delete' &&
		owner.type === TrackType.Subtitle &&
		ids.length === 1 &&
		project.projectEditorState.currentTab === ProjectEditorTabs.SubtitlesEditor
	) {
		const subtitle = owner.getClipById(ids[0]);
		if (!subtitle) return false;
		removeSubtitles(project, subtitle);
		if (!owner.getClipById(ids[0])) timelineAssetSelection.current = null;
		return true;
	}
	// Le menu du second flux d'une paire doit aussi en faire l'ancre du collage.
	const data =
		action === 'delete' ? null : copyTimelineClips(project, id === undefined ? ids : [id, ...ids]);
	if (!data && action !== 'delete') return false;
	if (action !== 'copy') {
		if (!deleteTimelineClips(project, ids)) {
			if (selectionTouchesLockedSubtitles(project, ids)) notifySubtitleLock(project);
			return false;
		}
		timelineAssetSelection.current = null;
		syncTextLayer(project);
		globalState.updateVideoPreviewUI();
	}
	if (data) clipboard = { type: owner.type, data };
	return true;
}

/** @param {number} [time] Destination. @param {Track} [target] Piste préférée.
 * @param {boolean} [duplicate] Duplique directement la sélection.
 * @param {string} [edition] Piste de traduction ciblée. @returns {boolean} Insertion effectuée. */
export function pasteTimelineAsset(
	time = globalState.currentProject?.projectEditorState.timeline.cursorPosition,
	target?: Track,
	duplicate = false,
	edition?: string
): boolean {
	const project = globalState.currentProject;
	if (!project || time === undefined) return false;
	const ids = duplicate
		? duplicateTimelineClips(project, selectedClipIds(), time, target)
		: clipboard && canPasteTimelineAsset()
			? pasteTimelineClips(project, clipboard.data, time, target)
			: null;
	if (!ids?.length) {
		if (
			target?.type === TrackType.Subtitle ||
			(duplicate
				? selectionTouchesLockedSubtitles(project, selectedClipIds())
				: clipboard?.data.clips.some(({ track }) => track.type === TrackType.Subtitle))
		)
			notifySubtitleLock(project);
		return false;
	}
	const lane = project.content.timeline.tracks.find((t) => t.clips.some((c) => c.id === ids[0]))!;
	timelineAssetSelection.current = {
		project,
		trackType: lane.type,
		clipId: ids[0],
		ids
	};
	const layer = edition ?? (duplicate ? textSelection(project).layer : undefined);
	syncTextLayer(project);
	if (layer && lane.type === TrackType.Subtitle && isSubtitleLayer(project, layer))
		textSelection(project).layer = layer;
	globalState.updateVideoPreviewUI();
	return true;
}

/** @returns {'link'|'unlink'|null} Action applicable aux groupes sélectionnés. */
export function linkAction() {
	const ids = new Set(selectedClipIds());
	if (!ids.size) return null;
	const selected = globalState.currentProject!.content.timeline.tracks.flatMap((t) =>
		t.clips.filter((c) => ids.has(c.id))
	);
	if (!selected.length || selected.some((c) => c.type !== 'Asset')) return null;
	if (selected[0].linkId != null && selected.every((c) => c.linkId === selected[0].linkId))
		return 'unlink';
	return selected.length > 1 ? 'link' : null;
}

/** @returns {void} Conserve le dernier membre actif après une dissociation. */
export function toggleMediaLink(): void {
	const project = globalState.currentProject;
	const active = timelineAssetSelection.current;
	if (!project || !active || active.animation) return;
	const ids = selectedClipIds();
	if (linkAction() === 'unlink') {
		if (unlinkTimelineClips(project, ids)) active.ids = [active.clipId];
	} else if (linkAction() === 'link') linkTimelineClips(project, ids);
}

/** @returns {Promise<void>} Coupe groupée au curseur de la session visible. */
export async function splitSelection(): Promise<void> {
	const project = globalState.currentProject;
	if (project && selectionTouchesLockedSubtitles(project, selectedClipIds())) {
		notifySubtitleLock(project);
		return;
	}
	if (
		project &&
		(await splitTimelineClips(
			project,
			selectedClipIds(),
			globalState.getTimelineState.cursorPosition
		)) &&
		project === globalState.currentProject
	)
		globalState.updateVideoPreviewUI();
}
