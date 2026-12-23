// La résolution native synchrone bloque le chargement de la WebView Android.
import { BaseDirectory } from '../../../../node_modules/@tauri-apps/api/path.js';
import { invoke } from '@tauri-apps/api/core';

export * from '../../../../node_modules/@tauri-apps/api/path.js';

/**
 * Résout un chemin depuis un répertoire système Tauri.
 *
 * @param {BaseDirectory} directory Répertoire système à résoudre.
 * @param {string} [path] Chemin relatif optionnel dans ce répertoire.
 * @returns {Promise<string>} Le chemin absolu résolu.
 */
function resolveDirectory(directory: BaseDirectory, path?: string): Promise<string> {
	return invoke<string>('resolve_android_directory', { directory, path });
}

/**
 * Retourne le répertoire de données de l'application.
 *
 * @returns {Promise<string>} Le chemin absolu du répertoire.
 */
export function appDataDir(): Promise<string> {
	return resolveDirectory(BaseDirectory.AppData);
}

/**
 * Retourne le répertoire local de données de l'application.
 *
 * @returns {Promise<string>} Le chemin absolu du répertoire.
 */
export function localDataDir(): Promise<string> {
	return resolveDirectory(BaseDirectory.LocalData);
}

/**
 * Résout un chemin relatif aux ressources intégrées.
 *
 * @param {string} resourcePath Chemin relatif de la ressource.
 * @returns {Promise<string>} Le chemin absolu de la ressource.
 */
export function resolveResource(resourcePath: string): Promise<string> {
	return resolveDirectory(BaseDirectory.Resource, resourcePath);
}

// Les fonctions originales importent ./core.js et contournent le relais de l’iframe.
/**
 * Assemble plusieurs segments de chemin.
 *
 * @param {string[]} paths Segments de chemin à assembler.
 * @returns {Promise<string>} Le chemin assemblé.
 */
export function join(...paths: string[]): Promise<string> {
	return invoke<string>('plugin:path|join', { paths });
}

/**
 * Retourne l'extension d'un chemin.
 *
 * @param {string} path Chemin à analyser.
 * @returns {Promise<string>} L'extension du chemin.
 */
export function extname(path: string): Promise<string> {
	return invoke<string>('plugin:path|extname', { path });
}

/**
 * Retourne le dernier composant d'un chemin.
 *
 * @param {string} path Chemin à analyser.
 * @param {string} [ext] Extension optionnelle à retirer.
 * @returns {Promise<string>} Le nom de base du chemin.
 */
export function basename(path: string, ext?: string): Promise<string> {
	return invoke<string>('plugin:path|basename', { path, ext });
}
