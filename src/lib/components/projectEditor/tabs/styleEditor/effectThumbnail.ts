import type { Layer } from '$lib/render/nativeCaptions';
import { readingStyles } from '$lib/classes/styles/definitions/animations';
import { subtitleEchoLayers } from '$lib/render/subtitleEcho';
import { invoke } from '@tauri-apps/api/core';
import type { SavedEffect } from '$lib/editor/styles/styleEffects';

/** @param {string} layer Selected text layer. @param {string} path Asset folder and name.
 * @param {SavedEffect['thumbnail']} [saved] Personal previews. @returns {string} Image for the selected script. */
export function thumbnailSource(
	layer: string,
	path: string,
	saved?: SavedEffect['thumbnail']
): string {
	const arabic = layer === 'arabic';
	if (path === '/styles/animations/11-21') path = '/styles/animations/cumulative-reading';
	return saved ? saved[arabic ? 'arabic' : 'latin'] : path + (arabic ? '-ar' : '') + '.jpg';
}

/** @param {SavedEffect['values']} values Effect properties. @param {number[]} [frameTimes] Animation strip.
 * @returns {Promise<SavedEffect['thumbnail']>} Render both scripts once when saving. */
export async function renderThumbnails(
	values: SavedEffect['values'],
	frameTimes?: number[]
): Promise<SavedEffect['thumbnail']> {
	return {
		latin: await renderThumbnail(values, frameTimes),
		arabic: await renderThumbnail(values, frameTimes, true)
	};
}

/** @param {SavedEffect['values']} values Effect properties. @param {number[]} [frameTimes] Times for the animated sample strip. @param {boolean} [arabic] Use Arabic sample text. @returns {Promise<string>} Native JPEG stored with the personal preset. */
export async function renderThumbnail(
	values: SavedEffect['values'],
	frameTimes?: number[],
	arabic = false
): Promise<string> {
	const revealStyles = String(values['animation-11'] ?? '').includes('"variant":11');
	const words = frameTimes || values['wbw-enable'];
	const paper = values['effects-enable'] && Number(values.brightness) < 70;
	const backdrop = words
		? '#304459'
		: paper
			? '#fff1db'
			: values['border-enable'] ||
				  values['shadow-enable'] ||
				  values['outline-enable'] ||
				  values['background-enable']
				? '#869baf'
				: '#20394c';
	const payload = {
		media: { duration: 1, videos: [], audios: [] },
		timeMs: 500,
		frameTimes,
		caption: {
			start: 0,
			end: 1000,
			size: frameTimes ? [420, 252] : [420, 240],
			output: frameTimes ? [160, 96] : [252, 144],
			rows: [
				{
					id: 'global',
					z: 0,
					runs: [],
					styles: {
						'overlay-enable': 1,
						'overlay-color': backdrop,
						'overlay-opacity': 1,
						...(!words && {
							'background-overlay-mode': 'fade-top-left',
							'background-overlay-fade-coverage': 1,
							'background-overlay-fade-intensity': paper ? 0.12 : 0.65
						})
					}
				},
				{
					id: arabic ? 'arabic' : 'sample',
					// Keep the sample legible while the word effect controls its own fades.
					subtitle: !!values['animation-11'] || !!values['animation-13'],
					z: 1,
					styles: {
						'font-family': arabic ? 'Hafs' : 'Georgia',
						'font-size': frameTimes ? 50 : words ? 66 : 80,
						...(!words && { 'line-height': 1.6 }),
						'text-color': '#ffffff',
						'horizontal-text-alignment': 'center',
						'vertical-position': 0,
						width: words ? 96 : 84,
						'fit-text-to-box': false,
						...values,
						...readingStyles(values['animation-11'])
					},
					runs: words
						? (arabic ? ['واحد ', 'اثنان ', 'ثلاثة'] : ['One ', 'Two ', 'Go']).map((text, i) => ({
								text,
								...(revealStyles ? { color: '#75f5e4', underline: true } : {}),
								words: [i]
							}))
						: [{ text: arabic ? 'الْهُدَىٰ' : 'Guide' }],
					times: words
						? [
								[0, 300],
								[300, 700],
								[700, 1000]
							]
						: [],
					background: [],
					ranges: [[0, 1000]]
				}
			] as Layer[]
		}
	};
	const rows = payload.caption.rows;
	const sample = rows[1];
	if (values['animation-12']) rows.splice(1, 0, ...subtitleEchoLayers(sample));
	const jpeg = await invoke<ArrayBuffer>('render_preset_preview', payload);
	const bytes = new Uint8Array(jpeg);
	let binary = '';
	for (let i = 0; i < bytes.length; i += 32768)
		binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
	return 'data:image/jpeg;base64,' + btoa(binary);
}
