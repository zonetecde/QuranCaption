import { invoke } from '@tauri-apps/api/core';
import { isAndroid } from './capabilities';

/**
 * Capture une image pour les outils de style. Sur Android seule la surface du projet est lue.
 * @param {'color' | 'preset'} purpose PNG sans perte pour la pipette, JPEG pour un preset.
 * @returns {Promise<Blob>} Image prête pour la loupe ou le formulaire de publication.
 */
export async function captureStyleImage(purpose: 'color' | 'preset'): Promise<Blob> {
	const jpeg = purpose === 'preset';
	const bytes = isAndroid
		? await invoke<ArrayBuffer>('capture_android_preview', { jpeg })
		: new Uint8Array(
				await invoke<number[]>(
					jpeg ? 'capture_window_screenshot' : 'capture_screen_for_color_picker'
				)
			);
	return new Blob([bytes], { type: jpeg ? 'image/jpeg' : 'image/png' });
}
