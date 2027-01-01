import { translationLock } from '$lib/editor/translations/translationEdits';
import type { Project } from '$lib/classes/project/Project';
import {
	editorSignal,
	getProjectSession,
	projectChanged
} from '$lib/editor/session/projectSession';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { clearSelection, removeSubtitleSelection } from '$lib/editor/selection/selection';
import LL from '$lib/i18n/i18n-svelte';
import toast from 'svelte-5-french-toast';
import { get } from 'svelte/store';
import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import {
	type Clip,
	type PredefinedSubtitleType,
	PredefinedSubtitleClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	moveManualWordByWordSelectedWordEndToCursor,
	moveManualWordByWordSelectedWordStartToCursor
} from '$lib/services/translations/WbwHelper';

/** @param {Project} project Document concerné.
 * @returns {boolean} La commande est refusée et la piste à déverrouiller est indiquée. */
export function notifySubtitleLock(project: Project): boolean {
	const message = translationLock(project);
	if (message && typeof window !== 'undefined') toast.error(message, { id: 'subtitle-track-lock' });
	return !!message;
}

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
	if (!globalState.currentProject || notifySubtitleLock(globalState.currentProject)) return;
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
		clearSelection: clearAfterSplit,
		editParts
	}: {
		forceExactCursor: boolean;
		duplicateText?: boolean;
		clearSelection?: boolean;
		editParts?: boolean;
	}
): Promise<void> {
	const project = globalState.currentProject;
	if (!project || !(isTimedSubtitle(clip) || clip instanceof PredefinedSubtitleClip)) return;
	const track = project.content.timeline.getSubtitleTrack();
	if (!track.clips.includes(clip) || notifySubtitleLock(project)) return;
	const cursor = project.projectEditorState.timeline.cursorPosition;
	if (cursor <= clip.startTime || cursor >= clip.endTime) {
		toast.error(get(LL).editor.cursorMustBeInsideSubtitle());
		return;
	}
	const signal = editorSignal(project);
	const success =
		project.kind === 'speech'
			? await getSpeechTrack(project).splitSubtitle(clip.id, cursor, {
					forceExactCursor,
					duplicateText
				})
			: await project.content.timeline
					.getRecitationTrack()
					.splitSubtitle(clip.id, cursor, { forceExactCursor, duplicateText });
	if (signal?.aborted || globalState.currentProject !== project) return;
	if (!success) {
		if (notifySubtitleLock(project)) return;
		if (cursor - clip.startTime < 100 || clip.endTime - cursor < 100)
			toast.error(get(LL).editor.clipsTooShort());
		return;
	}

	project.detail.updateVideoDetailAttributes(project.content.timeline);
	if (clearAfterSplit) clearSelection(project);
	if (editParts) {
		const editor = project.projectEditorState.subtitlesEditor;
		editor.editSubtitle = clip;
		editor.pendingSplitEditNextId = track.getClipAfter(clip.id)?.id ?? null;
	}
	globalState.updateVideoPreviewUI();
}

/**
 * Supprime les clips ciblés dans une seule transaction et laisse leurs plages vides.
 * @param {Project} project Document propriétaire de la piste.
 * @param {Clip | 'selection' | 'all'} target Segment, sélection ou piste entière.
 * @returns {void}
 */
export function removeSubtitles(project: Project, target: Clip | 'selection' | 'all'): void {
	const track = project.content.timeline.getSubtitleTrack();
	const styles = project.projectEditorState.stylesEditor;
	const clips =
		target === 'all' ? track.clips : target === 'selection' ? styles.selectedSubtitles : [target];
	if (!clips.length || notifySubtitleLock(project)) return;
	const owned = new Set(track.clips);
	if (clips.some((clip) => !owned.has(clip))) return;
	const ids = new Set(clips.map((clip) => clip.id));
	const { history } = getProjectSession(project);
	// Le début du premier clip supprimé en fin de piste conserve aussi un éventuel silence.
	let start: number | undefined;
	for (let i = track.clips.length - 1; i >= 0 && ids.has(track.clips[i].id); i--)
		start = track.clips[i].startTime;
	history.track('remove subtitles', () => {
		if (typeof target === 'string') clearSelection(project);
		else removeSubtitleSelection(project, target.id);
		if (target === 'all') {
			// Vider la piste en une fois, sans déplacer chaque voisin pour chaque suppression.
			for (const id of ids) track.removeClipStyles(id);
			track.clips = [];
			if (project.kind === 'speech') {
				getSpeechTrack(project).rawTranscription = null;
				project.detail.transcriptionProgress = 0;
				project.detail.translations = {};
			}
		} else for (const id of ids) track.removeClip(id);
		const context = project.content.segmentationContext;
		if (project.kind === 'recitation' && context?.alignedSegments.length)
			context.alignedSegments =
				target === 'all' ? [] : context.alignedSegments.filter((s) => !ids.has(s.clipId));
		const editor = project.projectEditorState.subtitlesEditor;
		if (target !== 'all' && start !== undefined)
			history.assign(editor, 'markedSubtitleStart', start);
		if (editor.editSubtitle && ids.has(editor.editSubtitle.id)) {
			editor.editSubtitle = null;
			editor.pendingSplitEditNextId = null;
		} else if (editor.pendingSplitEditNextId != null && ids.has(editor.pendingSplitEditNextId))
			editor.pendingSplitEditNextId = null;
		project.detail.updateVideoDetailAttributes(project.content.timeline);
	});
	projectChanged(project, 'clips');
}

/**
 * @returns {number} Nombre de sous-titres menacés dès le placement du drapeau ou sur la plage proposée.
 */
export function subtitleOverwriteCount(): number {
	if (globalState.currentProject?.kind !== 'recitation') return 0;
	const end = globalState.getTimelineState.cursorPosition;
	const track = globalState.getRecitationTrack;
	const marked = globalState.getSubtitlesEditorState.markedSubtitleStart;
	const start = marked ?? track.getDefaultSubtitleStart(end);
	if (marked === null && start === end) return 0;
	return end > start
		? track.getSubtitleOverlaps(start, end).length
		: Number(!!track.getCurrentClip(start));
}

/**
 * Marque le début du prochain sous-titre.
 * @param {number} [time] Position en millisecondes, par défaut celle du curseur.
 * @returns {boolean} Repère enregistré dans l'état temporaire de l'éditeur.
 */
export function markSubtitleStart(time?: number): boolean {
	if (!globalState.currentProject || globalState.shared.wbwEdit.active) return false;
	time ??= globalState.getTimelineState.cursorPosition;
	const track = globalState.getSubtitleTrack;
	const state = globalState.getSubtitlesEditorState;
	if (
		notifySubtitleLock(globalState.currentProject) ||
		state.editSubtitle ||
		!Number.isFinite(time) ||
		time < 0 ||
		(globalState.currentProject.kind !== 'recitation' && track.getCurrentClip(time))
	)
		return false;
	const { history } = getProjectSession(globalState.currentProject);
	history.track('mark subtitle start', () => history.assign(state, 'markedSubtitleStart', time));
	return true;
}

/**
 * Ajoute un sous-titre prédéfini au curseur et avance le repère après réussite.
 * @param {PredefinedSubtitleType} preset Type à ajouter.
 * @returns {boolean} Vrai si l'ajout a réussi.
 */
export function addSubtitlePreset(preset: PredefinedSubtitleType): boolean {
	const project = globalState.currentProject;
	if (project?.kind !== 'recitation') return false;
	const state = globalState.getSubtitlesEditorState;
	const track = globalState.getRecitationTrack;
	if (notifySubtitleLock(project)) return false;
	const end = globalState.getTimelineState.cursorPosition;
	const { history } = getProjectSession(project);
	const added = history.track('add predefined subtitle', () => {
		if (!track.addPredefinedSubtitle(preset, end, state.markedSubtitleStart ?? undefined))
			return false;
		history.assign(state, 'markedSubtitleStart', end);
		return true;
	});
	if (!added) toast.error(get(LL).editor.endTimeMustBeGreater());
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
		isTimedSubtitle(next) || next instanceof PredefinedSubtitleClip ? next : null;
	return pending != null;
}

/**
 * Applique le préréglage à l'extrait en cours avant de passer au suivant.
 * @param {SubtitleClip | PredefinedSubtitleClip} clip Extrait en cours.
 * @param {Exclude<PredefinedSubtitleType, 'Other'>} preset Type de remplacement.
 * @returns {void}
 */
export function applySubtitlePreset(
	clip: SubtitleClip | PredefinedSubtitleClip,
	preset: Exclude<PredefinedSubtitleType, 'Other'>
): void {
	if (!globalState.currentProject || notifySubtitleLock(globalState.currentProject)) return;
	ProjectHistoryManager.track('edit subtitle type', () => {
		globalState.getRecitationTrack.editSubtitleToSpecial(clip, preset);
		finishSubtitleEdit(clip.id);
	});
}
