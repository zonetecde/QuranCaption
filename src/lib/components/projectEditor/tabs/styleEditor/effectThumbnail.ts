import { invoke } from '@tauri-apps/api/core';
import type { SavedEffect } from '$lib/editor/styles/styleEffects';

/** @param {SavedEffect['values']} values Effect properties. @returns {Promise<string>} Native JPEG stored with the personal preset. */
export async function renderThumbnail(values: SavedEffect['values']): Promise<string> {
	const jpeg = await invoke<ArrayBuffer>('render_preset_preview', {
		media: { duration: 1, videos: [], audios: [] },
		timeMs: 500,
		caption: {
			start: 0,
			end: 1000,
			size: [420, 240],
			output: [252, 144],
			rows: [
				{
					id: 'global',
					styles: { 'overlay-enable': 1, 'overlay-color': '#304459', 'overlay-opacity': 1 }
				},
				{
					id: 'sample',
					z: 1,
					styles: {
						'font-family': 'Georgia',
						'font-size': 92,
						'text-color': '#ffffff',
						'horizontal-text-alignment': 'center',
						'vertical-position': 0,
						width: 76,
						'fit-text-to-box': false,
						...values
					},
					runs: [{ text: 'Aa' }],
					background: [],
					ranges: [[0, 1000]]
				}
			]
		}
	});
	return 'data:image/jpeg;base64,' + btoa(String.fromCharCode(...new Uint8Array(jpeg)));
}
