import { sampleCurve } from '$lib/core/keyframes';
import { Utilities } from '$lib/core/Utilities';
import type { Style } from './Style.svelte.js';
import type { StylesData } from './StylesData.svelte.js';
import type { StyleKeyframe, StyleName } from './types.js';

/** Sélectionne uniquement les courbes propres à la portée éditée.
 * @param {Style} style Propriété de la couche.
 * @param {StylesData | undefined} styles Groupe portant les surcharges locales.
 * @param {number[]} clips Clips sélectionnés.
 * @returns {StyleKeyframe[][]} Courbes éditables, sans modifier les valeurs héritées.
 */
export function editableCurves(
	style: Style,
	styles: StylesData | undefined,
	clips: number[]
): StyleKeyframe[][] {
	if (style.valueType !== 'number' && style.valueType !== 'color') return [];
	if (!styles || !clips.length) return [style.keyframes];
	return clips.map((clip) => styles.overrideKeyframes[clip]?.[style.id as StyleName] ?? []);
}

export const GLOBAL_CLIP_STYLE_IDS = new Set<StyleName>([
	'overlay-enable',
	'overlay-zones',
	'overlay-color',
	'overlay-opacity',
	'background-overlay-mode',
	'background-overlay-fade-intensity',
	'background-overlay-fade-coverage',
	'background-overlay-fade-softness',
	'background-overlay-fade-curve',
	'background-overlay-fade-invert',
	'background-overlay-fade-position-x',
	'background-overlay-fade-position-y',
	'background-overlay-fade-width',
	'background-overlay-fade-height',
	'overlay-custom-css',
	'overlay-blur',
	'video-frame-enable',
	'video-frame-color',
	'video-frame-vertical-size',
	'video-frame-horizontal-size',
	'video-frame-radius',
	'video-frame-softness'
]);

export const styleLookupCache = new WeakMap<StylesData, Map<StyleName, Style>>();

/**
 * Lit le canal alpha d'une couleur CSS prise en charge par l'éditeur.
 * @param {string} color Couleur hexadécimale, RGB ou RGBA.
 * @returns {number} Alpha normalisé entre zéro et un.
 */
export function getCssColorAlpha(color: string): number {
	const normalized = color.trim();
	const rgba = normalized.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/i);
	if (rgba) return Utilities.clamp01(Number(rgba[1]));
	if (/^#[0-9a-f]{8}$/i.test(normalized)) return parseInt(normalized.slice(7, 9), 16) / 255;
	return 1;
}

/**
 * Interpole deux couleurs CSS vers une valeur RGBA.
 * @param {string} fromColor Couleur de départ.
 * @param {string} toColor Couleur d'arrivée.
 * @param {number} progress Progression normalisée.
 * @returns {string} Couleur interpolée, ou couleur cible à la fin du fondu.
 */
export function interpolateKeyframeColor(
	fromColor: string,
	toColor: string,
	progress: number
): string {
	if (progress <= 0) return fromColor;
	if (progress >= 1) return toColor;
	const from = Utilities.parseColorToRgb(fromColor);
	const to = Utilities.parseColorToRgb(toColor);
	const mix = (start: number, end: number) => start + (end - start) * progress;
	return `rgba(${Math.round(mix(from[0], to[0]))}, ${Math.round(mix(from[1], to[1]))}, ${Math.round(mix(from[2], to[2]))}, ${Number(mix(getCssColorAlpha(fromColor), getCssColorAlpha(toColor)).toFixed(3))})`;
}

/**
 * @param {Style} style Propriété. @param {StyleKeyframe[]} keyframes Courbe active.
 * @param {number} time Temps absolu. @param {Style['value']} fallback Valeur sans courbe.
 * @returns {Style['value']} Valeur échantillonnée.
 */
export function resolvePreviewKeyframeValue(
	style: Style,
	keyframes: StyleKeyframe[],
	time: number,
	fallback: Style['value']
): Style['value'] {
	return sampleCurve(
		keyframes,
		time,
		fallback,
		style.valueType === 'color' ? interpolateKeyframeColor : undefined
	);
}

/**
 * Collecte récursivement les temps d'un style et de ses sous-styles composites.
 * @param {Style} style Style racine à parcourir.
 * @returns {number[]} Temps trouvés en millisecondes.
 */
export function collectStyleKeyframeTimes(style: Style): number[] {
	const ownTimes = style.keyframes.map((keyframe) => keyframe.time);
	if (style.valueType !== 'composite' || !Array.isArray(style.value)) return ownTimes;
	const nestedTimes = (style.value as Style[]).flatMap(collectStyleKeyframeTimes);
	return [...ownTimes, ...nestedTimes];
}

/**
 * Vérifie si un style global peut être personnalisé pour un clip média.
 * @param {StyleName} styleId Identifiant du style à vérifier.
 * @returns {boolean} `true` lorsque l'identifiant désigne un style local au clip.
 */
export function isGlobalClipStyleId(styleId: StyleName): boolean {
	return GLOBAL_CLIP_STYLE_IDS.has(styleId);
}
