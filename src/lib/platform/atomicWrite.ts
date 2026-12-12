import { remove, rename, writeTextFile } from '@tauri-apps/plugin-fs';

/**
 * Publie une écriture complète par renommage dans le même répertoire.
 * @param {string} path Fichier de destination.
 * @param {string} contents Contenu prêt à écrire.
 * @returns {Promise<void>} Rejet en cas d'échec, sans supprimer la dernière sauvegarde.
 */
export async function atomicWrite(path: string, contents: string): Promise<void> {
	const temporary = `${path}.${crypto.randomUUID()}.tmp`;
	try {
		await writeTextFile(temporary, contents);
		await rename(temporary, path);
	} catch (error) {
		await remove(temporary).catch(() => {});
		throw error;
	}
}
