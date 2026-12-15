import { editorSignal } from '$lib/editor/session/projectSession';
import { projectTask } from '$lib/services/providers/projectTask';
import { renderPresetPreview } from '$lib/services/styles/renderPresetPreview';
import { globalState } from '$lib/runes/globalState.svelte';
import { publishCommunityPreset } from '$lib/services/styles/StylePresetLibraryService';
import { loadPopularTags } from './communityActions';
import {
	buildStyleData,
	getCurrentResolution,
	getDefaultPresetName,
	getPublishTags,
	setsEqual
} from './presetUtils';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';

let owner: AbortSignal | undefined;
let generation: AbortController | undefined;
let pending = Promise.resolve();
let previewCurrent: (() => boolean) | undefined;

/**
 * Ouvre le formulaire de publication et génère automatiquement une preview.
 *
 * @returns {void}
 */
export function openPublishForm(): void {
	const state = globalState.presetLibrary;
	const project = globalState.currentProject;
	if (!project) return;
	owner = editorSignal(project);
	owner?.addEventListener('abort', closePublishForm, { once: true });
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
	owner?.removeEventListener('abort', closePublishForm);
	owner = undefined;
	generation?.abort();
	generation = undefined;
	state.isGeneratingPreview = false;
	state.publishMode = false;
	setPublishPreviewBlob(null);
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
 * @param {boolean} keepClip Conserver le même instant lors du choix des éléments.
 * @returns {number | null} Timing en millisecondes, ou null si aucun sous-titre n'existe.
 */
function getRandomSubtitlePreviewTime(keepClip: boolean): number | null {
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

	const previous = keepClip && clips.find((item) => item.id === state.lastPreviewClipId);
	const clip = previous || candidates[Math.floor(Math.random() * candidates.length)];
	state.lastPreviewClipId = clip.id;
	return clip.startTime + (clip.endTime - clip.startTime) / 2;
}

/**
 * Remplace l'image de preview actuelle par un nouveau blob.
 *
 * Révoque l'URL objet précédente pour éviter les fuites mémoire.
 *
 * @param {Blob|null} blob Nouvelle image ou retrait de la précédente.
 * @returns {void}
 */
function setPublishPreviewBlob(blob: Blob | null): void {
	const state = globalState.presetLibrary;
	if (state.publishPreviewUrl) URL.revokeObjectURL(state.publishPreviewUrl);
	state.publishPreviewBlob = blob;
	state.publishPreviewUrl = blob ? URL.createObjectURL(blob) : '';
	if (!blob) previewCurrent = undefined;
}

/**
 * Sérialise les rendus GPU et ignore les demandes remplacées avant ou pendant le rendu.
 * @param {boolean} [keepClip] Conserver le sous-titre si seule la sélection change.
 * @returns {Promise<void>} Fin de la demande, y compris si elle est devenue obsolète.
 */
export function generatePublishPreview(keepClip = false): Promise<void> {
	const state = globalState.presetLibrary;
	const project = globalState.currentProject;
	if (!project || !state.publishMode || state.isPublishing) return Promise.resolve();
	generation?.abort();
	generation = new AbortController();
	const { signal } = generation;
	const current = projectTask(project);
	const included = new Set(state.includedCustomClipIds);
	const timing = getRandomSubtitlePreviewTime(keepClip);
	state.isGeneratingPreview = true;
	state.publishError = null;
	setPublishPreviewBlob(null);
	state.lastCapturedInclusion = null;
	pending = pending.then(async () => {
		if (signal.aborted) return;
		try {
			if (!current()) {
				state.publishError = get(LL).style.regeneratePreviewWarning();
				return;
			}
			if (timing === null) throw new Error(get(LL).style.subtitleRequiredForPreview());
			const image = await renderPresetPreview(project, timing, included, signal);
			if (signal.aborted) return;
			if (!current() || !setsEqual(included, state.includedCustomClipIds)) {
				state.publishError = get(LL).style.regeneratePreviewWarning();
				return;
			}
			setPublishPreviewBlob(image);
			previewCurrent = current;
			state.lastCapturedInclusion = included;
		} catch (error) {
			if (signal.aborted) return;
			state.publishError = error instanceof Error ? error.message : String(error);
			toast.error(state.publishError);
		} finally {
			if (!signal.aborted) state.isGeneratingPreview = false;
		}
	});
	return pending;
}

/**
 * Publie le preset courant sur la librairie communautaire.
 *
 * @returns {Promise<void>}
 */
export async function publishPreset(): Promise<void> {
	const state = globalState.presetLibrary;
	if (!state.publishPreviewBlob || state.isGeneratingPreview || state.isPublishing) return;
	if (
		!previewCurrent?.() ||
		!state.lastCapturedInclusion ||
		!setsEqual(state.includedCustomClipIds, state.lastCapturedInclusion)
	) {
		state.publishError = get(LL).style.regeneratePreviewWarning();
		return;
	}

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
