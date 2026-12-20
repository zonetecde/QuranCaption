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
import { storeLocalPreset, saveThumbnail } from './localActions';
import { buildCommunityPresetData } from './presetUtils';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { materialize } from '$lib/services/styles/presetFiles';
import { projectTask } from '$lib/services/providers/projectTask';
import { editorSignal } from '$lib/editor/session/projectSession';
import { presetScene } from '$lib/services/styles/presetScene';
import type { VideoStyleFileData } from '$lib/classes/styles';
let listing: AbortController | undefined;
const loads = new Map<
	string,
	{ request: AbortController; readers: number; task: Promise<VideoStyleFileData> }
>();

/**
 * Charge la liste des presets communauté depuis l'API publique.
 *
 * @param {boolean} [more] Ajouter une page aux résultats.
 * @returns {Promise<void>}
 */
export async function loadCommunity(more = false): Promise<void> {
	const state = globalState.presetLibrary;
	listing?.abort();
	listing = new AbortController();
	const { signal } = listing;
	state.isLoadingCommunity = true;
	state.communityError = null;
	try {
		const items = await listCommunityPresets(
			{
				search: state.communitySearchQuery,
				tag: state.selectedTag,
				orientation: state.selectedOrientation,
				sort: state.selectedSort,
				limit: 100,
				offset: more ? state.communityPresets.length : 0
			},
			signal
		);
		if (!signal.aborted)
			state.communityPresets = more ? [...state.communityPresets, ...items] : items;
	} catch (error) {
		if (signal.aborted) return;
		state.communityError = error instanceof Error ? error.message : String(error);
		state.communityPresets = [];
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
	const key = preset.product + ':' + preset.id;
	let entry = loads.get(key);
	if (!entry || entry.request.signal.aborted) {
		const request = new AbortController();
		const task = getCommunityPresetStyle(preset.id, request.signal)
			.then((data) => {
				if (data.product !== preset.product) throw Error('Invalid product');
				return materialize(data, (name) => presetFile(preset, name), request.signal);
			})
			.finally(() => {
				if (loads.get(key)?.request === request) loads.delete(key);
			});
		entry = { request, readers: 0, task };
		loads.set(key, entry);
	}
	const pending = entry;
	pending.readers++;
	/** @returns {void} Arrête la requête si aucun autre aperçu ou enregistrement ne l'utilise. */
	function release() {
		if (!--pending.readers) pending.request.abort();
	}
	signal.addEventListener('abort', release, { once: true });
	try {
		const result = await pending.task;
		signal.throwIfAborted();
		return result;
	} finally {
		signal.removeEventListener('abort', release);
		if (!signal.aborted) release();
	}
}

/** @param {CommunityStylePreset} preset Carte de la communauté. @returns {Promise<void>} Copie hors ligne sans application. */
export async function bookmark(preset: CommunityStylePreset) {
	const project = globalState.currentProject!;
	const current = projectTask(project);
	const state = globalState.presetLibrary;
	if (state.downloadingPresetId) return;
	state.downloadingPresetId = preset.id;
	try {
		const signal = editorSignal(project);
		if (!signal) return;
		const data = await download(preset, signal);
		await presetScene(project, data, {}, signal);
		if (!current()) return;
		const item = buildCommunityPresetData(preset, data);
		item.authorName = preset.authorName;
		item.thumbnail = await saveThumbnail(
			new Blob([Uint8Array.from(await presetFile(preset, 'preview'))])
		);
		if (current() && (await storeLocalPreset(item))) {
			void presetEvent(preset, 'acquire').catch(console.warn);
			toast.success(get(LL).style.stylePresetSaved());
		}
	} catch (error) {
		toast.error(String(error));
	} finally {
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
