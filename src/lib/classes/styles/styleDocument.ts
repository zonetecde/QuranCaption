import { Category } from './Category.svelte';
import { StylesData } from './StylesData.svelte';
import type { Style } from './Style.svelte';
import type { StyleName, StyleKeyframe, StyleOverrideValue } from './types';
import { legacyCurve } from './styleRuntime';
import {
	loadStyleCategoryDefinitions,
	loadCompositeStyleDefinitions,
	loadCustomStyleCategoryDefinition
} from '$lib/services/styles/StyleDefinitionCatalog';
import {
	getTimedOverlayRangesFromStyles,
	normalizeTimedOverlayRanges
} from '$lib/services/styles/TimedOverlayRanges';
import { Utilities } from '$lib/core/Utilities';

type Data = Record<string, unknown>;
type Values = { values: Data; curves?: Record<string, StyleKeyframe[]> };
type OldProperty = { id: string; value: Style['value']; keyframes?: StyleKeyframe[] };
type Stored = Partial<Values> & {
	categories?: { styles: OldProperty[] }[];
	styles?: OldProperty[];
	overrides?: StylesData['overrides'];
	overrideKeyframes?: StylesData['overrideKeyframes'];
};

// Les identifiants persistants restent stables quand seul le libellé change.
const renamed: Readonly<Record<string, StyleName>> = {};

/** @param {string} id Identifiant sauvegardé. @returns {string} Identifiant actuel. */
function currentId(id: string): string {
	return Object.hasOwn(renamed, id) ? renamed[id] : id;
}

/** @param {Style[]} properties Propriétés directes. @returns {Values} Valeurs de base et courbes non vides. */
function collect(properties: Style[]): Values {
	const block: Values = { values: {} };
	for (const style of properties) {
		const id = style.id.startsWith('custom-text-composite-') ? 'custom-text-composite' : style.id;
		block.values[id] =
			style.valueType === 'composite' && Array.isArray(style.value)
				? collect(style.value as Style[])
				: style.value;
		if (style.keyframes.length) (block.curves ??= {})[id] = style.keyframes;
	}
	return block;
}

/** @param {StylesData[]} styles Cibles du document. @param {boolean} [preset] Exclure les données liées aux clips.
 * @returns {{styles:Data[]}} Instantané JSON indépendant de la session. */
export function saveStyles(styles: StylesData[], preset = false): { styles: Data[] } {
	return JSON.parse(
		JSON.stringify({
			styles: styles.map(({ target, categories, overrides, overrideKeyframes }) => ({
				target,
				...collect(categories.flatMap((c) => c.styles)),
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
 * @returns {Style['value']} Conserve les valeurs hors bornes sans modifier les contraintes d’édition.
 * Une évolution incompatible exige une conversion explicite avant la sauvegarde suivante. */
function checked(style: Style, value: unknown): Style['value'] {
	if (typeof value === 'number' && Number.isFinite(value) && typeof style.value === 'number')
		return value;
	if (typeof value === 'string' && typeof style.value === 'string') return value;
	if (typeof value === 'boolean' && typeof style.value === 'boolean') return value;
	if (style.valueType === 'time-ranges' && Array.isArray(value)) {
		const ranges = normalizeTimedOverlayRanges(value, false);
		if (ranges.length === value.length) return ranges;
	}
	if (
		typeof value === 'number' &&
		typeof style.value === 'string' &&
		style.options?.includes(String(value))
	)
		return String(value);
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
 * @param {number|undefined} fade Ancienne durée. @param {Style['value']} base Valeur de départ.
 * @returns {StyleKeyframe[]} Courbe contrôlée dans le repère du projet. */
function curve(
	style: Style,
	keys: StyleKeyframe[],
	fade: number | undefined,
	base: Style['value']
): StyleKeyframe[] {
	const ordered = keys
		.map(({ time, value }) => {
			if (!Number.isFinite(time)) throw new TypeError('Invalid keyframe time');
			return { time, value: checked(style, value) };
		})
		.sort((a, b) => a.time - b.time);
	return fade === undefined ? ordered : legacyCurve(style.id, ordered, base, fade);
}

/** @param {Stored} block Données anciennes ou compactes. @param {Style[]} styles Catalogue courant.
 * @param {number} fade Ancien fondu par défaut. @returns {void} */
function restore(block: Stored, styles: Style[], fade: number): void {
	const legacy = block.styles ?? block.categories?.flatMap((c) => c.styles) ?? [];
	const values = new Map<string, unknown>();
	const keys = new Map<string, StyleKeyframe[]>();
	for (const item of legacy) {
		const id = item.id.startsWith('custom-text-composite-')
			? 'custom-text-composite'
			: currentId(item.id);
		values.set(id, item.value);
		if (item.keyframes?.length) keys.set(id, item.keyframes);
	}
	for (const [id, value] of Object.entries(block.values ?? {})) values.set(currentId(id), value);
	for (const [id, frames] of Object.entries(block.curves ?? {})) keys.set(currentId(id), frames);
	if (!block.values) {
		if (!values.has('fit-text-to-box')) {
			values.set('fit-text-to-box', Number(values.get('max-height')) > 0);
			const height = keys.get('max-height');
			if (height)
				keys.set(
					'fit-text-to-box',
					height.map(({ time, value }) => ({ time, value: Number(value) > 0 }))
				);
		}
		for (const id of ['fade-in', 'fade-out'])
			if (!values.has(id)) values.set(id, block.styles ? fade : fade / 2);
		if (!values.has('riwayah') && values.get('mushaf-style') === 'Warsh') {
			values.set('riwayah', 'Warsh');
			values.set('mushaf-style', 'Uthmani');
			values.set('font-family', 'warsh10');
		}
	}
	for (const style of styles) {
		const id = style.id;
		const value = values.get(id);
		if (style.valueType === 'composite') {
			if (value && typeof value === 'object')
				restore(
					Array.isArray(value) ? { styles: value } : (value as Stored),
					style.value as Style[],
					fade
				);
			continue;
		}
		if (value !== undefined) style.value = checked(style, value);
		else if (!block.values && id.endsWith('time-ranges')) {
			const ranges = getTimedOverlayRangesFromStyles(
				legacy.filter((s) => s.id.startsWith(id.replace('time-ranges', '')))
			);
			if (ranges.length) style.value = ranges;
		}
		const frames = keys.get(id);
		if (frames?.length)
			style.keyframes = curve(style, frames, block.values ? undefined : fade, style.value);
	}
}

/** @param {Data} data Projet ou preset. @param {boolean} [preset] Ignorer les personnalisations locales.
 * @returns {{styles:StylesData[],duration:number}} Collections reconstruites depuis les définitions installées. */
export function readStyles(data: Data, preset = false): { styles: StylesData[]; duration: number } {
	const rows = (data.styles ?? []) as (Stored & { target: string })[];
	const global = rows.find((row) => row.target === 'global');
	const duration = Number(
		global?.values?.['fade-duration'] ??
			global?.categories?.flatMap((c) => c.styles).find((s) => s.id === 'fade-duration')?.value ??
			500
	);
	const styles = rows.map((row) => {
		if (typeof row.target !== 'string') throw new TypeError('Invalid style target');
		const target = new StylesData(
			row.target,
			loadStyleCategoryDefinitions(row.target === 'global' ? 'global' : 'subtitle')
		);
		for (const category of target.categories)
			if (category.getCompositeStyle())
				category.mergeCompositeStyles(loadCompositeStyleDefinitions());
		restore(
			row,
			target.categories.flatMap((c) => c.styles),
			duration
		);
		if (preset) return target;
		const legacyFit =
			!row.values && !row.categories?.some((c) => c.styles.some((s) => s.id === 'fit-text-to-box'));
		for (const [clip, props] of Object.entries(row.overrides ?? {})) {
			for (const [old, v] of Object.entries(props)) {
				const id = currentId(old) as StyleName;
				const definition = target.findStyle(id);
				if (!definition) continue;
				const local = (target.overrides[Number(clip)] ??= {});
				local[id] = checked(definition, v) as StyleOverrideValue;
				if (legacyFit && id === 'max-height' && !('fit-text-to-box' in props))
					local['fit-text-to-box'] = Number(v) > 0;
			}
		}
		for (const [clip, props] of Object.entries(row.overrideKeyframes ?? {})) {
			for (const [old, frames] of Object.entries(props)) {
				const id = currentId(old) as StyleName;
				const definition = target.findStyle(id);
				if (!definition || !frames?.length) continue;
				const base = target.overrides[Number(clip)]?.[id] ?? definition.value;
				const local = (target.overrideKeyframes[Number(clip)] ??= {});
				if (legacyFit && id === 'max-height' && !props['fit-text-to-box']) {
					local['fit-text-to-box'] = legacyCurve(
						'fit-text-to-box',
						frames.map(({ time, value }) => ({ time, value: Number(value) > 0 })),
						Number(base) > 0,
						duration
					);
				}
				local[id] = curve(definition, frames, row.values ? undefined : duration, base);
			}
		}
		return target;
	});
	return { styles, duration };
}

/** @param {Data} raw Catégorie sérialisée. @param {number} fade Fondu historique.
 * @param {boolean} [fresh] Nouvelle identité pour les copies. @returns {Category} Texte libre éditable. */
export function readText(raw: Data, fade: number, fresh = false): Category {
	const category = new Category(loadCustomStyleCategoryDefinition());
	category.mergeCompositeStyles(loadCompositeStyleDefinitions());
	restore(raw, category.styles, fade);
	category.id =
		!fresh && typeof raw.id === 'string' ? raw.id : 'custom-text-' + Utilities.randomId();
	category.getCompositeStyle()!.id =
		'custom-text-composite-' + category.id.slice('custom-text-'.length);
	return category;
}
