import { importStyles } from './importActions';
import { projectTask } from '$lib/services/providers/projectTask';
import { globalState } from '$lib/runes/globalState.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import {
	getCommunityPresetStyle,
	getPopularTags,
	getStyleLibraryDeviceId,
	likeCommunityPreset,
	listCommunityPresets,
	type CommunityStylePreset
} from '$lib/services/styles/StylePresetLibraryService';
import { storeLocalPreset } from './localActions';
import { buildCommunityPresetData, checkMissingFonts, getCurrentResolution } from './presetUtils';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';

/**
 * Charge la liste des presets communauté depuis l'API publique.
 *
 * @returns {Promise<void>}
 */
export async function loadCommunity(): Promise<void> {
	const state = globalState.presetLibrary;
	state.isLoadingCommunity = true;
	state.communityError = null;
	try {
		state.communityPresets = await listCommunityPresets({
			search: state.communitySearchQuery,
			tag: state.selectedTag,
			orientation: state.selectedOrientation,
			sort: state.selectedSort,
			limit: 100
		});
	} catch (error) {
		state.communityError = error instanceof Error ? error.message : String(error);
		state.communityPresets = [];
	} finally {
		state.isLoadingCommunity = false;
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

/**
 * Télécharge, sauvegarde et applique un preset communauté.
 *
 * Vérifie également les polices manquantes après l'application
 * et avertit l'utilisateur si nécessaire.
 *
 * @param {CommunityStylePreset} preset Métadonnées du preset communauté.
 * @returns {Promise<void>}
 */
export async function downloadAndApply(preset: CommunityStylePreset): Promise<void> {
	const state = globalState.presetLibrary;

	// Empêche les téléchargements simultanés
	const project = globalState.currentProject;
	if (!project || state.downloadingPresetId) return;
	const current = projectTask(project);

	const confirmed = await ModalManager.confirmModal(
		get(LL).editor.overwriteStylesConfirm({ name: preset.name }),
		false
	);
	if (!confirmed || !current()) return;

	state.downloadingPresetId = preset.id;
	try {
		const styleData = await getCommunityPresetStyle(preset.id);
		const stored = await storeLocalPreset(buildCommunityPresetData(preset, styleData));
		if (!stored || !current()) return;

		if (!(await importStyles(project, styleData))) return;
		if (project !== globalState.currentProject) return;
		AnalyticsService.trackStylePresetApplied({
			source: 'community',
			resolution: getCurrentResolution()
		});

		// Incrémente le compteur de téléchargements localement
		state.communityPresets = state.communityPresets.map((item) =>
			item.id === preset.id ? { ...item, downloadCount: item.downloadCount + 1 } : item
		);
		toast.success(get(LL).style.communityPresetSaved());

		// Vérifie les polices externes manquantes
		const missing = await checkMissingFonts(styleData);
		if (missing.length > 0) {
			await ModalManager.confirmModal(get(LL).editor.fontsNotInstalled(), false);
		}
	} catch (error) {
		toast.error(error instanceof Error ? error.message : String(error));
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
