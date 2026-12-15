import { loadStyleCategoryDefinitions } from '$lib/services/styles/StyleDefinitionCatalog.js';
import type { StylesData } from './StylesData.svelte.js';

/** Hydrate les métadonnées UI non persistées des styles. */
export class VideoStyleMetadataService {
	/**
	 * Recharge les métadonnées depuis les définitions TypeScript.
	 * @param {StylesData[]} styles Collections à hydrater.
	 * @returns {Promise<void>} Promesse résolue après l'hydratation.
	 */
	static async hydrate(styles: StylesData[]): Promise<void> {
		const [globalDefaults, subtitleDefaults] = await Promise.all([
			loadStyleCategoryDefinitions('global'),
			loadStyleCategoryDefinitions('subtitle')
		]);
		for (const stylesData of styles) {
			const defaults = stylesData.target === 'global' ? globalDefaults : subtitleDefaults;
			for (const category of stylesData.categories) {
				category.setUiMetadata(defaults.find((candidate) => candidate.id === category.id)?.ui);
			}
		}
	}
}
