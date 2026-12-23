import { invoke } from '@tauri-apps/api/core';
import type { Project } from '$lib/classes/project/Project';
import { playbackFps } from '$lib/core/time';
import { nativeMedia } from '$lib/render/nativeProject';
import { nativeCaptions, resolveWordGuides } from '$lib/render/nativeCaptions';
import { checkRequest } from '$lib/services/providers/request';
import { prepareRenderResources } from '$lib/services/export/prepareRender';

/**
 * Compose uniquement le segment présenté à cet instant, sans toucher à la vue active.
 * @param {Project} source Projet à copier pour isoler le chargement des références.
 * @param {number} timeMs Instant absolu en millisecondes.
 * @param {ReadonlySet<number>} included Éléments personnalisés retenus pour la publication.
 * @param {AbortSignal} signal Annulation du formulaire ou remplacement de la demande.
 * @returns {Promise<Blob>} JPEG aux dimensions du projet.
 */
export async function renderPresetPreview(
	source: Project,
	timeMs: number,
	included: ReadonlySet<number>,
	signal: AbortSignal
): Promise<Blob> {
	const project = source.clone();
	await prepareRenderResources(project, signal);
	checkRequest({ signal });
	const settings = project.projectEditorState.export;
	const fps = playbackFps(settings.fps);
	// Une microseconde suffit pour sélectionner le segment même si l'instant tombe sur une coupe.
	const [caption] = nativeCaptions(project, fps, [timeMs, timeMs + 0.001], {
		startTime: settings.videoStartTime,
		endTime: settings.videoEndTime
	});
	await resolveWordGuides([caption]);
	caption.rows = caption.rows.filter(
		({ id }) => !id.startsWith('custom:') || included.has(Number(id.slice(7)))
	);
	const media = nativeMedia(project, fps);
	media.videos = media.videos.filter(({ id, image }) => !image || included.has(id));
	media.audios = [];
	const bytes = await invoke<ArrayBuffer>('render_preset_preview', { media, caption, timeMs });
	checkRequest({ signal });
	return new Blob([bytes], { type: 'image/jpeg' });
}
