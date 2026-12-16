import { invoke, isTauri } from '@tauri-apps/api/core';
import type { SavedEffect } from '$lib/editor/styles/styleEffects';

type Values = SavedEffect['values'];
const cache = new Map<string, string>();
const pending = new Map<HTMLElement, Values>();
let busy = false;

/** @returns {Promise<void>} Render visible cards in one vertical sheet per batch and reuse identical samples. */
async function render(): Promise<void> {
	if (busy || !pending.size) return;
	busy = true;
	const samples = new Map<string, Values>();
	for (const values of pending.values()) {
		samples.set(JSON.stringify(values), values);
		if (samples.size === 16) break;
	}
	const keys = [...samples.keys()];
	const height = 200 * keys.length;
	try {
		const rows = [...samples.values()].map((values, index) => ({
			id: 'sample' + index,
			z: 1,
			styles: {
				'font-family': 'Georgia',
				'font-size': 78,
				'text-color': '#ffffff',
				'horizontal-text-alignment': 'center',
				'vertical-position': 200 * index + 100 - height / 2,
				width: 76,
				'fit-text-to-box': false,
				...values
			},
			runs: [{ text: 'Aa' }],
			background: [],
			ranges: [[0, 1000]]
		}));
		const jpeg = await invoke<ArrayBuffer>('render_preset_preview', {
			media: { duration: 1, videos: [], audios: [] },
			caption: {
				start: 0,
				end: 1000,
				size: [420, height],
				output: [252, 120 * keys.length],
				rows: [
					{
						id: 'global',
						styles: { 'overlay-enable': 1, 'overlay-color': '#354960', 'overlay-opacity': 1 }
					},
					...rows
				]
			},
			timeMs: 500
		});
		const url = URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' }));
		const image = new Image();
		image.src = url;
		await image.decode();
		URL.revokeObjectURL(url);
		const tile = document.createElement('canvas');
		tile.width = 252;
		tile.height = 120;
		const context = tile.getContext('2d')!;
		keys.forEach((key, i) => {
			context.drawImage(image, 0, i * 120, 252, 120, 0, 0, 252, 120);
			cache.set(key, 'url(' + tile.toDataURL('image/jpeg', 0.94) + ')');
			if (cache.size > 128) cache.delete(cache.keys().next().value!);
		});
	} catch (error) {
		console.error(error);
	}
	for (const [node, values] of pending) {
		const key = JSON.stringify(values);
		if (!samples.has(key)) continue;
		node.style.backgroundImage = cache.get(key) ?? '';
		pending.delete(node);
	}
	busy = false;
	if (pending.size) void render();
}

/** @param {HTMLElement} node Visible portion of the card. @param {Values} values Category sample.
 * @returns {object|undefined} Release offscreen work when the card leaves the library. */
export function effectThumbnail(node: HTMLElement, values: Values) {
	if (!isTauri()) return;
	const key = JSON.stringify(values);
	const observer = new IntersectionObserver(
		([entry]) => {
			if (!entry.isIntersecting) {
				pending.delete(node);
				return;
			}
			const cached = cache.get(key);
			if (cached) {
				node.style.backgroundImage = cached;
				observer.disconnect();
				return;
			}
			pending.set(node, values);
			requestAnimationFrame(render);
		},
		{ rootMargin: '180px' }
	);
	observer.observe(node);
	return {
		destroy() {
			observer.disconnect();
			pending.delete(node);
		}
	};
}
