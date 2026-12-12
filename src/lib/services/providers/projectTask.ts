import type { Project } from '$lib/classes/Project';
import { getProjectSession } from '$lib/editor/projectSession';
import { globalState } from '$lib/runes/main.svelte';

/**
 * Capture la session destinataire et sa révision avant le premier appel asynchrone.
 * @param {Project} project Projet d'origine.
 * @param {boolean} headless Traitement par lot sans éditeur actif.
 * @returns {() => boolean} Garde à vérifier avant toute écriture.
 */
export function projectTask(project: Project, headless = false): () => boolean {
	const { history } = getProjectSession(project);
	const valid = history.checkpoint();
	return () => (headless || globalState.currentProject === project) && valid();
}
