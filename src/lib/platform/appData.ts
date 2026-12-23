import { appDataDir, join } from '@tauri-apps/api/path';

/**
 * Résout un chemin interne dans le répertoire de données propre à la V4.
 * @param {string[]} parts Segments relatifs à la racine V4.
 * @returns {Promise<string>} Chemin absolu du fichier ou dossier.
 */
export async function v4Path(...parts: string[]): Promise<string> {
	return join(await appDataDir(), 'v4', ...parts);
}
