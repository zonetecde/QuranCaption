import { editorSignal } from '$lib/editor/session/projectSession';
import { toggleFullScreen } from '$lib/components/projectEditor/videoPreview/toggleFullScreen';
import { tick } from 'svelte';
import { captureStyleImage } from '$lib/platform/styleCapture';
import { globalState } from '$lib/runes/globalState.svelte';
import { publishCommunityPreset } from '$lib/services/styles/StylePresetLibraryService';
import { loadPopularTags } from './communityActions';
import {
	buildStyleData,
	getCurrentResolution,
	getDefaultPresetName,
	getPublishTags,
	wait
} from './presetUtils';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';

/**
 * Ouvre le formulaire de publication et génère automatiquement une preview.
 *
 * @returns {void}
 */
export function openPublishForm(): void {
	const state = globalState.presetLibrary;
	state.publishMode = true;
	state.publishName = getDefaultPresetName();
	state.publishError = null;
	state.includedCustomClipIds = new Set();
	state.lastCapturedInclusion = null;

	void generatePublishPreview();
}

/**
 * Ferme le formulaire de publication et réinitialise son état.
 *
 * @returns {void}
 */
export function closePublishForm(): void {
	const state = globalState.presetLibrary;
	state.publishMode = false;
	if (state.publishPreviewUrl) URL.revokeObjectURL(state.publishPreviewUrl);
	state.publishPreviewUrl = '';
	state.publishPreviewBlob = null;
	state.publishError = null;
	state.lastPreviewClipId = null;
	state.includedCustomClipIds = new Set();
	state.lastCapturedInclusion = null;
}

/**
 * Sélectionne un timing aléatoire au milieu d'un clip de sous-titre existant.
 *
 * Évite de réutiliser le même clip que la preview précédente
 * quand plusieurs sous-titres sont disponibles.
 *
 * @returns {number | null} Timing en millisecondes, ou null si aucun sous-titre n'existe.
 */
export function getRandomSubtitlePreviewTime(): number | null {
	const state = globalState.presetLibrary;

	const clips = globalState.getSubtitleTrack.clips.filter(
		(clip) =>
			(clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle') &&
			clip.endTime > clip.startTime
	);
	if (clips.length === 0) return null;

	// Évite le clip utilisé pour la preview précédente s'il y a d'autres candidats
	const candidates =
		clips.length > 1 && state.lastPreviewClipId !== null
			? clips.filter((clip) => clip.id !== state.lastPreviewClipId)
			: clips;

	const clip = candidates[Math.floor(Math.random() * candidates.length)];
	state.lastPreviewClipId = clip.id;
	const midTime = clip.startTime + (clip.endTime - clip.startTime) / 2;
	return Math.round(midTime);
}

/**
 * Remplace l'image de preview actuelle par un nouveau blob.
 *
 * Révoque l'URL objet précédente pour éviter les fuites mémoire.
 *
 * @param {Blob} blob Nouvelle image de preview.
 * @returns {void}
 */
export function setPublishPreviewBlob(blob: Blob): void {
	const state = globalState.presetLibrary;
	if (state.publishPreviewUrl) URL.revokeObjectURL(state.publishPreviewUrl);
	state.publishPreviewBlob = blob;
	state.publishPreviewUrl = URL.createObjectURL(blob);
}

/**
 * Cadre un verset pour le formulaire de publication puis rétablit le lecteur.
 * @returns {Promise<void>} Capture terminée ou erreur signalée dans le formulaire.
 */
export async function generatePublishPreview(): Promise<void> {
	const state = globalState.presetLibrary;
	if (state.isGeneratingPreview) return;

	state.isGeneratingPreview = true;
	state.publishError = null;

	try {
		const timing = getRandomSubtitlePreviewTime();
		if (timing === null) {
			state.publishError = get(LL).style.subtitleRequiredForPreview();
			toast.error(state.publishError);
			return;
		}

		const project = globalState.currentProject;
		if (!project) return;
		const signal = editorSignal(project);
		const player = project.projectEditorState.videoPreview;
		const wasFullscreen = player.isFullscreen;
		const wasPlaying = player.isPlaying;

		const timeline = globalState.getTimelineState;
		const initialTime = timeline.cursorPosition;
		if (wasPlaying) player.togglePlayPause();
		const included = new Set(state.includedCustomClipIds);
		try {
			timeline.cursorPosition = timing;
			timeline.movePreviewTo = timing;
			globalState.updateVideoPreviewUI();
			await tick();
			await wait(350);
			if (signal?.aborted) return;
			if (!wasFullscreen && state.publishMode) {
				await toggleFullScreen(player);
				await wait(500);
			}
			if (signal?.aborted || !state.publishMode || !player.isFullscreen) return;
			const image = await captureStyleImage('preset');
			if (signal?.aborted || !state.publishMode) return;
			setPublishPreviewBlob(image);
			state.lastCapturedInclusion = included;
		} finally {
			timeline.cursorPosition = initialTime;
			timeline.movePreviewTo = initialTime;
			if (!wasFullscreen && player.isFullscreen) {
				if (signal?.aborted) player.isFullscreen = false;
				else await toggleFullScreen(player);
			}
			if (!signal?.aborted && wasPlaying) player.playFrom(initialTime);
		}
	} catch (error) {
		state.publishError = error instanceof Error ? error.message : String(error);
		toast.error(state.publishError);
	} finally {
		state.isGeneratingPreview = false;
	}
}

/**
 * Publie le preset courant sur la librairie communautaire.
 *
 * @returns {Promise<void>}
 */
export async function publishPreset(): Promise<void> {
	const state = globalState.presetLibrary;
	if (!state.publishPreviewBlob) return;

	state.isPublishing = true;
	state.publishError = null;
	try {
		const preset = await publishCommunityPreset({
			name: state.publishName.trim(),
			authorName: state.publishAuthorName.trim(),
			description: state.publishDescription.trim(),
			tags: getPublishTags(state.publishTags),
			resolution: getCurrentResolution(),
			style: buildStyleData(state.includedCustomClipIds),
			preview: state.publishPreviewBlob
		});

		// Insère le preset publié en tête de liste et retire les doublons
		state.communityPresets = [
			preset,
			...state.communityPresets.filter((item) => item.id !== preset.id)
		];
		AnalyticsService.trackStylePresetPublished({
			resolution: getCurrentResolution(),
			custom_clip_count: state.includedCustomClipIds.size,
			tag_count: getPublishTags(state.publishTags).length
		});
		void loadPopularTags();
		closePublishForm();
		toast.success(get(LL).style.communityPresetPublished());
	} catch (error) {
		state.publishError = error instanceof Error ? error.message : String(error);
		toast.error(state.publishError);
	} finally {
		state.isPublishing = false;
	}
}
