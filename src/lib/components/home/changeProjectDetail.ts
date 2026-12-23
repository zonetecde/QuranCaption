import { ProjectService, type LibraryChange } from '$lib/services/project/ProjectService';
import toast from 'svelte-5-french-toast';

/**
 * @param {number} id Projet de la carte ou de l'explorateur.
 * @param {LibraryChange} change Modification à afficher après confirmation du disque.
 * @returns {Promise<void>} Enregistrement ou notification de l'erreur.
 */
export async function changeProjectDetail(id: number, change: LibraryChange): Promise<void> {
	try {
		await ProjectService.updateLibrary(id, change);
	} catch (error) {
		toast.error(error instanceof Error ? error.message : String(error));
	}
}
