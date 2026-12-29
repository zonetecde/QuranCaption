import { invoke, isTauri } from '@tauri-apps/api/core';
import { isIOS } from '$lib/platform/capabilities';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { retained } from './taskLocks';
import type { Project } from '$lib/classes/project/Project';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';
import { projectTask } from '$lib/services/providers/projectTask';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';

let latestOpening = 0;

/**
 * Réserve l'ouverture dès le clic, avant la lecture éventuelle d'un lot.
 * @param {boolean} [protectEdits] Vérifier aussi la révision du projet à quitter.
 * @returns {() => boolean} Validité de la demande dans sa vue d'origine.
 */
export function beginProjectOpening(protectEdits = false): () => boolean {
	const request = ++latestOpening;
	const { currentProject, currentPage, currentBatchId } = globalState;
	const unchanged = protectEdits && currentProject && projectTask(currentProject);
	return () =>
		request === latestOpening &&
		globalState.currentProject === currentProject &&
		globalState.currentPage === currentPage &&
		globalState.currentBatchId === currentBatchId &&
		(!unchanged || unchanged());
}

/**
 * Prépare les styles du document avant publication dans la vue.
 * @param {number | Promise<Project>} source Identifiant ou création en cours.
 * @returns {Promise<Project>} Projet prêt à afficher.
 */
export async function loadEditorProject(source: number | Promise<Project>): Promise<Project> {
	const project = await (typeof source === 'number'
		? (retained(source) ?? ProjectService.load(source))
		: source);
	const { videoStyle, projectTranslation } = project.content;
	for (const edition of projectTranslation.addedTranslationEditions) {
		if (!videoStyle.doesTargetStyleExist(edition.name))
			await videoStyle.addStylesForEdition(edition);
	}
	return project;
}

/**
 * Ouvre un projet de la bibliothèque ou du lot sans changer les filtres de relecture.
 * @param {number | Promise<Project>} source Identifiant ou création en cours.
 * @returns {Promise<boolean>} Vrai si la demande a effectivement ouvert le projet.
 */
export async function openProject(source: number | Promise<Project>): Promise<boolean> {
	const current = beginProjectOpening(true);
	// Préparer les programmes sans créer de surface ni attendre la lecture du fichier.
	if (!globalState.currentProject && !isIOS && typeof window !== 'undefined' && isTauri()) {
		const renderer = globalState.settings?.exportSettings?.renderer ?? 'auto';
		void invoke('native_preview', { request: { action: 'warm', renderer } }).catch(console.warn);
	}
	try {
		let project = await loadEditorProject(source);
		if (!current()) return false;
		if (
			globalState.shared.wbwEdit.requestClose &&
			!(await globalState.shared.wbwEdit.requestClose())
		)
			return false;
		// Une action de la bibliothèque peut arriver pendant la préparation des styles.
		while (current() && typeof source === 'number' && ProjectService.needsReload(project))
			project = await loadEditorProject(source);
		if (!current()) return false;
		if (globalState.shared.batchReview.active) {
			const { stopBatchReview } = await import('$lib/services/batch/BatchReviewNavigationService');
			if (!current()) return false;
			stopBatchReview();
		}
		globalState.currentProject = project;
		return true;
	} catch (error) {
		if (current()) {
			AnalyticsService.diagnose('project', 'open', error);
			console.error(error);
			toast.error(get(LL).common.unexpectedError());
		}
		return false;
	}
}
