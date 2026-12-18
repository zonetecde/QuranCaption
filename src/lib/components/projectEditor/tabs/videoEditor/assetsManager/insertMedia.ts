import toast from 'svelte-5-french-toast';
import { applyPreloadSegmentsToProject } from '$lib/services/segmentation/run-preload';
import { editorSignal } from '$lib/editor/session/projectSession';
import { insertMedia, planMediaInsertion, type MediaItem } from '$lib/editor/media/mediaInsertion';
import { projectTask } from '$lib/services/providers/projectTask';
import type { Project } from '$lib/classes/project/Project';
import { AssetType, TrackType } from '$lib/classes/enums';
import { tick } from 'svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import { invoke } from '@tauri-apps/api/core';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';

/**
 * Prépare les confirmations avant une seule commande d'insertion. La position
 * au curseur concerne un seul média, une sélection s'ajoute à la suite.
 * @param {Project} project Projet affiché lors de la demande.
 * @param {MediaItem[]} items Flux prêts à insérer.
 * @param {number} [startTime] Position au curseur en millisecondes.
 * @returns {Promise<void>} Fin de l'insertion ou abandon si la sélection est périmée.
 */
export async function addToEditorTimeline(
	project: Project,
	items: MediaItem[],
	startTime?: number
): Promise<void> {
	if (!items.length || !editorSignal(project)) return;
	const valid = projectTask(project);
	if (!valid()) return;
	const plan = planMediaInsertion(project, items, startTime);
	if ('error' in plan) {
		if (plan.error === 'looped' || plan.error === 'occupied')
			ModalManager.errorModal(
				get(LL).editor.clipAdditionError(),
				plan.error === 'looped'
					? get(LL).editor.cannotAddMoreClips()
					: get(LL).editor.cannotAddAssetAtCursor()
			);
		return;
	}
	const { video: videoTrack, firstVideo } = plan;

	let imageAsFullBackground = true;
	if (
		startTime === undefined &&
		firstVideo?.type === AssetType.Image &&
		videoTrack?.clips.length === 0
	) {
		const message = Reflect.get(get(LL).editor, 'setImageAsFullBackgroundConfirm') as () => string;
		imageAsFullBackground = await ModalManager.confirmModal(message(), true);
		if (!valid()) return;
	}

	let dimensions: { width: number; height: number } | undefined;
	let prompted = false;
	if (videoTrack && !project.projectEditorState.hasAnsweredVideoDimensionPrompt) {
		for (const item of items) {
			if (!item.asVideo || item.asset.type !== AssetType.Video) continue;
			const size = await invoke<{ width: number; height: number }>('get_video_dimensions', {
				filePath: item.asset.filePath
			});
			if (!valid()) return;
			if (!size || size.width <= 0 || size.height <= 0) continue;
			const current = project.content.videoStyle
				.getStylesOfTarget('global')
				.findStyle('video-dimension')?.value as {
				width: number;
				height: number;
			};
			if (current?.width === size.width && current.height === size.height) continue;
			prompted = true;
			if (
				await ModalManager.confirmModal(
					get(LL).editor.setDimensionsMatchVideo({
						width: String(size.width),
						height: String(size.height)
					}),
					true
				)
			)
				dimensions = size;
			break;
		}
	}
	if (!valid()) return;
	const inserted = insertMedia(project, items, {
		time: startTime,
		background: imageAsFullBackground,
		dimensions
	});
	if (!inserted) return;
	if (prompted) project.projectEditorState.hasAnsweredVideoDimensionPrompt = true;
	const audio = inserted.find(({ track }) => track.type === TrackType.Audio);
	if (audio && plan.items.length === 1)
		await applyRecitationSubtitles(project, plan.items[0].asset, audio.clip.id, audio.track.id);
	if (startTime === undefined) {
		const start = Math.min(...inserted.map(({ clip }) => clip.startTime));
		await tick();
		if (Number.isFinite(start) && editorSignal(project))
			project.projectEditorState.videoPreview.scrollTimelineToCursor(start);
	}
}

/**
 * Applique les sous-titres téléchargés seulement après insertion de leur audio.
 * @param {Project} project Projet actif.
 * @param {MediaItem['asset']} asset Média inséré.
 * @param {number} clipId Identifiant du clip audio inséré.
 * @param {number} trackId Piste audio de destination.
 * @returns {Promise<void>} Fin de l’import des sous-titres.
 */
export async function applyRecitationSubtitles(
	project: Project,
	asset: MediaItem['asset'],
	clipId: number,
	trackId: number
): Promise<void> {
	const data = asset.metadata.recitationSubtitles as
		| { segments: unknown[]; timeOffsetMs: number; padLeftMs: number; padRightMs: number }
		| undefined;
	if (!data || !editorSignal(project)) return;
	const result = await applyPreloadSegmentsToProject(
		project,
		{ segments: data.segments },
		{
			confirmOverwrite: () =>
				ModalManager.confirmModal(get(LL).editor.subtitlesAlreadyExistNative(), true),
			padLeftMs: data.padLeftMs,
			padRightMs: data.padRightMs,
			timeOffsetMs: data.timeOffsetMs,
			audioClipId: clipId,
			audioTrackId: trackId
		}
	);
	if (result?.status === 'failed') toast.error(result.message);
	if (result?.status === 'completed' && result.warning) toast(result.warning);
}
