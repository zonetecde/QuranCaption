import { getVersion } from '@tauri-apps/api/app';
import { invoke, isTauri } from '@tauri-apps/api/core';

// Cible transmise par la CLI Tauri au démarrage de Vite.
export const isAndroid = import.meta.env.TAURI_ENV_PLATFORM === 'android';
export const desktopShortcuts = !isAndroid && import.meta.env.TAURI_ENV_PLATFORM !== 'ios';
export const isWindows = import.meta.env.TAURI_ENV_PLATFORM === 'windows';

export const capabilities = {
	mediaTools: isAndroid ? 'native' : isWindows ? 'managed' : 'bundled',
	windowControls: !isAndroid,
	fileDrop: !isAndroid,
	desktopFileManager: !isAndroid,
	youtubeDownload: !isAndroid,
	discord: !isAndroid
} as const;

export interface UpdateTarget {
	platform: string;
	arch: string;
	androidVersionCode?: number;
}

/** @returns {Promise<string>} Version installée, y compris dans l'iframe Android. */
export async function getAppVersion(): Promise<string> {
	const version = isAndroid ? await invoke<string>('plugin:app|version') : await getVersion();
	return version || '0.0.0';
}

/** @returns {Promise<UpdateTarget | null>} Système et architecture natifs, ou null dans le navigateur. */
export function getUpdateTarget(): Promise<UpdateTarget | null> {
	return isTauri() ? invoke<UpdateTarget>('update_target') : Promise.resolve(null);
}
