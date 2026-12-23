import { WaveformService } from '$lib/services/media/WaveformService.svelte';
import type { recitationPlan } from '$lib/services/segmentation/audio';
/**
 * @param {number} startMs Début de la plage.
 * @param {number} endMs Fin de la plage.
 * @param {ReturnType<typeof recitationPlan>['audios']} audios Médias de la piste.
 * @param {number} [samples] Nombre de pics.
 * @returns {string} Tracé SVG des pics disponibles.
 */
export function speechWaveform(
	startMs: number,
	endMs: number,
	audios: ReturnType<typeof recitationPlan>['audios'],
	samples = 84
): string {
	void WaveformService.refreshVersion;
	const start = startMs / 1000,
		end = endMs / 1000;
	// La timeline met en cache 100 pics par seconde de média source.
	const peaks = new Float32Array(samples);
	for (const audio of audios) {
		if (audio.start >= end || audio.end <= start) continue;
		const data = WaveformService.cachedPeaks(audio.path);
		if (!data?.length) continue;
		const from = Math.max(start, audio.start),
			to = Math.min(end, audio.end);
		for (let i = 0; i < peaks.length; i++) {
			const a = Math.max(from, start + (i * (end - start)) / peaks.length);
			const b = Math.min(to, start + ((i + 1) * (end - start)) / peaks.length);
			if (b <= a) continue;
			const first = Math.floor((a - audio.start + audio.offset) * 100);
			const last = Math.ceil((b - audio.start + audio.offset) * 100);
			for (let j = first; j < Math.min(last, first + data.length); j++)
				peaks[i] = Math.max(peaks[i], data[audio.repeat ? j % data.length : j] ?? 0);
		}
	}
	return Array.from(peaks, (v, i) =>
		v ? 'M' + (i * 3 + 1) + ' ' + (14 - 13 * v) + 'v' + 26 * v : ''
	).join('');
}
