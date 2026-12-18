// Cible transmise par la CLI Tauri au démarrage de Vite.
export const isAndroid = import.meta.env.TAURI_ENV_PLATFORM === 'android';
export const desktopShortcuts = !isAndroid && import.meta.env.TAURI_ENV_PLATFORM !== 'ios';
export const isWindows = import.meta.env.TAURI_ENV_PLATFORM === 'windows';

export const capabilities = {
	mediaTools: isAndroid ? 'native' : isWindows ? 'managed' : 'bundled',
	windowControls: !isAndroid,
	fileDrop: !isAndroid,
	localSegmentation: isWindows || isAndroid,
	desktopFileManager: !isAndroid,
	youtubeDownload: !isAndroid,
	discord: !isAndroid,
	nativeUpdater: !isAndroid
} as const;
