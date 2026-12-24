import { retained } from '$lib/editor/session/taskLocks';
import type { Project } from '$lib/classes/project/Project';
import { getProjectSession, editorSignal } from '$lib/editor/session/projectSession';

/**
 * Capture la session destinataire et sa révision avant le premier appel asynchrone.
 * @param {Project} project Projet d'origine.
 * @param {boolean} headless Traitement par lot sans éditeur actif.
 * @param {boolean} withinGesture Autoriser la poursuite du même geste.
 * @returns {() => boolean} Garde à vérifier avant toute écriture.
 */
export function projectTask(
	project: Project,
	headless = false,
	withinGesture = false
): () => boolean {
	const { history } = getProjectSession(project);
	const valid = history.checkpoint(withinGesture);
	const signal = headless ? undefined : editorSignal(project);
	return () => !signal?.aborted && valid();
}

/** @param {Project} project Document de la tâche. @param {boolean} [headless] Appel de lot.
 * @returns {() => boolean} Une réservation indépendante de la vue protège les sources pendant le calcul. */
export function toolTask(project: Project, headless = false): () => boolean {
	if (headless || retained(project.detail.id) !== project) return projectTask(project, headless);
	return () => retained(project.detail.id) === project;
}
