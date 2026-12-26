import { packPreset, materialize } from '$lib/services/styles/presetFiles';
import { getRiwayahForFontFamily } from '$lib/services/quran/RiwayahProvider';
import { invoke } from '@tauri-apps/api/core';
import { globalState } from '$lib/runes/globalState.svelte';
import ExportFileService from '$lib/services/export/ExportFileService';
import type { SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
import type { VideoStyleFileData } from '$lib/classes/styles';
import type { CommunityStylePreset } from '$lib/services/styles/StylePresetLibraryService';
import type { DimensionValue } from '$lib/classes/styles/types';
import { asDimensionValue } from '$lib/services/styles/StyleMutationService';
import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
import { getImageClips } from '$lib/services/styles/imageClips';

/**
 * Récupère la résolution vidéo du projet courant, ou 1920x1080 par défaut.
 *
 * @returns {DimensionValue} Dimensions actuelles de la vidéo.
 */
export function getCurrentResolution(): DimensionValue {
	return asDimensionValue(globalState.getStyle('global', 'video-dimension')?.value);
}

/**
 * Exporte les styles du projet courant.
 *
 * @param {Set<number>} includedClipIds IDs des clips customs à inclure.
 * @returns {VideoStyleFileData} Données de style prêtes pour l'import.
 */
export function buildStyleData(includedClipIds: Set<number>): VideoStyleFileData {
	return globalState.getVideoStyle.exportStylesData(includedClipIds);
}

/**
 * Construit le nom par défaut d'un preset à partir du nom du projet.
 *
 * @returns {string} Nom de preset par défaut.
 */
export function getDefaultPresetName(): string {
	const projectName = ExportFileService.getProjectNameForFile(globalState.currentProject);
	return projectName ? `${projectName} style` : 'Video style';
}

/**
 * Construit un nom de fichier sûr pour l'export JSON.
 *
 * @param {string} name Nom du preset.
 * @returns {string} Nom de fichier d'export.
 */
export function getExportFileName(name: string): string {
	const safeName = name
		.trim()
		.replace(/[<>:"/\\|?*]+/g, '-')
		.replace(/\s+/g, '_');
	return `exported_styles_${safeName || ExportFileService.getProjectNameForFile(globalState.currentProject)}.json`;
}

/**
 * Construit un preset local à partir des styles du projet courant.
 *
 * @param {string} name Nom du preset.
 * @param {Set<number>} includedClipIds IDs des clips customs à inclure.
 * @returns {SavedVideoStylePreset} Preset local prêt à être sauvegardé.
 */
export function buildLocalPreset(
	name: string,
	includedClipIds: Set<number>
): SavedVideoStylePreset {
	const now = new Date().toISOString();
	return {
		id: Date.now() + Math.floor(Math.random() * 1000),
		name,
		createdAt: now,
		updatedAt: now,
		resolution: getCurrentResolution(),
		data: {
			...buildStyleData(includedClipIds),
			sourceProjectId: globalState.currentProject?.detail.id
		}
	};
}

/**
 * Construit un preset local à partir d'un preset communauté téléchargé.
 *
 * @param {CommunityStylePreset} preset Métadonnées du preset communauté.
 * @param {VideoStyleFileData} data Données de style téléchargées.
 * @returns {SavedVideoStylePreset} Preset local prêt à être sauvegardé.
 */
export function buildCommunityPresetData(
	preset: CommunityStylePreset,
	data: VideoStyleFileData
): SavedVideoStylePreset {
	const now = new Date().toISOString();
	return {
		id: Date.now() + Math.floor(Math.random() * 1000),
		communityPresetId: preset.id,
		name: preset.name,
		createdAt: now,
		updatedAt: now,
		resolution: preset.resolution,
		data
	};
}

/**
 * Parse l'input de tags de publication en tableau normalisé.
 *
 * @param {string} input Chaîne brute saisie par l'utilisateur (séparateur: virgule).
 * @returns {string[]} Tags normalisés (minuscule, sans doublons, max 12).
 */
export function getPublishTags(input: string): string[] {
	return [
		...new Set(
			input
				.split(',')
				.map((tag) => tag.trim().toLowerCase())
				.filter(Boolean)
		)
	].slice(0, 12);
}

/**
 * Retourne la liste des clips customs affichables pour les checkboxes d'inclusion.
 *
 * @returns {Array<{id:number; icon:string; label:string}>} Textes et images disponibles.
 */
export function getCustomClipsForUI() {
	const content = globalState.currentProject!.content;
	return [
		...getCustomStyleClips(content).map((clip) => ({
			id: clip.id,
			icon: 'title',
			label: String(clip.category?.getStyle('text')?.value || clip.category?.name || clip.id)
		})),
		...getImageClips(content).map((clip) => ({
			id: clip.id,
			icon: 'image',
			label: content.getAssetById(clip.assetId).fileName
		}))
	];
}

/**
 * Vérifie les polices utilisées par un preset et retourne celles absentes du système.
 *
 * Les polices embarquées (QPC1, QPC2, Hafs, IndoPak, etc.) sont ignorées
 * car tous les utilisateurs les possèdent.
 *
 * @param {VideoStyleFileData} styleData Données de style du preset importé.
 * @returns {Promise<string[]>} Noms des polices que l'utilisateur doit installer.
 */
export async function checkMissingFonts(styleData: VideoStyleFileData): Promise<string[]> {
	const fonts = new Set<string>();

	// Parcourt également les valeurs des composites.
	const pending: unknown[] = [styleData.videoStyle, styleData.customClips];
	while (pending.length) {
		const item = pending.pop();
		if (!item || typeof item !== 'object') continue;
		const row = item as Record<string, unknown>;
		const font = row['font-family'];
		if (typeof font === 'string') fonts.add(font);
		pending.push(...Object.values(row));
	}

	// Polices toujours disponibles (embarquées dans l'app)
	const builtin = [
		'Scheherazade New',
		'Hafs',
		'Lifta Black',
		'IndoPak',
		'Reciters',
		'Surahs',
		'Surahs2',
		'QPC1BSML',
		'QPC2BSML'
	];
	const isBuiltin = (font: string) =>
		builtin.includes(font) ||
		!!getRiwayahForFontFamily(font) ||
		font.startsWith('QPC1') ||
		font.startsWith('QPC2') ||
		/^p\d+-v4$/.test(font);

	const toCheck = [...fonts].filter((f) => !isBuiltin(f));
	if (toCheck.length === 0) return [];

	const systemFonts = await invoke<string[]>('get_system_fonts');
	return toCheck.filter(
		(f) => !systemFonts.includes(f) && !f.startsWith('QCImported-') && !/^QPC|^KFGQPC/.test(f)
	);
}

/** @param {VideoStyleFileData} selection Éléments cochés.
 * @param {boolean} creating Générer un paquet portable.
 * @param {boolean} fallback Remplacer les polices personnelles.
 * @param {AbortSignal} signal Annulation de cette configuration.
 * @returns {Promise<object>} Ressources communes à la prévisualisation et à la confirmation. */
export async function prepareSelection(
	selection: VideoStyleFileData,
	creating: boolean,
	fallback: boolean,
	signal: AbortSignal
) {
	const bundle = creating ? await packPreset(selection, fallback) : undefined;
	signal.throwIfAborted();
	let data = bundle
		? await materialize(bundle.data, async (key) => bundle.files.get(key)!, signal)
		: selection;
	const absent = await checkMissingFonts(data);
	if (!creating && absent.length)
		data = JSON.parse(
			JSON.stringify(data, (k, v) =>
				k.endsWith('font-family') && absent.includes(v) ? 'Scheherazade New' : v
			)
		);
	return { data, bundle, absent };
}
