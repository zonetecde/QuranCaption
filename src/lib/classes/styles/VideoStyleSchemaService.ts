import type { ProjectContent } from '../project/ProjectContent.svelte.js';
import {
	ensureCustomStyleSchema,
	getCustomStyleClips
} from '$lib/services/styles/ProjectStyleContentService';
import {
	loadCompositeStyleDefinitions,
	loadCustomStyleCategoryDefinition,
	loadStyleCategoryDefinitions,
	type RawCategoryDefinition,
	type RawStyleDefinition
} from '$lib/services/styles/StyleDefinitionCatalog';
import { getTimedOverlayRangesFromStyles } from '$lib/services/styles/TimedOverlayRanges';
import { Category } from './Category.svelte.js';
import { Style } from './Style.svelte.js';
import { StylesData } from './StylesData.svelte.js';

import { ensureOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';

export type StyleSchema = {
	globalDefaults: RawCategoryDefinition[];
	subtitleDefaults: RawCategoryDefinition[];
	customTextDefaults?: RawCategoryDefinition;
	compositeDefaults: RawStyleDefinition[];
};

/** Maintient les styles persistés compatibles avec le catalogue courant. */
export class VideoStyleSchemaService {
	/**
	 * Charge les définitions sans toucher aux données du projet.
	 * @param {boolean} includeCustom Inclure le catalogue des clips personnalisés.
	 * @returns {Promise<StyleSchema>} Catalogues prêts à fusionner.
	 */
	static async load(includeCustom = true): Promise<StyleSchema> {
		const [globalDefaults, subtitleDefaults, customTextDefaults, compositeDefaults] =
			await Promise.all([
				loadStyleCategoryDefinitions('global'),
				loadStyleCategoryDefinitions('subtitle'),
				includeCustom ? loadCustomStyleCategoryDefinition('text') : undefined,
				loadCompositeStyleDefinitions()
			]);
		return { globalDefaults, subtitleDefaults, customTextDefaults, compositeDefaults };
	}

	/**
	 * Ajoute les styles manquants sans écraser les valeurs d'un projet existant.
	 * @param {StyleSchema} schema Définitions chargées.
	 * @param {StylesData[]} styles Collections de styles à migrer.
	 * @param {ProjectContent | undefined} projectContent Contenu dont les styles personnalisés doivent être migrés.
	 * @returns {boolean} `true` lorsqu'au moins une donnée a changé.
	 */
	static ensureUpToDate(
		schema: StyleSchema,
		styles: StylesData[],
		projectContent?: ProjectContent
	): boolean {
		const { globalDefaults, subtitleDefaults, customTextDefaults, compositeDefaults } = schema;
		let hasChanges = false;
		const arabicStyles = styles.find((stylesData) => stylesData.target === 'arabic');
		const hadRiwayah = Boolean(arabicStyles?.findStyle('riwayah'));
		const legacyMushaf = arabicStyles?.findStyle('mushaf-style')?.value;

		hasChanges = this.mergeMissingStylesForTarget(styles, 'global', globalDefaults) || hasChanges;
		const duration = Number(
			styles.find((s) => s.target === 'global')?.findStyle('fade-duration')?.value ?? 500
		);
		for (const target of styles) {
			if (target.target === 'global') continue;
			const missingFit = !target.findStyle('fit-text-to-box');
			const missingFades = (['fade-in', 'fade-out'] as const).filter((id) => !target.findStyle(id));
			hasChanges =
				this.mergeMissingStylesForTarget(styles, target.target, subtitleDefaults) || hasChanges;
			for (const id of missingFades) target.setStyle(id, duration / 2);
			if (missingFit) {
				target.setStyle('fit-text-to-box', Number(target.findStyle('max-height')?.value) > 0);
				for (const values of Object.values(target.overrides)) {
					if (values['max-height'] !== undefined)
						values['fit-text-to-box'] = Number(values['max-height']) > 0;
				}
				const height = target.findStyle('max-height');
				const fit = target.findStyle('fit-text-to-box');
				if (height && fit)
					fit.keyframes = height.keyframes.map(({ time, value }) => ({
						time,
						value: Number(value) > 0
					}));
				for (const keys of Object.values(target.overrideKeyframes)) {
					if (keys['max-height'])
						keys['fit-text-to-box'] = keys['max-height'].map(({ time, value }) => ({
							time,
							value: Number(value) > 0
						}));
				}
			}
		}

		if (!hadRiwayah && legacyMushaf === 'Warsh' && arabicStyles) {
			arabicStyles.setStyle('riwayah', 'Warsh');
			arabicStyles.setStyle('mushaf-style', 'Uthmani');
			arabicStyles.setStyle('font-family', 'warsh10');
			hasChanges = true;
		}

		for (const stylesData of styles) {
			for (const category of stylesData.categories) {
				hasChanges = category.mergeCompositeStyles(compositeDefaults) || hasChanges;
			}
		}

		if (!projectContent || !customTextDefaults) return hasChanges;
		hasChanges = ensureOverlayLayerOrder(projectContent) || hasChanges;
		hasChanges =
			ensureCustomStyleSchema(
				projectContent,
				{
					...customTextDefaults,
					styles: customTextDefaults.styles?.map((style) =>
						style.id === 'fade-in' || style.id === 'fade-out'
							? { ...style, value: duration }
							: style
					)
				},
				compositeDefaults,
				(definition) => new Style(definition)
			) || hasChanges;
		for (const clip of getCustomStyleClips(projectContent)) {
			if (clip.category)
				hasChanges = clip.category.mergeCompositeStyles(compositeDefaults) || hasChanges;
		}
		return hasChanges;
	}

	/**
	 * Fusionne les catégories et styles par défaut absents d'une cible.
	 * @param {StylesData[]} styles Collections de styles à modifier.
	 * @param {string} target Identifiant de la cible à compléter.
	 * @param {RawCategoryDefinition[]} defaultCategories Définitions de référence.
	 * @returns {boolean} `true` lorsqu'au moins une valeur a été ajoutée ou actualisée.
	 */
	static mergeMissingStylesForTarget(
		styles: StylesData[],
		target: string,
		defaultCategories: RawCategoryDefinition[]
	): boolean {
		const targetStyles = styles.find((candidate) => candidate.target === target);
		if (!targetStyles) {
			styles.push(
				new StylesData(
					target,
					defaultCategories.map((category) => new Category(category))
				)
			);
			return true;
		}

		let hasChanges = false;
		for (const defaultCategory of defaultCategories) {
			const targetCategory = targetStyles.categories.find(
				(category) => category.id === defaultCategory.id
			);
			if (!targetCategory) {
				targetStyles.categories.push(new Category(defaultCategory));
				hasChanges = true;
				continue;
			}
			targetCategory.setUiMetadata(defaultCategory.ui);
			hasChanges = this.mergeMissingStyles(targetCategory, defaultCategory) || hasChanges;
		}
		return hasChanges;
	}

	/**
	 * Complète une catégorie existante et rafraîchit les options de ses listes.
	 * @param {Category} targetCategory Catégorie persistée à compléter.
	 * @param {RawCategoryDefinition} defaultCategory Définition de référence.
	 * @returns {boolean} `true` lorsqu'une valeur a changé.
	 */
	private static mergeMissingStyles(
		targetCategory: Category,
		defaultCategory: RawCategoryDefinition
	): boolean {
		let hasChanges = false;
		for (const defaultStyle of defaultCategory.styles || []) {
			const existingStyle = targetCategory.styles.find((style) => style.id === defaultStyle.id);
			if (!existingStyle) {
				const migratedRanges = defaultStyle.id.endsWith('time-ranges')
					? getTimedOverlayRangesFromStyles(targetCategory.styles)
					: [];
				targetCategory.styles.push(
					new Style({
						...defaultStyle,
						value: migratedRanges.length ? migratedRanges : defaultStyle.value
					})
				);
				hasChanges = true;
				continue;
			}
			if (
				(defaultStyle.id === 'letter-spacing' || defaultStyle.id === 'word-spacing') &&
				existingStyle.valueMin !== defaultStyle.valueMin
			) {
				existingStyle.valueMin = defaultStyle.valueMin;
				hasChanges = true;
			}
			if (
				(defaultStyle.id === 'text-outline' || defaultStyle.id === 'surah-size') &&
				existingStyle.valueMax !== defaultStyle.valueMax
			) {
				existingStyle.valueMax = defaultStyle.valueMax;
				hasChanges = true;
			}
			if (
				defaultStyle.valueType === 'select' &&
				Array.isArray(defaultStyle.options) &&
				Array.isArray(existingStyle.options) &&
				(existingStyle.options.length !== defaultStyle.options.length ||
					existingStyle.options.some((option, index) => option !== defaultStyle.options![index]))
			) {
				existingStyle.options = [...defaultStyle.options];
				hasChanges = true;
			}
		}
		return hasChanges;
	}
}
