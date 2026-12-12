import { invoke } from '@tauri-apps/api/core';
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
