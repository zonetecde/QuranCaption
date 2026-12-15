import { ProjectService } from '$lib/services/project/ProjectService';
import type { Project } from '$lib/classes/project/Project';
import { getProjectSession } from './projectSession';
import { globalState } from '$lib/runes/globalState.svelte';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';

/**
 * Garde l'éditeur ouvert si la révision sauvegardée n'est plus celle qui doit être fermée.
 * @param {Project} project Projet affiché lors de la demande de sortie.
 * @returns {Promise<boolean>} Sortie possible sans perdre de modification.
 */
export async function saveBeforeLeave(project: Project): Promise<boolean> {
	const { history } = getProjectSession(project);
	if (globalState.currentProject !== project || history.inTransaction) return false;
	try {
		const saving = ProjectService.saveAndIndex(project);
		const mutation = history.mutation;
		await saving;
		return (
			project === globalState.currentProject &&
			history.mutation === mutation &&
			!history.inTransaction
		);
	} catch (error) {
		console.error('Project save failed', error);
		toast.error(get(LL).home.anErrorOccurred());
		return false;
	}
}
