import { get } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import toast from 'svelte-5-french-toast';
import { editorSignal } from '$lib/editor/session/projectSession';
import { normalizeTimelineAudio } from '$lib/services/media/AudioNormalizationService';
import {
	firstFrameAtOrAfter,
	frameRate,
	frameTime,
	normalizeTimeMs,
	playbackFps,
	timelineMs,
	toMs
} from '$lib/core/time';
import type { TimedSubtitle } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { globalState, type QuickTimelineEditorMode } from '$lib/runes/globalState.svelte';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { removeSubtitles, splitSubtitle } from '$lib/services/subtitles/SubtitleActions';
import ModalManager from '$lib/components/modals/ModalManager';
import {
	localWordTimingReady,
	supportsLocalWordTiming
} from '$lib/services/segmentation/local-word-timing';
import { scheduleWbwRealign } from '$lib/services/segmentation/auto-realign.svelte';

export { setSubtitleBoundary } from '$lib/services/subtitles/SubtitleActions';

/** Supprime les sous-titres sélectionnés en une seule opération.
 * @returns {void}
 */
export function handleRemoveSelectedSubtitles(): void {
	const project = globalState.currentProject;
	if (project) removeSubtitles(project, 'selection');
}

/** Supprime le sous-titre ou le silence sous le curseur.
 * @returns {void}
 */
export function handleRemoveSubtitleAtCursor(): void {
	const project = globalState.currentProject;
	if (!project) return;
	const clip = project.content.timeline
		.getSubtitleTrack()
		.getCurrentClip(project.projectEditorState.timeline.cursorPosition);
	if (clip) removeSubtitles(project, clip);
}

/** Découpe la sélection ou le sous-titre courant.
 * @param {boolean} forceExactCursor Désactive l’alignement sur les mots.
 * @returns {Promise<void>}
 */
export async function handleSplitSubtitle(forceExactCursor: boolean): Promise<void> {
	const project = globalState.currentProject;
	if (!project) return;
	const selected = globalState.selectedStyleSubtitles;
	const clip =
		selected.length === 1
			? selected[0]
			: globalState.getSubtitleTrack.getCurrentClip(globalState.getTimelineState.cursorPosition);
	await splitSubtitle(clip, {
		forceExactCursor: project.kind === 'speech' || forceExactCursor,
		duplicateText: project.kind === 'speech' && forceExactCursor,
		clearSelection: true,
		editParts: project.projectEditorState.currentTab === ProjectEditorTabs.SubtitlesEditor
	});
}

/** Avance ou recule d’une image.
 * @param {number} direction Sens de déplacement.
 * @returns {void}
 */
export function moveCursorByFrame(direction: number): void {
	if (globalState.getVideoPreviewState.isPlaying) return;

	const rate = frameRate(playbackFps(globalState.getExportState.fps));
	const cursor = globalState.getTimelineState.cursorPosition;
	const time = timelineMs(cursor);
	const next = firstFrameAtOrAfter(time, rate);
	const index = direction > 0 && frameTime(next, rate) > time ? next : next + direction;
	movePlayhead(toMs(frameTime(Math.max(0, index), rate)) - cursor);
}

/** Rejoint le segment marqué suivant.
 * @returns {void}
 */
export function handleNextMarkedSegment(): void {
	const nextClip = globalState.getSubtitleTrack.getNextMarkedClip(
		globalState.getTimelineState.cursorPosition
	);
	if (!nextClip) return;

	globalState.getTimelineState.cursorPosition = nextClip.startTime;
	globalState.getTimelineState.movePreviewTo = nextClip.startTime;
	globalState.getVideoPreviewState.scrollTimelineToCursor();
}

/** Rejoint le segment marqué précédent.
 * @returns {void}
 */
export function handlePreviousMarkedSegment(): void {
	const previousClip = globalState.getSubtitleTrack.getPreviousMarkedClip(
		globalState.getTimelineState.cursorPosition
	);
	if (!previousClip) return;

	globalState.getTimelineState.cursorPosition = previousClip.startTime;
	globalState.getTimelineState.movePreviewTo = previousClip.startTime;
	globalState.getVideoPreviewState.scrollTimelineToCursor();
}

/** Demande le réalignement des mots au curseur.
 * @returns {Promise<void>} Planification ou configuration du moteur.
 */
export async function handleRefetchWbwTimestamps(): Promise<void> {
	const project = globalState.currentProject;
	if (project?.kind !== 'recitation') return;
	const signal = editorSignal(project);
	const track = project.content.timeline.getRecitationTrack();
	const clip = track.getCurrentClip(globalState.getTimelineState.cursorPosition);
	if (!(clip instanceof SubtitleClip) || track.locked || clip.wbwTimestampsManuallyEdited) return;
	const { source, audioId } = project.content.segmentationContext;
	if (!(source === 'api' && audioId && clip.alignmentMetadata?.source !== 'local')) {
		const ready = supportsLocalWordTiming(project) && (await localWordTimingReady());
		if (signal?.aborted || globalState.currentProject !== project || !track.clips.includes(clip))
			return;
		if (!ready) {
			void ModalManager.localWordTimingSetup(project);
			return;
		}
	}
	scheduleWbwRealign([clip], { reason: 'shortcut' });
}

/** Privilégie la sélection puis le curseur puis le dernier sous-titre.
 * @returns {TimedSubtitle | null}
 */
function resolveQuickEditableSubtitleClip(): TimedSubtitle | null {
	if (!globalState.currentProject) return null;

	const selectedSubtitles = globalState.selectedStyleSubtitles;
	if (selectedSubtitles.length === 1 && isTimedSubtitle(selectedSubtitles[0])) {
		return selectedSubtitles[0];
	}

	const cursorPosition = globalState.getTimelineState.cursorPosition;
	const clipUnderCursor = globalState.getSubtitleTrack.getCurrentClip(cursorPosition);
	if (isTimedSubtitle(clipUnderCursor)) {
		return clipUnderCursor;
	}

	return globalState.getSubtitleTrack.clips.findLast(isTimedSubtitle) ?? null;
}

/** Ouvre la modification rapide du sous-titre.
 * @returns {void}
 */
export function handleOpenQuickSubtitleEditor(): void {
	const clipToEdit = resolveQuickEditableSubtitleClip();
	if (!clipToEdit) return;
	globalState.openQuickTimelineEditor(clipToEdit.id, 'subtitle');
}

/** Ouvre la synchronisation rapide des mots.
 * @returns {void}
 */
export function handleOpenQuickWbwTimestampEditor(): void {
	const clipToEdit = resolveQuickEditableSubtitleClip();
	if (!clipToEdit) return;

	globalState.openQuickTimelineEditor(clipToEdit.id, 'wbwTimestamp');
}

/** Ouvre l’éditeur rapide au curseur.
 * @param {QuickTimelineEditorMode} mode Type d’édition demandé.
 * @returns {void}
 */
export function openQuickEditorForSubtitleAtCursor(mode: QuickTimelineEditorMode): void {
	const cursorPosition = globalState.getTimelineState.cursorPosition;
	const clip = globalState.getSubtitleTrack.getCurrentClip(cursorPosition);
	if (!isTimedSubtitle(clip)) return;

	if (mode === 'translation') {
		globalState.getTranslationsState.isTranslationWbwMappingMode = false;
		globalState.getTranslationsState.isInlineStyleMode = false;
	}
	globalState.openQuickTimelineEditor(clip.id, mode);
}

/** Actionne la fusion visible la plus proche du curseur.
 * @param {HTMLElement | null} timelineTracksDiv Zone de pistes active.
 * @returns {void}
 */
export function handleQuickMergeAtCursor(timelineTracksDiv: HTMLElement | null): void {
	quickMergeTarget(timelineTracksDiv)?.click();
}

/** Recherche la même séparation pour la disponibilité et l'exécution de la fusion.
 * @param {HTMLElement | null} timelineTracksDiv Zone de pistes active.
 * @returns {HTMLButtonElement | undefined} Contrôle de fusion accessible au curseur.
 */
export function quickMergeTarget(
	timelineTracksDiv: HTMLElement | null
): HTMLButtonElement | undefined {
	if (!timelineTracksDiv) return;

	const cursorPosition = globalState.getTimelineState.cursorPosition;
	const currentClip = globalState.getSubtitleTrack.getCurrentClip(cursorPosition);
	if (!isTimedSubtitle(currentClip)) return;

	const lane = timelineTracksDiv.dataset.selectedLane;
	const buttons = Array.from(
		timelineTracksDiv.querySelectorAll<HTMLButtonElement>(
			lane?.startsWith('translation:')
				? '[data-lane="' + CSS.escape(lane) + '"] .timeline-quick-merge-button'
				: '[data-kind="Subtitle"] .timeline-quick-merge-button'
		)
	).filter(
		(button) =>
			Number(button.dataset.leftClipId) === currentClip.id ||
			Number(button.dataset.rightClipId) === currentClip.id
	);
	const closestButton = buttons.reduce<HTMLButtonElement | null>((closest, button) => {
		const position = Number(button.dataset.timelinePositionMs);
		if (!Number.isFinite(position)) return closest;
		if (!closest) return button;

		const closestPosition = Number(closest.dataset.timelinePositionMs);
		return Math.abs(position - cursorPosition) < Math.abs(closestPosition - cursorPosition)
			? button
			: closest;
	}, null);

	const closestPosition = Number(closestButton?.dataset.timelinePositionMs);
	if (
		closestButton &&
		Math.abs(closestPosition - cursorPosition) <= (currentClip.endTime - currentClip.startTime) / 2
	) {
		if (!closestButton.disabled) return closestButton;
	}
}

/**
 * Déplace la lecture d'un intervalle ou revient au début en pause.
 * @param {number} [delta] Décalage en ms, omis pour le retour au début.
 * @returns {void}
 */
export function movePlayhead(delta?: number): void {
	const preview = globalState.getVideoPreviewState;
	const state = globalState.getTimelineState;
	if (delta === undefined && preview.isPlaying) preview.togglePlayPause();
	state.cursorPosition =
		delta === undefined ? 1 : Math.max(1, normalizeTimeMs(state.cursorPosition + delta));
	state.movePreviewTo = state.cursorPosition;
	preview.scrollTimelineToCursor();
}

/**
 * @param {number} [trackId] Piste sélectionnée.
 * @returns {Promise<void>} Affiche le résultat uniquement dans la vue qui a lancé l'analyse.
 */
export async function handleNormalizeAudio(trackId?: number): Promise<void> {
	const project = globalState.currentProject;
	if (!project) return;
	const signal = editorSignal(project);
	const loading = toast.loading(get(LL).common.loading());
	const tools = get(LL).tools;
	try {
		const result = await normalizeTimelineAudio(project, trackId, signal);
		if (signal?.aborted || result === 'cancelled') return;
		if (result === 'normalized') toast.success(Reflect.get(tools, 'normalizeAudioSuccess')());
		else toast.error(Reflect.get(tools, 'normalizeAudioNoClips')());
	} catch (error) {
		console.error('Audio normalization failed:', error);
		if (!signal?.aborted) toast.error(Reflect.get(tools, 'normalizeAudioFailed')());
	} finally {
		toast.dismiss(loading);
	}
}
