import type { ProjectFiles } from '$lib/core/ProjectStore';
import { join } from '@tauri-apps/api/path';
import { exists, readTextFile, remove, rename, writeTextFile } from '@tauri-apps/plugin-fs';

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

/**
 * @param {() => Promise<string>} folder Répertoire privé du projet ou de l'export.
 * @returns {ProjectFiles} Adaptateur du système de fichiers de Tauri.
 */
export function projectFiles(folder: () => Promise<string>): ProjectFiles {
	/** @param {number} id Identifiant numérique. @returns {Promise<string>} Chemin du fichier. */
	async function path(id: number): Promise<string> {
		return join(await folder(), id + '.json');
	}
	return {
		/** @param {number} id Identifiant. @returns {Promise<boolean>} Fichier déjà publié. */
		async exists(id) {
			return exists(await path(id));
		},
		/** @param {number} id Identifiant. @returns {Promise<string>} JSON complet. */
		async read(id) {
			const file = await path(id);
			if (!(await exists(file))) throw new Error(`Project with ID ${id} not found.`);
			return readTextFile(file);
		},
		/** @param {number} id Identifiant. @param {string} snapshot Révision. @returns {Promise<void>} Publication. */
		async write(id, snapshot) {
			await atomicWrite(await path(id), snapshot);
		},
		/** @param {number} id Identifiant. @returns {Promise<string | undefined>} Ancien contenu si lisible. */
		async remove(id) {
			const file = await path(id);
			if (!(await exists(file))) return;
			const snapshot = await readTextFile(file).catch(() => undefined);
			await remove(file);
			return snapshot;
		}
	};
}
