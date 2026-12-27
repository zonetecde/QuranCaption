import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { scheduleThumbnail } from '$lib/services/project/projectThumbnail';
import ExportQueue from '$lib/services/export/ExportQueue';
import ExportService from '$lib/services/export/ExportService';
import ModalManager from '$lib/components/modals/ModalManager';
import { ProjectService } from '$lib/services/project/ProjectService';
import { projectTask } from '$lib/services/providers/projectTask';
import type { Project } from '$lib/classes/project/Project';
import { getProjectSession } from './projectSession';
import { preferences } from './projectFile';
import { globalState } from '$lib/runes/globalState.svelte';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';

/**
 * Regroupe les modifications de l'éditeur et conserve une vérification des préférences hors historique.
 * @param {Project} project Document de la session ouverte.
 * @returns {{ flush: () => Promise<void>, stop: () => void }} Sauvegarde immédiate et nettoyage.
 */
export function startAutosave(project: Project) {
	const { history } = getProjectSession(project);
	const controller = new AbortController();
	let savedMutation = history.mutation;
	let savedPreferences = JSON.stringify(preferences(project.projectEditorState));
	let timer: ReturnType<typeof setTimeout> | undefined;
	let idle: number | undefined;
	let deadline = 0;
	let saving = false;
	let failed = false;
	let pending = false;

	/** Annule la prochaine tentative sans interrompre une écriture en cours. @returns {void} */
	function clearScheduled(): void {
		clearTimeout(timer);
		timer = undefined;
		if (idle !== undefined) globalThis.cancelIdleCallback(idle);
		idle = undefined;
		deadline = 0;
	}

	/** Attend un créneau libre, sans différer indéfiniment une série d'actions. @returns {void} */
	function whenFree(): void {
		if (typeof globalThis.requestIdleCallback === 'function')
			idle = globalThis.requestIdleCallback(() => void flush(), { timeout: 500 });
		else void flush();
	}

	/** Regroupe une seconde de saisie, avec une borne de cinq secondes en continu. @returns {void} */
	function schedule(): void {
		if (idle !== undefined || failed || controller.signal.aborted) return;
		const now = Date.now();
		if (!deadline) deadline = now + 4500;
		if (now >= deadline && timer !== undefined) return;
		clearTimeout(timer);
		timer = setTimeout(whenFree, Math.min(1000, deadline - now));
	}

	/** Écrit une révision complète, jamais un geste en cours. @returns {Promise<void>} Fin de la tentative. */
	async function flush(): Promise<void> {
		clearScheduled();
		if (saving) {
			pending = true;
			return;
		}
		if (controller.signal.aborted || globalState.currentProject !== project) return;
		saving = true;
		try {
			while (history.inTransaction && !controller.signal.aborted)
				await history.whenIdle(controller.signal);
			if (controller.signal.aborted || globalState.currentProject !== project) return;
			const snapshot = JSON.stringify(preferences(project.projectEditorState));
			if (!failed && savedMutation === history.mutation && snapshot === savedPreferences) return;
			const mutation = history.mutation;
			await ProjectService.saveAndIndex(project);
			savedMutation = mutation;
			savedPreferences = snapshot;
			failed = false;
		} catch (error) {
			if (controller.signal.aborted || globalState.currentProject !== project) return;
			if (!failed) AnalyticsService.diagnose('autosave', 'save', error);
			console.error('Autosave failed', error);
			clearScheduled();
			timer = setTimeout(whenFree, 3000);
			if (!failed)
				toast.error(
					(get(LL).common as unknown as { autosaveFailed: () => string }).autosaveFailed()
				);
			failed = true;
		} finally {
			saving = false;
			if (pending) {
				pending = false;
				if (!failed) void flush();
			}
		}
	}

	scheduleThumbnail(project);
	history.onMutation = () => {
		schedule();
		scheduleThumbnail(project);
	};
	const interval = setInterval(() => {
		// La lecture seule déplace le curseur sans justifier une écriture du projet.
		if (
			!saving &&
			timer === undefined &&
			(savedMutation !== history.mutation || !project.projectEditorState.videoPreview.isPlaying)
		)
			whenFree();
	}, 15000);

	return {
		flush,
		/** Libère les tâches de cette session avant de détacher son historique. @returns {void} */
		stop(): void {
			controller.abort();
			history.onMutation = undefined;
			scheduleThumbnail(project, true);
			clearInterval(interval);
			clearScheduled();
		}
	};
}

/**
 * Fige la garde avant l’écriture et la conserve pour les étapes qui suivent.
 * @param {Project} project Projet affiché lors de la demande de sortie.
 * @returns {Promise<(() => boolean) | undefined>} Garde de la révision écrite si la sauvegarde réussit.
 */
export async function saveForLeave(project: Project): Promise<(() => boolean) | undefined> {
	if (globalState.currentProject !== project) return;
	if (globalState.shared.wbwEdit.requestClose && !(await globalState.shared.wbwEdit.requestClose()))
		return;
	const { history } = getProjectSession(project);
	if (globalState.currentProject !== project || history.inTransaction) return;
	try {
		const valid = projectTask(project);
		await ProjectService.saveAndIndex(project);
		/** @returns {boolean} Le document affiché correspond toujours à la sauvegarde. */
		const stillSaved = () =>
			project === globalState.currentProject && valid() && !globalState.shared.wbwEdit.requestClose;
		return stillSaved;
	} catch (error) {
		AnalyticsService.diagnose('project', 'save', error);
		console.error('Project save failed', error);
		toast.error(get(LL).home.anErrorOccurred());
	}
}

/**
 * Garde l'éditeur ouvert si la révision sauvegardée n'est plus celle qui doit être fermée.
 * @param {Project} project Projet affiché lors de la demande de sortie.
 * @returns {Promise<boolean>} Sortie possible sans perdre de modification.
 */
export async function saveBeforeLeave(project: Project): Promise<boolean> {
	return (await saveForLeave(project))?.() ?? false;
}

/** @returns {Promise<boolean>} Autorise la fermeture seulement après les confirmations et la sauvegarde. */
export async function prepareWindowClose(): Promise<boolean> {
	const project = globalState.currentProject;
	const exports = ExportService.currentlyExportingProjects();
	if (
		exports.length &&
		!(await ModalManager.confirmModal(get(LL).home.exportInProgressWarning(), true))
	)
		return false;
	if (project !== globalState.currentProject) return false;
	const stillSaved = project && (await saveForLeave(project));
	if (project && !stillSaved?.()) return false;
	// Un nouvel export démarré pendant le dialogue n’a pas été confirmé.
	if (ExportService.currentlyExportingProjects().some((item) => !exports.includes(item)))
		return false;
	if (exports.length)
		await Promise.all(exports.map((item) => ExportQueue.cancel(item, 'app_close')));
	await ExportService.flushExportLogs().catch((error) =>
		console.error('Unable to write export logs:', error)
	);
	// Attendre aussi l’écriture d’un résultat arrivé juste avant la fermeture.
	const publishing = ExportService.currentlyExportingProjects().length;
	await ExportService.saveExports();
	return (
		!publishing &&
		project === globalState.currentProject &&
		(!stillSaved || stillSaved()) &&
		!ExportService.currentlyExportingProjects().length
	);
}
