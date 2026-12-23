import { globalState } from '$lib/runes/globalState.svelte';
import {
	presetFile,
	presetEvent,
	getCommunityPresetStyle,
	getPopularTags,
	getStyleLibraryDeviceId,
	likeCommunityPreset,
	listCommunityPresets,
	type CommunityStylePreset
} from '$lib/services/styles/StylePresetLibraryService';
import { discardThumbnail, storeLocalPreset, saveThumbnail } from './localActions';
import { buildCommunityPresetData } from './presetUtils';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { materialize, sharedTransfer } from '$lib/services/styles/presetFiles';
import { projectTask } from '$lib/services/providers/projectTask';
import { editorSignal } from '$lib/editor/session/projectSession';
import { presetScene } from '$lib/services/styles/presetScene';
import type { VideoStyleFileData } from '$lib/classes/styles';
/** @returns {void} Annule aussi pendant le délai de recherche. */
export function cancelListing() {
	listing?.abort();
}
let listing: AbortController | undefined;
const loads = new Map<
	string,
	{ controller: AbortController; readers: number; task: Promise<VideoStyleFileData> }
>();
/**
 * Charge la liste des presets communauté depuis l'API publique.
 *
 * @param {boolean} [more] Ajouter une page aux résultats.
 * @returns {Promise<void>}
 */
export async function loadCommunity(more = false): Promise<void> {
	const state = globalState.presetLibrary;
	if (more && (!state.nextCursor || state.isLoadingCommunity)) return;
	const project = globalState.currentProject;
	listing?.abort();
	listing = new AbortController();
	const { signal } = listing;
	state.isLoadingCommunity = true;
	state.communityError = null;
	try {
		const { items, nextCursor } = await listCommunityPresets(
			{
				search: state.communitySearchQuery,
				tag: state.selectedTag,
				orientation: state.selectedOrientation,
				sort: state.selectedSort,
				limit: 100,
				cursor: more ? state.nextCursor! : undefined
			},
			signal
		);
		if (signal.aborted || project !== globalState.currentProject) return;
		state.nextCursor = nextCursor;
		state.communityPresets = [
			...new Map(
				(more ? [...state.communityPresets, ...items] : items).map((p) => [p.id, p])
			).values()
		];
	} catch (error) {
		if (signal.aborted) return;
		state.communityError = error instanceof Error ? error.message : String(error);
	} finally {
		if (!signal.aborted) state.isLoadingCommunity = false;
	}
}

/**
 * Charge les tags populaires de la communauté.
 *
 * @returns {Promise<void>}
 */
export async function loadPopularTags(): Promise<void> {
	const state = globalState.presetLibrary;
	try {
		state.popularTags = await getPopularTags();
	} catch {
		state.popularTags = [];
	}
}

/** @param {CommunityStylePreset} preset Sélection. @param {AbortSignal} signal Annulation. @returns {Promise<VideoStyleFileData>} Style et ressources vérifiés. */
export async function download(preset: CommunityStylePreset, signal: AbortSignal) {
	return sharedTransfer(loads, preset.product + ':' + preset.id, signal, async (active) => {
		const data = await getCommunityPresetStyle(preset.id, active);
		if (data.product !== preset.product) throw Error('Invalid product');
		return materialize(data, (name, fileSignal) => presetFile(preset, name, fileSignal), active);
	});
}

/** @param {CommunityStylePreset} preset Carte de la communauté. @returns {Promise<void>} Copie hors ligne sans application. */
export async function bookmark(preset: CommunityStylePreset) {
	const project = globalState.currentProject!;
	const current = projectTask(project);
	const state = globalState.presetLibrary;
	if (state.downloadingPresetId) return;
	state.downloadingPresetId = preset.id;
	let thumbnail: string | undefined;
	try {
		const signal = editorSignal(project);
		if (!signal) return;
		const data = await download(preset, signal);
		await presetScene(project, data, {}, signal);
		if (!current()) return;
		const item = buildCommunityPresetData(preset, data);
		item.authorName = preset.authorName;
		item.thumbnail = thumbnail = await saveThumbnail(
			new Blob([Uint8Array.from(await presetFile(preset, 'preview', signal))])
		);
		if (current() && (await storeLocalPreset(item))) {
			void presetEvent(preset, 'acquire').catch(console.warn);
			toast.success(get(LL).style.stylePresetSaved());
		}
	} catch (error) {
		toast.error(String(error));
	} finally {
		if (thumbnail) await discardThumbnail(thumbnail);
		state.downloadingPresetId = null;
	}
}

/**
 * Like un preset communauté pour l'appareil courant.
 *
 * @param {CommunityStylePreset} preset Métadonnées du preset communauté.
 * @returns {Promise<void>}
 */
export async function likePreset(preset: CommunityStylePreset): Promise<void> {
	const state = globalState.presetLibrary;

	// Évite les likes simultanés ou les doublons
	if (state.likingPresetId || state.likedPresetIds.has(preset.id)) return;

	state.likingPresetId = preset.id;
	try {
		const deviceId = await getStyleLibraryDeviceId();
		if (state !== globalState.presetLibrary) return;
		const result = await likeCommunityPreset(preset.id, deviceId);

		state.likedPresetIds = new Set(state.likedPresetIds).add(preset.id);
		state.communityPresets = state.communityPresets.map((item) =>
			item.id === preset.id ? { ...item, likeCount: result.likeCount } : item
		);
	} catch (error) {
		toast.error(error instanceof Error ? error.message : String(error));
	} finally {
		state.likingPresetId = null;
	}
}
