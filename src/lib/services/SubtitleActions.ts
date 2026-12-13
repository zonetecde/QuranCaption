import LL from '$lib/i18n/i18n-svelte';
import toast from 'svelte-5-french-toast';
import { get } from 'svelte/store';
import { isTimedSubtitle } from '$lib/classes/SpeechClip.svelte';
import {
	type Clip,
	type PredefinedSubtitleType,
	PredefinedSubtitleClip,
	SilenceClip,
	SubtitleClip
} from '$lib/classes/Clip.svelte';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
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

/**
 * Coupe le segment visé et, si demandé, prépare l'édition de ses deux parties.
 * @param {Clip | null} clip Segment choisi par la commande.
 * @param {{forceExactCursor: boolean, duplicateText?: boolean, clearSelection?: boolean, editParts?: boolean}} options Comportement de la coupe.
 * @returns {Promise<void>} Fin de la coupe et de l'actualisation de l'éditeur.
 */
export async function splitSubtitle(
	clip: Clip | null,
	{
		forceExactCursor,
		duplicateText,
		clearSelection,
		editParts
	}: {
		forceExactCursor: boolean;
		duplicateText?: boolean;
		clearSelection?: boolean;
		editParts?: boolean;
	}
): Promise<void> {
	const project = globalState.currentProject;
	if (
		!project ||
		!(
			isTimedSubtitle(clip) ||
			clip instanceof PredefinedSubtitleClip ||
			clip instanceof SilenceClip
		)
	)
		return;
	const track = globalState.getSubtitleTrack;
	if (!track.clips.includes(clip)) return;
	const cursor = globalState.getTimelineState.cursorPosition;
	if (cursor <= clip.startTime || cursor >= clip.endTime) {
		toast.error(get(LL).editor.cursorMustBeInsideSubtitle());
		return;
	}
	const success =
		project.kind === 'speech'
			? await globalState.getSpeechTrack.splitSubtitle(clip.id, cursor, {
					forceExactCursor,
					duplicateText
				})
			: await globalState.getRecitationTrack.splitSubtitle(clip.id, cursor, { forceExactCursor });
	if (globalState.currentProject !== project) return;
	if (!success) {
		if (cursor - clip.startTime < 100 || clip.endTime - cursor < 100)
			toast.error(get(LL).editor.clipsTooShort());
		return;
	}

	project.detail.updateVideoDetailAttributes(project.content.timeline);
	if (clearSelection) globalState.getStylesState.clearSelection();
	if (editParts) {
		const editor = globalState.getSubtitlesEditorState;
		editor.editSubtitle = clip;
		editor.pendingSplitEditNextId = track.getClipAfter(clip.id)?.id ?? null;
	}
	globalState.updateVideoPreviewUI();
}

/**
 * Supprime les clips ciblés et recale leurs voisins dans une seule transaction.
 * @param {number | 'selection'} target Identifiant du segment ou sélection de la timeline.
 * @returns {void}
 */
export function removeSubtitles(target: number | 'selection'): void {
	const project = globalState.currentProject;
	if (!project) return;
	const track = globalState.getSubtitleTrack;
	const styles = globalState.getStylesState;
	const ids = target === 'selection' ? styles.selectedSubtitles.map((clip) => clip.id) : [target];
	if (!ids.length) return;
	ProjectHistoryManager.track('remove subtitles', () => {
		if (target === 'selection') styles.clearSelection();
		else if (styles.isSelected(target)) styles.removeSelection(target);
		for (const id of ids) track.removeClip(id, true);
		const editor = globalState.getSubtitlesEditorState;
		if (editor.editSubtitle && ids.includes(editor.editSubtitle.id)) {
			editor.editSubtitle = null;
			editor.pendingSplitEditNextId = null;
		} else if (editor.pendingSplitEditNextId != null && ids.includes(editor.pendingSplitEditNextId))
			editor.pendingSplitEditNextId = null;
		globalState.updateVideoPreviewUI();
		project.detail.updateVideoDetailAttributes(project.content.timeline);
	});
}

/**
 * Ajoute un silence ou un sous-titre prédéfini et actualise les informations du projet.
 * @param {PredefinedSubtitleType | 'Silence'} preset Type à ajouter.
 * @param {number} [beforeClipId] Segment devant lequel insérer le silence depuis le menu.
 * @returns {boolean} Vrai si l'ajout a réussi.
 */
export function addSubtitlePreset(
	preset: PredefinedSubtitleType | 'Silence',
	beforeClipId?: number
): boolean {
	const project = globalState.currentProject;
	if (!project || (project.kind === 'speech' && preset !== 'Silence')) return false;
	const track = globalState.getSubtitleTrack;
	const end = globalState.getTimelineState.cursorPosition;
	const added =
		preset === 'Silence'
			? track.addSilence(end, beforeClipId)
			: globalState.getRecitationTrack.addPredefinedSubtitle(preset, end);
	if (added) project.detail.updateVideoDetailAttributes(project.content.timeline);
	else
		toast.error(
			beforeClipId === undefined
				? get(LL).editor.endTimeMustBeGreater()
				: get(LL).editor.cannotAddSilenceTooShort()
		);
	return added;
}

/**
 * Termine la modification ou ouvre la seconde partie d'une coupe sans perdre la sélection.
 * @param {number} currentId Identifiant avant remplacement du segment.
 * @returns {boolean} Vrai si une séquence de découpage était en cours.
 */
export function finishSubtitleEdit(currentId: number): boolean {
	const editor = globalState.getSubtitlesEditorState;
	const pending = editor.pendingSplitEditNextId;
	editor.pendingSplitEditNextId = null;
	const next =
		pending != null && pending !== currentId
			? globalState.getSubtitleTrack.getClipById(pending)
			: null;
	editor.editSubtitle =
		isTimedSubtitle(next) || next instanceof SilenceClip || next instanceof PredefinedSubtitleClip
			? next
			: null;
	return pending != null;
}

/**
 * Applique le préréglage à l'extrait en cours avant de passer au suivant.
 * @param {SubtitleClip | SilenceClip | PredefinedSubtitleClip} clip Extrait en cours.
 * @param {Exclude<PredefinedSubtitleType, 'Other'> | 'Silence'} preset Type de remplacement.
 * @returns {void}
 */
export function applySubtitlePreset(
	clip: SubtitleClip | SilenceClip | PredefinedSubtitleClip,
	preset: Exclude<PredefinedSubtitleType, 'Other'> | 'Silence'
): void {
	ProjectHistoryManager.track('edit subtitle type', () => {
		globalState.getRecitationTrack.editSubtitleToSpecial(clip, preset);
		finishSubtitleEdit(clip.id);
	});
}
