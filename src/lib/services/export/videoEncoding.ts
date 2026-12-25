import type { ExportState } from '$lib/classes/project/ProjectEditorState.svelte';
import { isAndroid, isWindows } from '$lib/platform/capabilities';
import { invoke } from '@tauri-apps/api/core';
import { frameRate } from '$lib/core/time';

/** @param {number} width Largeur de sortie. @param {number} height Hauteur de sortie.
 * @param {number} fps Cadence du montage. @param {number} bitrate Débit en Mbit/s, zéro pour automatique.
 * @returns {Promise<string[]>} Formats effectivement encodables par le téléphone. */
export function androidVideoFormats(
	width: number,
	height: number,
	fps: number,
	bitrate: number
): Promise<string[]> {
	return invoke('android_video_formats', { width, height, rate: frameRate(fps), bitrate });
}

/** Valide uniquement les réglages actifs et neutralise les valeurs masquées.
 * @param {ExportState} state Paramètres du projet.
 * @param {string} codec Codec demandé.
 * @param {number} fps Cadence de la révision.
 * @returns {object} Options natives et premier champ invalide.
 */
export function videoEncoding(state: ExportState, codec = 'h264', fps = state.fps) {
	const alpha = state.exportWithoutBackground;
	const software = !alpha && !isAndroid && state.encoder === 'software';
	const hardware = !alpha && isWindows && state.encoder === 'hardware';
	const options = {
		encoder: software ? 'software' : hardware ? 'hardware' : 'auto',
		bitrate: alpha ? 0 : state.bitrate,
		preset: software ? state.preset : 'veryfast',
		crf: software && !state.bitrate ? state.crf : 16,
		keyframes: alpha ? 0 : state.keyframes,
		audioKbps: state.audioKbps
	};
	const { bitrate, preset, crf, keyframes, audioKbps } = options;
	const checks = {
		fps: Number.isFinite(fps) && fps >= 1 && fps <= 120,
		format: alpha
			? ['mov_prores_4444', 'webm_vp9_alpha'].includes(state.transparentExportFormat)
			: ['h264', 'h265'].includes(codec),
		encoder: alpha || isAndroid || ['auto', 'software', 'hardware'].includes(state.encoder),
		bitrate: bitrate === 0 || (Number.isFinite(bitrate) && bitrate >= 0.1 && bitrate <= 200),
		crf: Number.isInteger(crf) && crf >= 0 && crf <= 51,
		preset: ['veryfast', 'fast', 'medium', 'slow'].includes(preset),
		keyframes: Number.isInteger(keyframes) && keyframes >= 0 && keyframes <= 60,
		audio: [96, 128, 192, 256, 320].includes(audioKbps)
	};
	return { options, invalid: Object.entries(checks).find(([, valid]) => !valid)?.[0] };
}
