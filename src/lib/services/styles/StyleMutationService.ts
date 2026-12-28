import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { adaptSharedTimings } from '../segmentation/quality';
import { editDocument, projectOf } from '$lib/editor/session/projectSession';
import type {
	Style,
	StyleName,
	StyleOverrideValue,
	StylesData,
	VideoStyle
} from '$lib/classes/styles';
import type { DimensionValue } from '$lib/classes/styles/types';
import {
	getRiwayahFontFamily,
	getRiwayahForFontFamily,
	isNonHafsRiwayah
} from '../quran/RiwayahProvider';
import { normalizeTimedOverlayRanges } from './TimedOverlayRanges';

export type StyleMutationResult = {
	refreshPreview: boolean;
};

type StyleMutationOptions = {
	videoStyle: VideoStyle;
	style: Style;
	target?: string;
	clipIds: number[];
	time?: number;
	value: unknown;
	applyBaseValue: (value: Style['value']) => void;
};

const PREVIEW_LAYOUT_STYLE_IDS = new Set([
	'max-height',
	'max-line',
	'font-size',
	'word-spacing',
	'font-family'
]);

/**
 * Normalise une valeur de dimensions issue d'un style.
 * @param {unknown} value Valeur à normaliser.
 * @returns {DimensionValue} Dimensions exploitables par le contrôle et le modèle.
 */
export function asDimensionValue(value: unknown): DimensionValue {
	if (
		typeof value === 'object' &&
		value !== null &&
		'width' in value &&
		'height' in value &&
		typeof (value as DimensionValue).width === 'number' &&
		typeof (value as DimensionValue).height === 'number'
	) {
		return value as DimensionValue;
	}
	return { width: 1920, height: 1080 };
}

/**
 * Normalise une valeur selon le type déclaré par sa définition de style.
 * @param {Style} style Style portant le type attendu.
 * @param {unknown} value Valeur brute issue d'un contrôle.
 * @returns {Style['value']} Valeur compatible avec le modèle.
 */
export function coerceStyleValue(style: Style, value: unknown): Style['value'] {
	if (style.valueType === 'number') return Number(value);
	if (style.valueType === 'boolean') return Boolean(value);
	if (style.valueType === 'dimension') return asDimensionValue(value);
	if (style.valueType === 'time-ranges') return normalizeTimedOverlayRanges(value);
	return value as Style['value'];
}

/**
 * Applique une mutation utilisateur avec sa portée, ses invariants et une transaction d'historique.
 * @param {StyleMutationOptions} options Contexte complet de la mutation.
 * @returns {StyleMutationResult} Effets UI que l'adapter appelant doit déclencher.
 */
export function applyStyleMutation(options: StyleMutationOptions): StyleMutationResult {
	return editDocument(options.videoStyle, 'set style value', () => mutateStyle(options));
}

/**
 * Applique les règles métier uniquement à la collection demandée.
 * @param {StyleMutationOptions} options Cible de la mutation.
 * @returns {StyleMutationResult} Effets à publier par l'éditeur de la collection.
 */
function mutateStyle(options: StyleMutationOptions): StyleMutationResult {
	if (options.clipIds.length > 1) {
		const result = { refreshPreview: false };
		for (const id of options.clipIds) {
			const one = mutateStyle({ ...options, clipIds: [id] });
			result.refreshPreview ||= one.refreshPreview;
		}
		return result;
	}
	const value = coerceStyleValue(options.style, options.value);
	const styles = options.target ? options.videoStyle.getStylesOfTarget(options.target) : undefined;
	const isManagedStyle = styles?.findStyle(options.style.id as StyleName) === options.style;
	const keyframeTimes = isManagedStyle
		? styles.getKeyframeTimes(options.style.id as StyleName, options.clipIds)
		: options.style.keyframes.map((keyframe) => keyframe.time);
	if (options.time !== undefined && keyframeTimes.length > 0) {
		if (isManagedStyle) {
			styles.setKeyframe(options.style.id as StyleName, options.time, value, options.clipIds);
		} else options.style.setKeyframe(options.time, value);
		return {
			refreshPreview: true
		};
	}
	const result = applyArabicStyleInvariants(options, value);
	if (!result.handled) applyScopedValue(options, value);

	return {
		refreshPreview:
			result.refreshPreview || PREVIEW_LAYOUT_STYLE_IDS.has(options.style.id as StyleName)
	};
}

/**
 * Applique la valeur à la sélection locale ou à la valeur de base.
 * @param {StyleMutationOptions} options Contexte de mutation.
 * @param {Style['value']} value Valeur normalisée.
 * @returns {void}
 */
function applyScopedValue(options: StyleMutationOptions, value: Style['value']): void {
	const isPrimitive =
		typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
	const isTimedOverlayRanges = options.style.valueType === 'time-ranges' && Array.isArray(value);
	if (options.target && options.clipIds.length > 0 && (isPrimitive || isTimedOverlayRanges)) {
		options.videoStyle
			.getStylesOfTarget(options.target)
			.setStyleForClips(
				options.clipIds,
				options.style.id as StyleName,
				value as StyleOverrideValue
			);
		return;
	}
	options.applyBaseValue(value);
}

/**
 * @param {StylesData} styles Styles arabes du calque.
 * @param {string} font Police proposée.
 * @returns {{mushaf: string | undefined, riwayah: string | null}} Changements associés au choix global de police.
 */
export function arabicFontSettings(styles: StylesData, font: string) {
	const riwayah = getRiwayahForFontFamily(font);
	const lifta = styles.findStyle('font-family')?.value === 'Lifta Black';
	const tajweed = styles.findStyle('mushaf-style')?.value === 'Tajweed';
	let mushaf: string | undefined;
	if (font === 'Lifta Black') mushaf = 'Minimal Quran';
	else if (font === 'IndoPak') mushaf = 'Indopak';
	else if (lifta || (!riwayah && tajweed && font !== 'QPC2')) mushaf = 'Uthmani';
	return { mushaf, riwayah };
}

/**
 * Maintient la cohérence entre le mushaf et la police arabe.
 * @param {StyleMutationOptions} options Contexte de mutation.
 * @param {Style['value']} value Valeur normalisée.
 * @returns {{handled: boolean; refreshPreview: boolean}} Résultat de l'invariant.
 */
function applyArabicStyleInvariants(
	options: StyleMutationOptions,
	value: Style['value']
): { handled: boolean; refreshPreview: boolean } {
	if (
		(options.target !== 'arabic' && options.target !== 'arabic-quran') ||
		typeof value !== 'string'
	) {
		return { handled: false, refreshPreview: false };
	}

	const arabicStyles = options.videoStyle.getStylesOfTarget(options.target);
	const lifta = arabicStyles.findStyle('font-family')?.value === 'Lifta Black';
	if (options.style.id === 'riwayah') {
		const project = projectOf(options.videoStyle);
		if (options.target === 'arabic' && project?.kind === 'recitation') {
			for (const clip of project.content.timeline.getRecitationTrack().clips) {
				if (!(clip instanceof SubtitleClip) || !clip.alignmentMetadata?.words.length) continue;
				if (
					options.clipIds.length
						? !options.clipIds.includes(clip.id)
						: arabicStyles.overrides[clip.id]?.riwayah != null
				)
					continue;
				adaptSharedTimings(
					clip,
					arabicStyles.getEffectiveValue('riwayah', clip.id, clip.startTime),
					value
				);
			}
		}
		if (options.clipIds.length > 0) {
			arabicStyles.setStyleForClips(options.clipIds, 'riwayah', value);
			for (const clipId of options.clipIds) {
				const mushaf = String(arabicStyles.getEffectiveValue('mushaf-style', clipId) ?? 'Uthmani');
				const font = isNonHafsRiwayah(value)
					? getRiwayahFontFamily(value)
					: mushaf === 'Indopak'
						? 'IndoPak'
						: 'QPC2';
				arabicStyles.setStyleForClips([clipId], 'font-family', font);
			}
			return { handled: true, refreshPreview: true };
		}
		arabicStyles.setStyle('riwayah', value);
		if (lifta) arabicStyles.setStyle('mushaf-style', 'Uthmani');
		const mushaf = String(arabicStyles.findStyle('mushaf-style')?.value ?? 'Uthmani');
		const font = isNonHafsRiwayah(value)
			? getRiwayahFontFamily(value)
			: mushaf === 'Indopak'
				? 'IndoPak'
				: 'QPC2';
		arabicStyles.setStyle('font-family', font);
		return { handled: true, refreshPreview: true };
	}

	if (options.style.id === 'mushaf-style') {
		if (lifta) return { handled: true, refreshPreview: false };
		arabicStyles.setStyle('mushaf-style', value);
		const riwayah = arabicStyles.findStyle('riwayah')?.value;
		const font = isNonHafsRiwayah(riwayah)
			? getRiwayahFontFamily(riwayah)
			: value === 'Indopak'
				? 'IndoPak'
				: value === 'Tajweed'
					? 'QPC2'
					: 'Hafs';
		arabicStyles.setStyle('font-family', font);
		return { handled: true, refreshPreview: true };
	}

	if (options.style.id === 'font-family') {
		if (
			value === 'Lifta Black' &&
			arabicStyles.getEffectiveValue('riwayah', options.clipIds[0]) !== 'Hafs'
		)
			return { handled: true, refreshPreview: false };
		if (!options.clipIds.length) {
			const { mushaf, riwayah } = arabicFontSettings(arabicStyles, value);
			if (mushaf) arabicStyles.setStyle('mushaf-style', mushaf);
			if (riwayah) arabicStyles.setStyle('riwayah', riwayah);
		}
	}

	return { handled: false, refreshPreview: false };
}
