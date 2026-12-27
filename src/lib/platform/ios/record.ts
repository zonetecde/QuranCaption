import { create, exists, mkdir, remove, rename } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { dirname } from '@tauri-apps/api/path';
import { IOSScene, type Media, type Captions } from './scene';
import { ExportState } from '$lib/classes/export/Exportation.svelte';
import ExportService, { applyExportProgress } from '$lib/services/export/ExportService';
import { prepareRender } from '$lib/services/export/prepareRender';

type Output = {
	path: string;
	dimensions?: number[];
	fps: number;
	fpsDenominator: number;
	ranges: { start: number; end: number }[];
	overwrite?: boolean;
	alpha?: boolean;
	images?: unknown;
	promotion?: unknown;
};

/** Enregistre le même canevas que l'éditeur et publie le MP4 après fermeture du flux.
 * @param {Media} media Pistes du montage.
 * @param {Captions} captions Texte et animations.
 * @param {Output} output Réglages vidéo.
 * @param {(ms: number, publishing?: boolean) => void} progress Suivi et dernière annulation avant publication.
 * @returns {Promise<void>} Fin de l'écriture du fichier.
 */
export async function record(
	media: Media,
	captions: Captions,
	output: Output,
	progress: (ms: number, publishing?: boolean) => void
) {
	if (
		output.alpha ||
		output.images ||
		!output.dimensions ||
		!output.path.toLowerCase().endsWith('.mp4')
	)
		throw Error('iOS: MP4 video only');
	if (!window.MediaRecorder?.isTypeSupported('video/mp4')) throw Error('MP4 encoder unavailable');
	const scene = new IOSScene();
	scene.media = media;
	scene.captions = captions;
	[scene.canvas.width, scene.canvas.height] = output.dimensions;
	const temporary = output.path + '.' + crypto.randomUUID() + '.tmp.mp4';
	const mixed = temporary + '.mix.mp4';
	await mkdir(await dirname(output.path), { recursive: true });
	const file = await create(temporary);
	let closed = false;
	let recorder: MediaRecorder | undefined;
	let pending = Promise.resolve();
	let failure: unknown;
	try {
		const fps = output.fps / output.fpsDenominator;
		const stream = scene.canvas.captureStream(fps);
		await scene.draw(output.ranges[0].start / 1000, false);
		recorder = new MediaRecorder(stream, { mimeType: 'video/mp4' });
		const stopped = new Promise<void>((resolve) => {
			recorder!.onstop = () => resolve();
		});
		recorder.onerror = () => {
			failure = Error('iOS: video encoding failed');
		};
		let bytes = 0;
		recorder.ondataavailable = ({ data }) => {
			pending = pending
				.then(async () => {
					const chunk = new Uint8Array(await data.arrayBuffer());
					for (let i = 0; i < chunk.length; ) {
						const count = await file.write(chunk.subarray(i));
						if (!count) throw Error('Incomplete MP4 write');
						i += count;
						bytes += count;
					}
				})
				.catch((error) => {
					failure = error;
				});
		};
		recorder.start(1000);
		const clips = [];
		let elapsed = 0;
		for (const { start, end } of output.ranges) {
			for (const clip of media.audios) {
				const begin = Math.max(start / 1000, clip.start);
				const until = Math.min(end / 1000, clip.end);
				if (until > begin)
					clips.push({
						path: clip.path,
						offset: clip.offset + begin - clip.start,
						start: elapsed / 1000 + begin - start / 1000,
						duration: until - begin,
						volume: typeof clip.appearance.volume === 'number' ? clip.appearance.volume / 100 : 1
					});
			}
			const origin = performance.now();
			for (let ms = start; ms < end; ms = start + performance.now() - origin) {
				if (failure) throw failure;
				if (document.hidden) throw Error('Keep Quran Caption in the foreground during export');
				progress(elapsed + ms - start);
				await scene.draw(ms / 1000, true);
				await new Promise(requestAnimationFrame);
			}
			elapsed += end - start;
		}
		recorder.stop();
		await stopped;
		await pending;
		if (failure) throw failure;
		if (!bytes) throw Error('Empty MP4');
		await file.close();
		closed = true;
		await invoke('mix_ios_audio', {
			source: temporary,
			destination: mixed,
			clips,
			durationMs: Math.round(elapsed),
			fps: output.fps,
			fpsDenominator: output.fpsDenominator
		});
		if (!output.overwrite && (await exists(output.path))) throw Error('EXPORT_FILE_EXISTS');
		progress(elapsed, true);
		await rename(mixed, output.path);
	} finally {
		if (recorder && recorder.state !== 'inactive') recorder.stop();
		recorder?.stream.getTracks().forEach((track) => track.stop());
		scene.dispose();
		await pending;
		if (!closed) await file.close();
		await remove(temporary).catch(() => {});
		await remove(mixed).catch(() => {});
	}
}

/** Consomme la copie réservée par la file sans ouvrir de deuxième fenêtre sur iPhone.
 * @param {number} exportId Identifiant de la révision.
 * @returns {Promise<void>} État final publié dans le moniteur.
 */
export async function exportVideo(exportId: number) {
	const job = ExportService.findExportById(exportId);
	if (!job) throw Error('EXPORT_MISSING');
	try {
		const project = await ExportService.loadProject(exportId);
		if (!job.isOnGoing()) return;
		const { media, captions, output } = await prepareRender(project, job, job.finalFilePath);
		if (!job.isOnGoing()) return;
		const duration = output.ranges.reduce((n, r) => n + r.end - r.start, 0);
		let last = -300;
		await record(media, captions, output, (ms, publishing) => {
			if (!job.isOnGoing()) throw Error('EXPORT_CANCELLED');
			if (publishing) job.publishing = true;
			if (ms - last < 250) return;
			last = ms;
			applyExportProgress({
				exportId,
				currentState: ExportState.CreatingVideo,
				progress: (100 * ms) / duration,
				currentTime: ms
			});
		});
		applyExportProgress({
			exportId,
			currentState: ExportState.Exported,
			progress: 100,
			currentTime: duration
		});
	} finally {
		await ExportService.cleanup(exportId);
		await ExportService.saveExports();
	}
}
