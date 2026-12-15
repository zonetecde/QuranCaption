import { editorSignal } from '$lib/editor/session/projectSession';
import { insertMedia, planMediaInsertion, type MediaItem } from '$lib/editor/media/mediaInsertion';
import { projectTask } from '$lib/services/providers/projectTask';
import type { Project } from '$lib/classes/project/Project';
import { AssetType } from '$lib/classes/enums';
import toast from 'svelte-5-french-toast';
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
	const { video: videoTrack, audio: audioTrack, firstVideo } = plan;
	const previousAudioCount = audioTrack?.clips.length ?? 0;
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
	if (
		!insertMedia(project, items, { time: startTime, background: imageAsFullBackground, dimensions })
	)
		return;
	if (prompted) project.projectEditorState.hasAnsweredVideoDimensionPrompt = true;
	if (
		startTime === undefined &&
		audioTrack &&
		previousAudioCount < 2 &&
		audioTrack.clips.length >= 2
	) {
		const overlapHint = Reflect.get(get(LL).editor, 'audioOverlapHint') as () => string;
		toast(overlapHint(), { icon: '💡', duration: 6000, position: 'bottom-left' });
	}
}
