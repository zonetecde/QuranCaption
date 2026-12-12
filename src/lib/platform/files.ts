import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { remove } from '@tauri-apps/plugin-fs';
import { isAndroid } from './capabilities';

/**
 * Rend un fichier choisi lisible après la fermeture du sélecteur Android.
 * @param {string} path Chemin local ou URI du fournisseur.
 * @param {number} projectId Projet propriétaire, zéro avant création ou import.
 * @returns {Promise<string>} Chemin local durable.
 */
export async function materializeSelectedFile(path: string, projectId: number): Promise<string> {
	if (!isAndroid || !path.startsWith('content://')) return path;
	return invoke<string>('import_android_media', { uri: path, projectId });
}

/**
 * Libère la copie privée d'un document après lecture, même si son import échoue.
 * @template T
 * @param {string} path Chemin local ou URI du sélecteur.
 * @param {(path: string) => Promise<T>} readDocument Lecture terminée avant nettoyage.
 * @returns {Promise<T>} Résultat de l'import.
 */
export async function withSelectedFile<T>(
	path: string,
	readDocument: (path: string) => Promise<T>
): Promise<T> {
	const local = await materializeSelectedFile(path, 0);
	try {
		return await readDocument(local);
	} finally {
		if (local !== path) {
			await remove(local).catch((error) => console.warn('Temporary import cleanup failed', error));
		}
	}
}

/**
 * Sélectionne une image à conserver avec le projet.
 * @param {number} projectId Identifiant du projet propriétaire.
 * @returns {Promise<string | null>} Fichier local ou annulation.
 */
export async function pickImageFile(projectId: number): Promise<string | null> {
	const result = await open({
		multiple: false,
		directory: false,
		filters: [{ name: 'Image Files', extensions: ['png', 'jpg', 'jpeg', 'gif'] }]
	});
	return result ? materializeSelectedFile(result, projectId) : null;
}
