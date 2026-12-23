import { globalState } from '$lib/runes/globalState.svelte';
import type { SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
import {
	buildStyleData,
	getDefaultPresetName,
	getCustomClipsForUI,
	getPublishTags
} from './presetUtils';
import { publishCommunityPreset } from '$lib/services/styles/StylePresetLibraryService';
import { resolution } from '$lib/services/styles/presetFiles';
import type { VideoStyleFileData } from '$lib/classes/styles';
import { loadCommunity, loadPopularTags } from './communityActions';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';

/** @param {SavedVideoStylePreset} [preset] Copie privée choisie. @returns {void} Ouvre explicitement la publication. */
export function openPublishForm(preset?: SavedVideoStylePreset): void {
	const state = globalState.presetLibrary;
	if (state.publishMode) return;
	state.preview = undefined;
	state.publication =
		preset?.data ?? buildStyleData(new Set(getCustomClipsForUI().map((c) => c.id)));
	state.publishName = preset?.name ?? getDefaultPresetName();
	state.publishDescription = '';
	state.publishTags = '';
	state.publishMode = true;
}

/** @returns {void} Restaure l'inspecteur conservé dans le DOM. */
export function closePublishForm(): void {
	const state = globalState.presetLibrary;
	state.preview = undefined;
	state.publishMode = false;
	state.publication = undefined;
}

/** @param {VideoStyleFileData} style Manifeste validé. @param {Map<string,Uint8Array>} files Ressources cochées.
 * @param {Blob} preview Couverture approuvée. @param {AbortSignal} signal Annulation.
 * @returns {Promise<void>} Actualise uniquement le catalogue public. */
export async function publishPreset(
	style: VideoStyleFileData,
	files: Map<string, Uint8Array>,
	preview: Blob,
	signal: AbortSignal
) {
	const state = globalState.presetLibrary;
	await publishCommunityPreset({
		name: state.publishName.trim(),
		authorName: state.publishAuthorName.trim(),
		description: state.publishDescription.trim(),
		tags: getPublishTags(state.publishTags),
		style,
		resolution: resolution(style),
		files,
		preview,
		signal
	});
	if (signal.aborted || state !== globalState.presetLibrary) return;
	closePublishForm();
	void loadCommunity();
	void loadPopularTags();
	toast.success(get(LL).style.communityPresetPublished());
}
