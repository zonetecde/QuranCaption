import type { ProjectContent } from '$lib/classes/ProjectContent.svelte';
import type { Asset } from '$lib/classes/Asset.svelte';
import { AnalyticsService } from '$lib/services/AnalyticsService';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';

/**
 * @param {ProjectContent} content Document visé par l'import interactif.
 * @param {Parameters<ProjectContent['addAsset']>} input Fichier et informations de provenance.
 * @returns {Asset | undefined} Ressource ajoutée ou format refusé.
 */
export function importAsset(
	content: ProjectContent,
	...input: Parameters<ProjectContent['addAsset']>
): Asset | undefined {
	const asset = content.addAsset(...input);
	if (asset) AnalyticsService.trackMediaImported(asset.sourceType, asset.type);
	else toast.error(get(LL).editor.fileFormatNotSupported());
	return asset;
}
