import { get } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import toast from 'svelte-5-french-toast';
import ModalManager from '$lib/components/modals/ModalManager';
import { usesTimelineSelection } from '$lib/editor/selection/textSelection.svelte';
import { clearSelection } from '$lib/editor/selection/selection';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { editorSignal, getProjectSession } from '$lib/editor/session/projectSession';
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
import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { type Clip } from '$lib/classes/timeline/clips/Clip.svelte';
import { removeSubtitles, splitSubtitle } from '$lib/services/subtitles/SubtitleActions';
import {
	canRequestWordTimings,
	requestWordTimings
} from '../tabs/subtitlesEditor/requestWordTimings';

export { setSubtitleBoundary } from '$lib/services/subtitles/SubtitleActions';

/** Demande confirmation avant de vider la piste de sous-titres du projet actif.
 * @returns {Promise<void>} Fin de la confirmation et de la suppression éventuelle.
 */
export async function removeAllSubtitles(): Promise<void> {
	const project = globalState.currentProject;
	if (!project) return;

	const track = globalState.getSubtitleTrack;
	const current = getProjectSession(project).history.checkpoint();
	const subtitleCount = track.clips.length;
	if (subtitleCount === 0) {
		await ModalManager.errorModal(
			get(LL).editor.noSubtitlesToRemove(),
			get(LL).editor.noSubtitlesError()
		);
		return;
	}

	const confirmed = await ModalManager.confirmModal(
		get(LL).editor.removeAllSubtitlesConfirm({ count: subtitleCount }),
		true
	);

	if (!confirmed || globalState.currentProject !== project || !current()) return;

	ProjectHistoryManager.track('remove all subtitles', () => {
		track.clips = [];
		if (project.kind === 'speech') {
			globalState.getSpeechTrack.rawTranscription = null;
			project.detail.transcriptionProgress = 0;
			project.detail.translations = {};
		}
	});
	clearSelection(project);
	globalState.updateVideoPreviewUI();
}

/** Supprime les sous-titres sélectionnés en une seule opération.
 * @returns {void}
 */
export function handleRemoveSelectedSubtitles(): void {
	const project = globalState.currentProject;
	if (project) removeSubtitles(project, 'selection');
}

/** Supprime la sélection de l’éditeur, ou le clip au curseur à défaut.
 * @returns {void}
 */
export function handleRemoveSubtitleAtCursor(): void {
	const project = globalState.currentProject;
	if (!project) return;
	const { currentTab, subtitlesEditor, timeline } = project.projectEditorState;
	if (currentTab === ProjectEditorTabs.SubtitlesEditor && subtitlesEditor.editSubtitle)
		return removeSubtitles(project, subtitlesEditor.editSubtitle);
	if (!usesTimelineSelection(project) && globalState.selectedStyleSubtitles.length)
		return removeSubtitles(project, 'selection');
	const clip = project.content.timeline.getSubtitleTrack().getCurrentClip(timeline.cursorPosition);
	if (clip) removeSubtitles(project, clip);
}

/** Découpe la sélection ou le sous-titre courant.
 * @param {Clip} [target] Sous-titre explicitement visé dans le menu contextuel.
 * @param {'words' | 'cursor' | 'keep'} mode Frontière de mot, curseur exact ou texte dupliqué.
 * @returns {Promise<void>}
 */
export async function handleSplitSubtitle(
	mode: 'words' | 'cursor' | 'keep',
	target?: Clip
): Promise<void> {
	const project = globalState.currentProject;
	if (!project) return;
	const selected = globalState.selectedStyleSubtitles;
	const clip =
		target ??
		(selected.length === 1
			? selected[0]
			: globalState.getSubtitleTrack.getCurrentClip(globalState.getTimelineState.cursorPosition));
	await splitSubtitle(clip, {
		forceExactCursor: mode !== 'words',
		duplicateText: mode === 'keep',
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
	const clip = project.content.timeline
		.getRecitationTrack()
		.getCurrentClip(globalState.getTimelineState.cursorPosition);
	if (canRequestWordTimings(project, clip)) await requestWordTimings(project, clip);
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
