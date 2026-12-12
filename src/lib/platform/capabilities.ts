// Cible transmise par la CLI Tauri au démarrage de Vite.
export const isAndroid = import.meta.env.TAURI_ENV_PLATFORM === 'android';

export const capabilities = {
	windowControls: !isAndroid,
	discord: !isAndroid,
	nativeUpdater: !isAndroid
} as const;
