import type { ProjectKind } from '../project/Project';
import { Utilities } from '$lib/core/Utilities.js';
import {
	loadCustomStyleCategoryDefinition,
	loadStyleCategoryDefinitions
} from '$lib/services/styles/StyleDefinitionCatalog.js';
import { Category } from './Category.svelte.js';
import { StylesData } from './StylesData.svelte.js';
import { getNonArabicSubtitleCategories } from './styleRuntime.js';

/**
 * Applique le preset de mise en page initial d'un sous-titre selon l'orientation vidéo.
 * @param {StylesData} styles Styles du sous-titre à initialiser.
 * @param {'arabic' | 'translation'} target Type de sous-titre.
 * @param {boolean} portrait Indique si la vidéo est en portrait.
 * @param {ProjectKind} kind Nature du projet.
 * @returns {void}
 */
export function applySubtitleCreationLayout(
	styles: StylesData,
	target: 'arabic' | 'translation',
	portrait: boolean,
	kind: ProjectKind = 'recitation'
): void {
	styles.setStyle('font-size', target === 'arabic' ? (portrait ? 60 : 90) : portrait ? 40 : 60);
	if (kind === 'speech') {
		const original = target === 'arabic';
		styles.setStyle('vertical-position', original ? (portrait ? 260 : 231) : portrait ? 403 : 413);
		styles.setStyle('vertical-text-alignment', original ? 'bottom' : 'top');
		styles.setStyle('max-height', original ? (portrait ? 135 : 176) : portrait ? 140 : 179);
		styles.setStyle('outline-enable', true);
		styles.setStyle('text-outline', 5);
		return;
	}
	styles.setStyle('vertical-position', target === 'arabic' ? -70 : portrait ? 100 : 175);
	styles.setStyle('vertical-text-alignment', target === 'arabic' ? 'bottom' : 'top');
	if (target === 'translation') styles.setStyle('max-height', portrait ? 175 : 265);
	else if (portrait) styles.setStyle('max-height', 145);
}

/** Construit les collections et catégories de styles par défaut. */
export class VideoStyleFactory {
	/**
	 * Prépare les trois sélecteurs d'une langue parlée ou traduite.
	 * @param {string} language Cible du texte courant.
	 * @param {boolean} portrait Orientation de la scène.
	 * @returns {Promise<StylesData[]>} Collections indépendantes du paragraphe, du Coran et des citations.
	 */
	static async speechStyles(language: string, portrait: boolean): Promise<StylesData[]> {
		const definitions = await loadStyleCategoryDefinitions('subtitle');
		const original = language === 'arabic';
		return ['', '-quran', '-citation'].map((suffix) => {
			const styles = new StylesData(
				language + suffix,
				definitions.map((category) => new Category(category))
			);
			styles.setStyle(
				'font-family',
				original ? (suffix === '-quran' ? 'QPC2' : 'Scheherazade New') : 'Georgia'
			);
			if (original) styles.setStyle('line-height', 1.6);
			if (suffix === '-quran') {
				styles.setStyle('text-glow-enable', true);
				styles.setStyle('text-glow-color', '#ffffff');
				styles.setStyle('text-glow-blur', 50);
			}
			if (suffix === '-citation') styles.setStyle('text-color', '#f7ff8a');
			applySubtitleCreationLayout(styles, original ? 'arabic' : 'translation', portrait, 'speech');
			return styles;
		});
	}

	/**
	 * Construit les styles globaux et arabes d'un nouveau projet.
	 * @param {ProjectKind} kind Nature du projet.
	 * @returns {Promise<StylesData[]>} Collections initialisées avec leurs composites.
	 */
	static async createDefaultCollections(kind: ProjectKind = 'recitation'): Promise<StylesData[]> {
		const globalStyles = new StylesData('global', await loadStyleCategoryDefinitions('global'));
		await globalStyles.loadCompositeStyles();
		if (kind === 'speech') {
			globalStyles.setStyle('reciter-name-vertical-position', -425);
			globalStyles.setStyle('overlay-opacity', 0.86);
			globalStyles.setStyle('background-overlay-mode', 'fade-up');
			globalStyles.setStyle('background-overlay-fade-coverage', 0.96);
			globalStyles.setStyle('background-overlay-fade-softness', 0.43);
			return [globalStyles, ...(await this.speechStyles('arabic', false))];
		}
		const arabicStyles = new StylesData('arabic', await loadStyleCategoryDefinitions('subtitle'));
		arabicStyles.setStyle('font-family', 'QPC2');
		arabicStyles.setStyle('line-height', 1.6);
		arabicStyles.setStyle('font-size', 90);
		arabicStyles.setStyle('vertical-position', -110);
		return [globalStyles, arabicStyles];
	}

	/**
	 * Construit les styles par défaut d'une édition de traduction.
	 * @param {string} edition Identifiant de l'édition.
	 * @param {boolean} portrait Indique si le projet utilise une résolution portrait.
	 * @returns {Promise<StylesData>} Collection prête à être ajoutée.
	 */
	static async createTranslationStyles(edition: string, portrait = false): Promise<StylesData> {
		const definitions = getNonArabicSubtitleCategories(
			await loadStyleCategoryDefinitions('subtitle')
		);
		const styles = new StylesData(
			edition,
			definitions.map((category) => new Category(category))
		);
		styles.setStyle('font-family', 'Georgia');
		applySubtitleCreationLayout(styles, 'translation', portrait);
		return styles;
	}

	/**
	 * Construit une catégorie personnalisée avec des identifiants uniques.
	 * @param {'text' | 'image'} type Nature de la catégorie.
	 * @returns {Promise<Category>} Catégorie prête à être ajoutée.
	 */
	static async createCustomCategory(type: 'text' | 'image'): Promise<Category> {
		const category = new Category(await loadCustomStyleCategoryDefinition(type));
		const suffix = Utilities.randomId();
		category.id += '-' + suffix;
		if (type === 'text') {
			category.getStyle('custom-text-composite')!.id += '-' + suffix;
			await category.loadCompositeStyle();
		}
		return category;
	}
}
