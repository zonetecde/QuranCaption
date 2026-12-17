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

/**
 * Sample the displayed pixel using the same scale as the native preview.
 * @param {MouseEvent} event Click in the video viewport.
 * @returns {Promise<string>} Hexadecimal RGB color.
 */
export function samplePreviewPixel(event: MouseEvent): Promise<string> {
	return invoke<string>('sample_preview_pixel', {
		x: Math.floor(event.clientX * window.devicePixelRatio),
		y: Math.floor(event.clientY * window.devicePixelRatio)
	});
}
