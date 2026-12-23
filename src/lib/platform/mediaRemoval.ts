import { invoke } from '@tauri-apps/api/core';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';

/**
 * Garde tous les chemins du lot réservés avant de retirer le premier document.
 * @param {string[]} paths Dossiers ou fichiers à retirer.
 * @param {() => Promise<void>} action Suppression protégée des ressources.
 * @returns {Promise<void>} Fin du nettoyage ou erreur de réservation.
 */
export async function withMediaRemoval(
	paths: string[],
	action: () => Promise<void>
): Promise<void> {
	const tokens: string[] = [];
	try {
		for (const path of paths) tokens.push(await invoke<string>('begin_media_removal', { path }));
		await action();
	} catch (error) {
		if (error === 'MEDIA_IN_USE') throw new Error(get(LL).exporterMonitor.mediaInUse());
		throw error;
	} finally {
		await Promise.all(tokens.map((token) => invoke('end_media_removal', { token })));
	}
}

/**
 * @param {string} path Fichier retiré du projet.
 * @returns {Promise<void>} Fin de la suppression physique protégée par le moteur.
 */
export async function deleteMediaFile(path: string): Promise<void> {
	try {
		await invoke('delete_file', { path });
	} catch (error) {
		if (error === 'MEDIA_IN_USE') throw new Error(get(LL).exporterMonitor.mediaInUse());
		throw error;
	}
}
