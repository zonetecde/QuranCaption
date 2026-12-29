import type { ProjectKind } from '../project/Project';
import { readText } from './styleDocument';
import { loadStyleCategoryDefinitions } from '$lib/services/styles/StyleDefinitionCatalog.js';
import { Category } from './Category.svelte.js';
import { StylesData } from './StylesData.svelte.js';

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
	const fade = JSON.stringify({ variant: 0, duration: 750 });
	styles.setStyle('animation-0', fade);
	styles.setStyle('animation-1', fade);
	const layout = subtitleLayout(target, portrait, kind);
	for (const [id, value] of Object.entries(layout))
		styles.setStyle(id as keyof typeof layout, value);
	if (kind === 'speech') {
		styles.setStyle('outline-enable', true);
		styles.setStyle('text-outline', 5);
	}
}

/** @param {'arabic'|'translation'} target Rôle. @param {boolean} portrait Orientation.
 * @param {ProjectKind} kind Nature du projet. @returns {object} Disposition de création et de réinitialisation. */
export function subtitleLayout(
	target: 'arabic' | 'translation',
	portrait: boolean,
	kind: ProjectKind
) {
	const original = target === 'arabic';
	const speech = kind === 'speech';
	return {
		'fit-text-to-box': original && (speech || portrait),
		'font-size': original ? (portrait ? 60 : 90) : portrait ? 40 : 60,
		'vertical-position': speech
			? original
				? portrait
					? 260
					: 231
				: portrait
					? 403
					: 413
			: original
				? -70
				: portrait
					? 100
					: 175,
		'vertical-text-alignment': original ? 'bottom' : 'top',
		'max-height': speech
			? original
				? portrait
					? 135
					: 176
				: portrait
					? 140
					: 179
			: original
				? portrait
					? 145
					: 0
				: portrait
					? 175
					: 265
	};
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
				if (!original) styles.setStyle('show-decorative-brackets', true);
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
		applySubtitleCreationLayout(arabicStyles, 'arabic', false);
		return [globalStyles, arabicStyles];
	}

	/**
	 * Construit les styles par défaut d'une édition de traduction.
	 * @param {string} edition Identifiant de l'édition.
	 * @param {boolean} portrait Indique si le projet utilise une résolution portrait.
	 * @returns {Promise<StylesData>} Collection prête à être ajoutée.
	 */
	static async createTranslationStyles(edition: string, portrait = false): Promise<StylesData> {
		const definitions = await loadStyleCategoryDefinitions('subtitle');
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
	 * @returns {Category} Catégorie prête à être ajoutée.
	 */
	static createCustomCategory(): Category {
		return readText({ values: {} }, true);
	}
}
