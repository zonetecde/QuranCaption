// La résolution native synchrone bloque le chargement de la WebView Android.
import { BaseDirectory } from '../../../../node_modules/@tauri-apps/api/path.js';
import { invoke } from '@tauri-apps/api/core';

export * from '../../../../node_modules/@tauri-apps/api/path.js';

/**
 * Résout un chemin depuis un répertoire système Tauri.
 *
 * @param directory - Répertoire système à résoudre.
 * @param path - Chemin relatif optionnel dans ce répertoire.
 * @returns Le chemin absolu résolu.
 */
function resolveDirectory(directory: BaseDirectory, path?: string): Promise<string> {
	return invoke<string>('resolve_android_directory', { directory, path });
}

/**
 * Retourne le répertoire de données de l'application.
 *
 * @returns Le chemin absolu du répertoire.
 */
export function appDataDir(): Promise<string> {
	return resolveDirectory(BaseDirectory.AppData);
}

/**
 * Retourne le répertoire local de données de l'application.
 *
 * @returns Le chemin absolu du répertoire.
 */
export function localDataDir(): Promise<string> {
	return resolveDirectory(BaseDirectory.LocalData);
}

/**
 * Résout un chemin relatif aux ressources intégrées.
 *
 * @param resourcePath - Chemin relatif de la ressource.
 * @returns Le chemin absolu de la ressource.
 */
export function resolveResource(resourcePath: string): Promise<string> {
	return resolveDirectory(BaseDirectory.Resource, resourcePath);
}
