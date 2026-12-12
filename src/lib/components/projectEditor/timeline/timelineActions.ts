import { globalState, type QuickTimelineEditorMode } from '$lib/runes/main.svelte';
import { ProjectEditorTabs, SubtitleClip, PredefinedSubtitleClip, SilenceClip } from '$lib/classes';
import {
	moveManualWordByWordSelectedWordEndToCursor,
	moveManualWordByWordSelectedWordStartToCursor
} from '$lib/services/WbwHelper';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
import { scheduleWbwRealign } from '$lib/services/AutoSegmentation';

/** Supprime les sous-titres sélectionnés en une seule opération.
 * @returns {void}
 */
export function handleRemoveSelectedSubtitles(): void {
	const currentProject = globalState.currentProject;
	if (!currentProject) return;

	ProjectHistoryManager.track('remove timeline subtitles', () => {
		const selectedClipIds = globalState.getStylesState.selectedSubtitles.map(
			(subtitle) => subtitle.id
		);
		if (selectedClipIds.length === 0) return;

		const subtitleTrack = globalState.getSubtitleTrack;
		globalState.getStylesState.clearSelection();

		selectedClipIds.forEach((id) => subtitleTrack.removeClip(id, true));
		currentProject.detail.updateVideoDetailAttributes();
	});
}

/** Supprime le sous-titre ou le silence sous le curseur.
 * @returns {void}
 */
export function handleRemoveSubtitleAtCursor(): void {
	const currentProject = globalState.currentProject;
	if (!currentProject) return;

	ProjectHistoryManager.track('remove timeline subtitles', () => {
		const subtitleTrack = globalState.getSubtitleTrack;
		const clip = subtitleTrack.getCurrentClip(globalState.getTimelineState.cursorPosition);
		if (
			!(
				clip instanceof SubtitleClip ||
				clip instanceof PredefinedSubtitleClip ||
				clip instanceof SilenceClip
			)
		)
			return;

		if (globalState.getStylesState.isSelected(clip.id)) {
			globalState.getStylesState.removeSelection(clip.id);
		}
		subtitleTrack.removeClip(clip.id, true);
		currentProject.detail.updateVideoDetailAttributes();
	});
}

/** Découpe la sélection ou le sous-titre courant.
 * @param {boolean} forceExactCursor Désactive l’alignement sur les mots.
 * @returns {Promise<void>}
 */
export async function handleSplitSubtitle(forceExactCursor: boolean): Promise<void> {
	const currentProject = globalState.currentProject;
	if (!currentProject) return;

	let clipToSplit: SubtitleClip | PredefinedSubtitleClip | SilenceClip | null = null;

	const selectedSubtitles = globalState.getStylesState.selectedSubtitles;
	if (selectedSubtitles.length === 1) {
		clipToSplit = selectedSubtitles[0];
	} else {
		const cursorPosition = globalState.getTimelineState.cursorPosition;
		const subtitleTrack = globalState.getSubtitleTrack;
		const clipUnderCursor = subtitleTrack.getCurrentClip(cursorPosition);

		if (
			clipUnderCursor &&
			(clipUnderCursor.type === 'Subtitle' ||
				clipUnderCursor.type === 'Pre-defined Subtitle' ||
				clipUnderCursor.type === 'Silence')
		) {
			clipToSplit = clipUnderCursor;
		}
	}

	if (
		clipToSplit &&
		(clipToSplit.type === 'Subtitle' ||
			clipToSplit.type === 'Pre-defined Subtitle' ||
			clipToSplit.type === 'Silence')
	) {
		const subtitleTrack = globalState.getSubtitleTrack;
		const success = await subtitleTrack.splitSubtitle(clipToSplit.id, {
			forceExactCursor
		});
		if (success) {
			currentProject.detail.updateVideoDetailAttributes();
			globalState.getStylesState.clearSelection();

			// Start editing the first subtitle
			// only if we are on the subtitles editor tab
			if (
				globalState.currentProject?.projectEditorState.currentTab ===
				ProjectEditorTabs.SubtitlesEditor
			) {
				globalState.getSubtitlesEditorState.editSubtitle = clipToSplit;
				const nextClip = subtitleTrack.getClipAfter(clipToSplit.id);
				globalState.getSubtitlesEditorState.pendingSplitEditNextId = nextClip?.id ?? null;
			}
		}
	}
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
 * @returns {SubtitleClip | null}
 */
function resolveQuickEditableSubtitleClip(): SubtitleClip | null {
	if (!globalState.currentProject) return null;

	const selectedSubtitles = globalState.getStylesState.selectedSubtitles;
	if (selectedSubtitles.length === 1 && selectedSubtitles[0] instanceof SubtitleClip) {
		return selectedSubtitles[0];
	}

	const cursorPosition = globalState.getTimelineState.cursorPosition;
	const clipUnderCursor = globalState.getSubtitleTrack.getCurrentClip(cursorPosition);
	if (clipUnderCursor instanceof SubtitleClip) {
		return clipUnderCursor;
	}

	return globalState.getSubtitleClips.at(-1) ?? null;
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
	if (!(clip instanceof SubtitleClip)) return;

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
	if (!(currentClip instanceof SubtitleClip)) return;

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
 * Déplace une borne et son voisin au curseur, ou transfère les mots de part et d'autre.
 * @param {'start'|'end'} edge Borne à modifier.
 * @param {boolean} transferWords Répartit aussi les mots lors du déplacement.
 * @returns {Promise<void>} Fin du recalage.
 */
export async function setSubtitleBoundary(
	edge: 'start' | 'end',
	transferWords: boolean
): Promise<void> {
	const start = edge === 'start';
	if (globalState.shared.wbwEdit.active) {
		if (start) moveManualWordByWordSelectedWordStartToCursor();
		else moveManualWordByWordSelectedWordEndToCursor();
		return;
	}
	const track = globalState.getSubtitleTrack;
	const time = globalState.getTimelineState.cursorPosition;
	const current = track.getCurrentClip(time);
	if (transferWords) {
		const resize = current && track.createWordBoundaryResize(current.id, edge);
		if (await resize?.(time)) globalState.currentProject?.detail.updateVideoDetailAttributes();
		return;
	}
	const clip = current ?? (start ? track.clips[0] : track.getLastClip());
	if (!clip || (start ? time >= clip.endTime - 50 : time <= clip.startTime + 50)) return;
	ProjectHistoryManager.track('move subtitle boundary', () => {
		if (start) {
			clip.setStartTime(time);
			if (current) track.getClipBefore(clip.id)?.setEndTime(time - 1);
		} else {
			clip.setEndTime(time);
			if (current) track.getClipAfter(clip.id)?.setStartTime(time + 1);
		}
		globalState.currentProject?.detail.updateVideoDetailAttributes();
		globalState.updateVideoPreviewUI();
	});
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
