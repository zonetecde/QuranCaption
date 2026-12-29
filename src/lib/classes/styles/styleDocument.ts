import { validAnimation } from './definitions/animations';
import { Category } from './Category.svelte';
import { StylesData } from './StylesData.svelte';
import type { Style } from './Style.svelte';
import { keyframeModes } from '$lib/core/keyframes';
import type { StyleName, StyleKeyframe, StyleOverrideValue } from './types';
import {
	loadStyleCategoryDefinitions,
	loadCustomStyleCategoryDefinition
} from '$lib/services/styles/StyleDefinitionCatalog';
import { normalizeTimedOverlayRanges } from '$lib/services/styles/TimedOverlayRanges';
import { Utilities } from '$lib/core/Utilities';

type Data = Record<string, unknown>;
type Values = {
	effects?: Record<string, NonNullable<Style['quickPreset']>>;
	values: Data;
	curves?: Record<string, StyleKeyframe[]>;
};
type Stored = Values & {
	quickPresets?: StylesData['quickPresets'];
	overrides?: StylesData['overrides'];
	overrideKeyframes?: StylesData['overrideKeyframes'];
};

/** @param {Style[]} properties Propriétés directes. @returns {Values} Valeurs de base et courbes non vides. */
function collect(properties: Style[]): Values {
	const block: Values = { values: {} };
	for (const style of properties) {
		if (style.valueType === 'animation' && style.value === '') continue;
		const id = style.id.startsWith('custom-text-composite-') ? 'custom-text-composite' : style.id;
		block.values[id] =
			style.valueType === 'composite' && Array.isArray(style.value)
				? collect(style.value as Style[])
				: style.value;
		if (style.quickPreset) (block.effects ??= {})[id] = style.quickPreset;
		if (style.keyframes.length) (block.curves ??= {})[id] = style.keyframes;
	}
	return block;
}

/** @param {StylesData[]} styles Cibles du document. @param {boolean} [preset] Exclure les données liées aux clips.
 * @returns {{styles:Data[]}} Instantané JSON indépendant de la session. */
export function saveStyles(styles: StylesData[], preset = false): { styles: Data[] } {
	return JSON.parse(
		JSON.stringify({
			styles: styles.map(({ target, categories, overrides, quickPresets, overrideKeyframes }) => ({
				target,
				...collect(
					categories
						.flatMap((c) => c.styles)
						.filter((s) => !preset || (s.id !== 'riwayah' && s.id !== 'text-direction'))
				),
				...(!preset && Object.keys(quickPresets).length ? { quickPresets } : {}),
				...(!preset && Object.keys(overrides).length ? { overrides } : {}),
				...(!preset && Object.keys(overrideKeyframes).length ? { overrideKeyframes } : {})
			}))
		})
	);
}

/** @param {Category} category Texte libre. @returns {Data} Données indépendantes du modèle. */
export function saveText(category: Category): Data {
	return JSON.parse(JSON.stringify({ id: category.id, ...collect(category.styles) }));
}

/** @param {Style} style Définition actuelle. @param {unknown} value Valeur enregistrée.
 * @returns {Style['value']} Conserve les valeurs hors bornes sans modifier les contraintes d’édition. */
function checked(style: Style, value: unknown): Style['value'] {
	if (typeof value === 'number' && Number.isFinite(value) && typeof style.value === 'number')
		return value;
	if (
		typeof value === 'string' &&
		typeof style.value === 'string' &&
		(style.valueType !== 'animation' || validAnimation(style.id, value))
	)
		return value;
	if (typeof value === 'boolean' && typeof style.value === 'boolean') return value;
	if (style.valueType === 'time-ranges' && Array.isArray(value)) {
		const ranges = normalizeTimedOverlayRanges(value, false);
		if (ranges.length === value.length) return ranges;
	}
	if (
		style.valueType === 'dimension' &&
		value &&
		typeof value === 'object' &&
		'width' in value &&
		'height' in value &&
		typeof value.width === 'number' &&
		typeof value.height === 'number'
	)
		return { width: value.width, height: value.height };
	throw new TypeError('Invalid style value: ' + style.id);
}

/** @param {Style} style Propriété courante. @param {StyleKeyframe[]} keys Courbe lue.
 * @returns {StyleKeyframe[]} Courbe dans le repère du projet. */
function curve(style: Style, keys: StyleKeyframe[]): StyleKeyframe[] {
	let previous = -Infinity;
	return keys.map(({ time, value, easing }, index) => {
		if (!Number.isFinite(time) || time <= previous) throw new TypeError('Invalid keyframe time');
		previous = time;
		const key = { time, value: checked(style, value) };
		return !index && easing && keyframeModes.includes(easing) ? { ...key, easing } : key;
	});
}

/** @param {Values} block Valeurs du document. @param {Style[]} styles Catalogue courant.
 * @returns {void} Applique les valeurs aux propriétés connues. */
function restore(block: Values, styles: Style[]): void {
	const { values, curves } = block;
	if (!values || typeof values !== 'object' || Array.isArray(values))
		throw new TypeError('Invalid style values');
	for (const style of styles) {
		const value = values[style.id];
		if (value !== undefined) {
			if (style.valueType === 'composite') restore(value as Values, style.value as Style[]);
			else style.value = checked(style, value);
		}
		style.quickPreset = block.effects?.[style.id];
		const frames = curves?.[style.id];
		if (frames !== undefined) style.keyframes = curve(style, frames);
	}
}

/** @param {Data} data Projet ou preset. @param {boolean} [preset] Ignorer les personnalisations locales.
 * @returns {StylesData[]} Collections reconstruites depuis les définitions installées. */
export function readStyles(data: Data, preset = false): StylesData[] {
	const rows = data.styles as (Stored & { target: string })[];
	return rows.map((row) => {
		if (typeof row.target !== 'string') throw new TypeError('Invalid style target');
		const target = new StylesData(
			row.target,
			loadStyleCategoryDefinitions(row.target === 'global' ? 'global' : 'subtitle')
		);
		restore(
			row,
			target.categories.flatMap((c) => c.styles)
		);
		// Avant le réglage indépendant, la marge de chaque côté valait la moitié de la hauteur.
		const pad = 'line-background-padding';
		const height = 'line-background-height';
		const legacy = row.values[pad] === undefined && typeof row.values[height] === 'number';
		if (legacy) {
			const bar = target.findStyle(height);
			const padding = target.findStyle(pad);
			if (bar && padding) {
				padding.value = Number(bar.value) / 2;
				padding.keyframes = bar.keyframes.map(({ time, value }) => ({
					time,
					value: Number(value) / 2
				}));
			}
		}
		// Les anciennes traductions avaient une couleur indépendante, même si elle restait blanche.
		const link = 'verse-number-use-translation-color';
		if (
			row.values[link] === undefined &&
			!['global', 'arabic', 'arabic-quran', 'arabic-citation'].includes(row.target)
		) {
			const style = target.findStyle(link);
			if (style) style.value = false;
		}
		if (preset) return target;
		if (row.quickPresets) target.quickPresets = row.quickPresets;
		for (const [clip, props] of Object.entries(row.overrides ?? {})) {
			for (const [name, v] of Object.entries(props)) {
				const id = name as StyleName;
				const definition = target.findStyle(id);
				if (!definition) continue;
				const local = (target.overrides[Number(clip)] ??= {});
				local[id] = checked(definition, v) as StyleOverrideValue;
				if (legacy && id === height && props[pad] === undefined) local[pad] = Number(v) / 2;
			}
		}
		for (const [clip, props] of Object.entries(row.overrideKeyframes ?? {})) {
			for (const [name, frames] of Object.entries(props)) {
				const id = name as StyleName;
				const definition = target.findStyle(id);
				if (!definition || !frames?.length) continue;
				const local = (target.overrideKeyframes[Number(clip)] ??= {});
				local[id] = curve(definition, frames);
				if (legacy && id === height && !props[pad])
					local[pad] = frames.map(({ time, value }) => ({ time, value: Number(value) / 2 }));
			}
		}
		return target;
	});
}

/** @param {Data} raw Catégorie sérialisée.
 * @param {boolean} [fresh] Nouvelle identité pour les copies. @returns {Category} Texte libre éditable. */
export function readText(raw: Data, fresh = false): Category {
	const category = new Category(loadCustomStyleCategoryDefinition());
	restore(raw as Values, category.styles);
	category.id =
		!fresh && typeof raw.id === 'string' ? raw.id : 'custom-text-' + Utilities.randomId();
	category.getCompositeStyle()!.id =
		'custom-text-composite-' + category.id.slice('custom-text-'.length);
	return category;
}
