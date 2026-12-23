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
