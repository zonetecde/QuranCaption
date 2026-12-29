import { invoke } from '@tauri-apps/api/core';
import { prepareCalligraphy } from '$lib/render/calligraphy';
import { installResource } from '$lib/services/translations/translationCatalog.svelte';
import type { Project } from '$lib/classes/project/Project';
import { playbackFps } from '$lib/core/time';
import { nativeMedia, resolveVisualizer } from '$lib/render/nativeProject';
import { nativeCaptions, resolveWordGuides } from '$lib/render/nativeCaptions';
import { checkRequest } from '$lib/services/providers/request';
import { prepareRenderResources } from '$lib/services/export/prepareRender';

/**
 * Compose uniquement le segment présenté à cet instant, sans toucher à la vue active.
 * @param {Project} source Projet à copier pour isoler le chargement des références.
 * @param {number} timeMs Instant absolu en millisecondes.
 * @param {ReadonlySet<number>} included Éléments personnalisés retenus pour la publication.
 * @param {AbortSignal} signal Annulation du formulaire ou remplacement de la demande.
 * @param {boolean} [landscape] Fond commun et format réduit pour la bibliothèque locale.
 * @returns {Promise<Blob>} JPEG de la composition.
 */
export async function renderPresetPreview(
	source: Project,
	timeMs: number,
	included: ReadonlySet<number>,
	signal: AbortSignal,
	landscape = false
): Promise<Blob> {
	const project = source.clone();
	await prepareRenderResources(project, signal);
	checkRequest({ signal });
	const settings = project.projectEditorState.export;
	const fps = playbackFps(settings.fps);
	// Une microseconde suffit pour sélectionner le segment même si l'instant tombe sur une coupe.
	const [caption] = nativeCaptions(project, fps, [timeMs, timeMs + 0.001], {
		startTime: settings.videoStartTime,
		endTime: settings.videoEndTime,
		skipRanges: settings.exportRangeMode !== 'verse' ? settings.skipRanges : undefined
	});
	await resolveWordGuides([caption]);
	caption.rows = caption.rows.filter(
		({ id }) => !id.startsWith('custom:') || included.has(Number(id.slice(7)))
	);
	if (prepareCalligraphy([caption], [{ start: timeMs, end: timeMs + 0.001 }]))
		await installResource('calligraphy');
	if (landscape) {
		const [w, h] = caption.output;
		const scale = 512 / Math.max(w, h);
		caption.output = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
		caption.rows.push({
			id: 'overlay-svg',
			z: Math.min(0, ...caption.rows.map((row) => row.z)) - 1,
			runs: [],
			styles: {
				stretch: true,
				bitmap: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice">
					<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#142943"/><stop offset=".65" stop-color="#628ca0"/><stop offset="1" stop-color="#edbf8b"/></linearGradient></defs>
					<rect width="640" height="360" fill="url(#sky)"/>
					<circle cx="383" cy="85" r="22" fill="#ffebbf"/>
					<path fill="#395c72" d="M0 160L96 116 220 213 286 172 383 241 519 123 640 193V360H0Z"/>
					<path fill="#234457" d="M0 213L81 171 169 225 245 200 379 269 505 194 640 242V360H0Z"/>
					<path fill="#102c3c" d="M0 231Q196 327 356 288T640 196V360H0Z"/>
				</svg>`
			}
		});
	}
	const media = nativeMedia(project, fps);
	media.videos = media.videos.filter(({ id, image }) => !image || included.has(id));
	await resolveVisualizer(media);
	media.audios = [];
	const bytes = await invoke<ArrayBuffer>('render_preset_preview', { media, caption, timeMs });
	checkRequest({ signal });
	return new Blob([bytes], { type: 'image/jpeg' });
}
