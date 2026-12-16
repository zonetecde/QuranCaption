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
 * Formate une résolution pour affichage compact.
 *
 * @param {DimensionValue} resolution Dimensions de la vidéo.
 * @returns {string} Label lisible (ex: "1080p Landscape").
 */
export function getResolutionLabel(resolution: DimensionValue): string {
	const { width, height } = resolution;
	const minDimension = Math.min(width, height);
	const orientation = width >= height ? 'Landscape' : 'Portrait';
	const standardQualities: Record<number, string> = {
		720: '720p',
		1080: '1080p',
		1440: '1440p',
		2160: '2160p'
	};

	if (standardQualities[minDimension]) {
		return `${standardQualities[minDimension]} ${orientation}`;
	}

	return `${width}x${height}`;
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
		data: buildStyleData(includedClipIds)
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
 * Vérifie si deux ensembles de nombres sont égaux.
 *
 * @param {Set<number>} a Premier ensemble.
 * @param {Set<number>} b Second ensemble.
 * @returns {boolean} True si les ensembles contiennent les mêmes éléments.
 */
export function setsEqual(a: Set<number>, b: Set<number>): boolean {
	return a.size === b.size && [...a].every((id) => b.has(id));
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

	// Les composites et les textes utilisent aussi bien les anciens styles que les dictionnaires.
	const pending: unknown[] = [
		styleData.videoStyle,
		styleData.customClips ?? styleData.customTextClips
	];
	while (pending.length) {
		const item = pending.pop();
		if (!item || typeof item !== 'object') continue;
		const row = item as Record<string, unknown>;
		const font = row.id === 'font-family' ? row.value : row['font-family'];
		if (typeof font === 'string') fonts.add(font);
		pending.push(...Object.values(row));
	}

	// Polices toujours disponibles (embarquées dans l'app)
	const builtin = [
		'Scheherazade New',
		'Speakers',
		'Hafs',
		'IndoPak',
		'Reciters',
		'Surahs',
		'Surahs2',
		'QPC1BSML',
		'QPC2BSML'
	];
	const isBuiltin = (font: string) =>
		builtin.includes(font) ||
		font.startsWith('QPC1') ||
		font.startsWith('QPC2') ||
		/^p\d+-v4$/.test(font);

	const toCheck = [...fonts].filter((f) => !isBuiltin(f));
	if (toCheck.length === 0) return [];

	const systemFonts = await invoke<string[]>('get_system_fonts');
	return toCheck.filter((f) => !systemFonts.includes(f));
}
