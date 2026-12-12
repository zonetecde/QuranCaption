import { globalState } from '$lib/runes/main.svelte';
import {
	moveManualWordByWordSelectedWordEndToCursor,
	moveManualWordByWordSelectedWordStartToCursor
} from '$lib/services/WbwHelper';

/**
 * Déplace une borne et son voisin au curseur, ou transfère les mots de part et d'autre.
 * @param {'start'|'end'} edge Borne à modifier.
 * @param {boolean} [transferWords] Répartit aussi les mots lors du déplacement.
 * @returns {Promise<void>} Fin du recalage.
 */
export async function setSubtitleBoundary(
	edge: 'start' | 'end',
	transferWords = false
): Promise<void> {
	if (!globalState.currentProject) return;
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
		if (current) await track.createWordBoundaryResize(current.id, edge)?.(time);
		return;
	}

	// Une position extérieure peut étendre la piste. Un trou interne ne cible aucun segment.
	let clip = current;
	if (!clip) {
		const outer = start ? track.clips[0] : track.getLastClip();
		if (!outer || (start ? time >= outer.startTime : time <= outer.endTime)) return;
		clip = outer;
	}
	if (track.resizeBoundary(clip, edge, time, 'cursor')) globalState.updateVideoPreviewUI();
}
