import type { TimedSubtitle } from '$lib/classes/tracks/subtitles/SubtitleVisualMergeService';
import { isTimedSubtitle } from '$lib/classes/SpeechClip.svelte';
import { globalState, type QuickTimelineEditorMode } from '$lib/runes/main.svelte';
import { ProjectEditorTabs, SubtitleClip } from '$lib/classes';
import { removeSubtitles, splitSubtitle } from '$lib/services/SubtitleActions';
import { scheduleWbwRealign } from '$lib/services/AutoSegmentation';

export { setSubtitleBoundary } from '$lib/services/SubtitleActions';

/** Supprime les sous-titres sélectionnés en une seule opération.
 * @returns {void}
 */
export function handleRemoveSelectedSubtitles(): void {
	removeSubtitles('selection');
}

/** Supprime le sous-titre ou le silence sous le curseur.
 * @returns {void}
 */
export function handleRemoveSubtitleAtCursor(): void {
	if (!globalState.currentProject) return;
	const clip = globalState.getSubtitleTrack.getCurrentClip();
	if (clip) removeSubtitles(clip.id);
}

/** Découpe la sélection ou le sous-titre courant.
 * @param {boolean} forceExactCursor Désactive l’alignement sur les mots.
 * @returns {Promise<void>}
 */
export async function handleSplitSubtitle(forceExactCursor: boolean): Promise<void> {
	const project = globalState.currentProject;
	if (!project) return;
	const selected = globalState.getStylesState.selectedSubtitles;
	const clip = selected.length === 1 ? selected[0] : globalState.getSubtitleTrack.getCurrentClip();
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

	const frameDurationMs = 1000 / Math.max(globalState.getExportState.fps, 1);
	movePlayhead(direction * frameDurationMs);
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
 * @returns {void}
 */
export function handleRefetchWbwTimestamps(): void {
	const clip = globalState.getSubtitleTrack.getCurrentClip(
		globalState.getTimelineState.cursorPosition
	);
	if (!(clip instanceof SubtitleClip)) return;

	scheduleWbwRealign([clip], { reason: 'shortcut' });
}

/** Privilégie la sélection puis le curseur puis le dernier sous-titre.
 * @returns {TimedSubtitle | null}
 */
function resolveQuickEditableSubtitleClip(): TimedSubtitle | null {
	if (!globalState.currentProject) return null;

	const selectedSubtitles = globalState.getStylesState.selectedSubtitles;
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
	if (!timelineTracksDiv) return;

	const cursorPosition = globalState.getTimelineState.cursorPosition;
	const currentClip = globalState.getSubtitleTrack.getCurrentClip(cursorPosition);
	if (!isTimedSubtitle(currentClip)) return;

	const buttons = Array.from(
		timelineTracksDiv.querySelectorAll<HTMLButtonElement>('.timeline-quick-merge-button')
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
		closestButton.click();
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
	state.cursorPosition = delta === undefined ? 1 : Math.max(1, state.cursorPosition + delta);
	state.movePreviewTo = state.cursorPosition;
	preview.scrollTimelineToCursor();
}
