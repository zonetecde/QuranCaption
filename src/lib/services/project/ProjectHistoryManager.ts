import { previousEdit } from '../batch/collective.svelte';
import type { Project } from '$lib/classes/project/Project';
import type { History, Synchronous } from '$lib/core/History';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import { globalState } from '$lib/runes/globalState.svelte';
import { writable } from 'svelte/store';
import { handleWordTimingHistory } from '../segmentation/auto-realign.svelte';
import { syncManualWordByWordDraftTimings } from '../translations/WbwHelper';

export const projectHistoryAvailability = writable({ canUndo: false, canRedo: false });

/** Adaptateur de l'éditeur actif. Les piles et transactions appartiennent à chaque session. */
export class ProjectHistoryManager {
	/** @returns {History | undefined} Journal de l'éditeur actif. */
	private static get active(): History | undefined {
		const project = globalState.currentProject;
		if (!project) return;
		const { history } = getProjectSession(project);
		history.onChange = this.updateAvailability;
		return history;
	}

	/** Publie l'état de la session visible, y compris après un traitement différé. @returns {void} */
	private static updateAvailability(event?: Parameters<NonNullable<History['onChange']>>[0]): void {
		const project = globalState.currentProject;
		if (project && event)
			handleWordTimingHistory(
				project,
				event,
				globalState.settings?.autoSegmentationSettings.autoTimeSubtitles,
				globalState.settings?.autoSegmentationSettings.wordTimingModel
			);
		const history = ProjectHistoryManager.active;
		projectHistoryAvailability.set({
			canUndo: history?.canUndo || previousEdit(true),
			canRedo: history?.canRedo || previousEdit(false)
		});
	}

	/** Rattache les commandes de l'éditeur à la session ouverte. @returns {void} */
	static resetForCurrentProject(): void {
		this.clear();
		// Les composants déjà montés peuvent conserver les instances d'origine.
		const history = this.active;
		if (history && globalState.currentProject) {
			for (const track of globalState.currentProject.content.timeline.tracks) {
				for (const clip of track.clips) history.observe(clip);
			}
		}
	}

	/**
	 * Libère les gestes et l'historique à la fermeture de l'éditeur.
	 * @param {Project | null} [project] Projet de l'éditeur démonté.
	 * @returns {void}
	 */
	static clear(project: Project | null = globalState.currentProject): void {
		if (project) {
			const { history } = getProjectSession(project);
			handleWordTimingHistory(project, 'restore');
			history.onChange = undefined;
			history.clear();
		}
		this.updateAvailability();
	}

	/**
	 * @param {string} label Libellé de la commande.
	 * @param {() => T} mutate Mutation.
	 * @returns {T} Résultat.
	 */
	static track<T>(label: string, mutate: Synchronous<T>): T {
		const history = this.active;
		return history ? history.track(label, mutate) : mutate();
	}

	/** @param {string} label Geste à grouper. @returns {void} */
	static begin(label: string): void {
		this.active?.begin(label);
	}

	/** Valide le geste courant. @returns {void} */
	static commit(): void {
		this.active?.commit();
	}

	/** Restaure les valeurs au début du geste. @returns {void} */
	static cancel(): void {
		this.active?.cancel();
	}

	/** @param {() => T} callback Opération interne. @returns {T} Résultat. */
	static ignore<T>(callback: Synchronous<T>): T {
		const history = this.active;
		return history ? history.ignore(callback) : callback();
	}

	/** Ferme les menus liés aux clips et resynchronise la prévisualisation. @returns {boolean} Succès. */
	private static refresh(): boolean {
		globalState.closeAllMenus();
		if (globalState.currentProject) projectChanged(globalState.currentProject, 'clips');
		syncManualWordByWordDraftTimings();
		globalState.getTimelineState.movePreviewTo = globalState.getTimelineState.cursorPosition;
		return true;
	}

	/** @returns {boolean} Commande annulée. */
	static undo(): boolean {
		return (
			!globalState.shared.wbwEdit.requestClose &&
			(!!this.active?.undo() || previousEdit(true, true)) &&
			this.refresh()
		);
	}

	/** @returns {boolean} Commande rétablie. */
	static redo(): boolean {
		return (
			!globalState.shared.wbwEdit.requestClose &&
			(!!this.active?.redo() || previousEdit(false, true)) &&
			this.refresh()
		);
	}
}
