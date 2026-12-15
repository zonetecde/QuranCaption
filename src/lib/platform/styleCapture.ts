import { invoke } from '@tauri-apps/api/core';
import { isAndroid } from './capabilities';

/**
 * Capture le moniteur ou la surface vidéo Android pour la pipette.
 * @returns {Promise<Blob>} PNG sans perte à échantillonner.
 */
export async function captureColorPickerImage(): Promise<Blob> {
	const bytes = isAndroid
		? await invoke<ArrayBuffer>('capture_android_preview')
		: new Uint8Array(await invoke<number[]>('capture_screen_for_color_picker'));
	return new Blob([bytes], { type: 'image/png' });
}
