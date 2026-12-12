import { CustomImageClip } from '$lib/classes/Clip.svelte';
import {
	CustomTextClip,
	type PredefinedSubtitleClip,
	SilenceClip,
	type Style,
	SubtitleClip,
	VerseRange
} from '$lib/classes';
import type { StyleName } from '$lib/classes/videoStyles/types';
import { Quran } from '$lib/classes/Quran';
import RecitersManager from '$lib/classes/Reciter';
import { globalState } from '$lib/runes/main.svelte';
import { getOverlayLayerZIndex } from '$lib/services/OverlayLayerService';
import { getTimedOverlayRanges } from '$lib/services/TimedOverlayRanges';
import { getDisplayedVerseNumber } from '$lib/services/VerseNumberTimeline';
import { getChineseSurahTranslationLanguage } from '$lib/services/ChineseTranslationHelper';
import { SvelteMap } from 'svelte/reactivity';

const nameCodes: Record<string, string> = {
	English: 'en',
	Spanish: 'es',
	French: 'fr',
	Bengali: 'bn',
	ChineseSimplified: 'zh',
	ChineseTraditional: 'zh_hant'
};
const names = new SvelteMap<string, string[]>();
const requested = new Set<string>();

/**
 * Charge la langue d’une balise du titre, à la demande comme SurahName.svelte.
 * @param {number} surah Sourate active.
 * @param {string} language Code de langue du catalogue.
 * @returns {string} Nom traduit ou nom anglais de repli.
 */
function translatedName(surah: number, language: string): string {
	const code = language.toLowerCase().replace('-', '_');
	if (!Object.values(nameCodes).includes(code)) return '';
	if (!requested.has(code)) {
		requested.add(code);
		void fetch('/translations/surahNames/' + code + '.json')
			.then((response) => response.json())
			.then((data) => {
				if (Array.isArray(data)) names.set(code, data);
			})
			.catch(() => requested.delete(code));
	}
	return names.get(code)?.[surah - 1] || Quran.surahs[surah - 1]?.translation || '';
}

type Decoration = {
	id: string;
	z: number;
	styles: Record<string, unknown>;
	runs: { text: string; font?: string }[];
	ranges?: number[][];
};

/**
 * Résout les sous-styles sans lire le curseur de la prévisualisation.
 * @param {Style | undefined} style Composite du projet.
 * @param {number} time Temps absolu en millisecondes.
 * @returns {Record<string, unknown>} Valeurs effectives du composite.
 */
function composite(style: Style | undefined, time: number): Record<string, unknown> {
	const values: Record<string, unknown> = {
		'line-height': 1.5,
		'horizontal-text-alignment': 'center'
	};
	if (Array.isArray(style?.value)) {
		for (const child of style.value as Style[]) values[child.id] = child.getValueAt(time);
	}
	return values;
}

/**
 * Regroupe les parties contiguës du même verset et leurs silences, comme VerseNumber.svelte.
 * @param {number} time Temps absolu en millisecondes.
 * @returns {{surah:number,verse:number|string,ranges:number[][]} | undefined} Numéro et plage du fondu.
 */
function verseRange(time: number) {
	const track = globalState.getSubtitleTrack;
	const clips = track.clips;
	const current = track.getCurrentClip(time);
	if (!current) return;
	const index = clips.indexOf(current);
	let pivot = index;
	while (clips[pivot] instanceof SilenceClip) pivot--;
	const anchor = clips[pivot];
	if (!(anchor instanceof SubtitleClip) || anchor.surah <= 0 || anchor.verse <= 0) return;
	const verse = getDisplayedVerseNumber(anchor, time);
	if (verse === '') return;
	const ranges = [[anchor.startTime, anchor.endTime]];
	for (const direction of [-1, 1]) {
		for (let i = pivot + direction; clips[i]; i += direction) {
			const candidate = clips[i];
			const previous = clips[i - direction];
			const gap =
				direction > 0
					? candidate.startTime - previous.endTime
					: previous.startTime - candidate.endTime;
			if (gap > 1) break;
			if (candidate instanceof SilenceClip) continue;
			if (
				!(candidate instanceof SubtitleClip) ||
				candidate.surah !== anchor.surah ||
				getDisplayedVerseNumber(candidate, time) !== verse
			)
				break;
			if (direction > 0) ranges[0][1] = candidate.endTime;
			else ranges[0][0] = candidate.startTime;
		}
	}
	if (time >= ranges[0][1]) return;
	return { surah: anchor.surah, verse, ranges };
}

/**
 * Traduit les décorations V3 en calques natifs dans le repère logique du projet.
 * @param {number} time Temps absolu en millisecondes.
 * @param {SubtitleClip | PredefinedSubtitleClip | undefined} clip Sous-titre affiché.
 * @param {number} width Largeur logique en pixels.
 * @param {number} _height Hauteur logique en pixels. Les ordonnées partent du centre.
 * @returns {Decoration[]} Calques avec leurs plages de visibilité et leur ordre V3.
 */
export function nativeDecorations(
	time: number,
	clip: SubtitleClip | PredefinedSubtitleClip | undefined,
	width: number,
	_height: number
): Decoration[] {
	const global = globalState.getVideoStyle.getStylesOfTarget('global');
	/** Lit un réglage global. @param {StyleName} id Identifiant. @returns {string | number | boolean} Valeur au temps demandé. */
	const value = (id: StyleName) => global.getEffectiveValue(id, undefined, time);
	/** Lit une visibilité animée. @param {StyleName} id Identifiant. @returns {number} Opacité de la bascule. */
	const visible = (id: StyleName) => global.getEffectiveVisibilityOpacity(id, undefined, time);
	const rows: Decoration[] = [];
	const linked = clip?.getAssociatedImagePath();
	if (linked && clip)
		rows.push({
			id: 'linked-image',
			z: -1,
			runs: [],
			ranges: [[clip.startTime, clip.endTime]],
			styles: { bitmap: linked, under: true, 'box-width': 100, 'box-height': 100 }
		});
	const banner = value('ayah-container-image');
	if (banner) {
		const ranges = value('always-show')
			? undefined
			: getTimedOverlayRanges(
					value('ayah-container-time-ranges'),
					value('time-appearance'),
					value('time-disappearance')
				).map((r) => [r.startTime, r.endTime]);
		if (ranges?.length !== 0)
			rows.push({
				id: 'ayah',
				z: 1,
				runs: [],
				ranges,
				styles: {
					bitmap: banner,
					'box-width': value('ayah-container-width'),
					'box-height': value('ayah-container-height'),
					stretch: value('ayah-container-stretch'),
					'horizontal-position': value('ayah-container-horizontal-position'),
					'vertical-position': value('ayah-container-vertical-position')
				}
			});
	}

	const reciter = RecitersManager.getReciterObject(globalState.currentProject!.detail.reciter);
	const custom = (globalState.getCustomClipTrack?.clips ?? []).filter(
		(c): c is CustomTextClip | CustomImageClip =>
			c instanceof CustomTextClip || c instanceof CustomImageClip
	);
	const needsSurah =
		custom.length ||
		visible('show-surah-name') ||
		global.findStyle('show-surah-name')?.keyframes.length;
	const surah = !needsSurah
		? 0
		: clip instanceof SubtitleClip
			? clip.surah
			: globalState.getSubtitleTrack.getCurrentSurah(time);
	const hasSurah = surah > 0 && surah <= 114;
	const range = hasSurah ? VerseRange.getExportVerseRange().getRangeForSurah(surah) : undefined;
	const editions = globalState.getProjectTranslation.addedTranslationEditions;
	const language =
		getChineseSurahTranslationLanguage(editions) ??
		editions.findLast((e) => nameCodes[e.language])?.language ??
		'English';
	for (const kind of ['surah', 'reciter'] as const) {
		const id = `${kind}-name` as const;
		const show = visible(`show-${id}`);
		if (!show && !global.findStyle(`show-${id}`)?.keyframes.length) continue;
		if (kind === 'surah' ? !hasSurah : reciter.latin === 'not set') continue;
		const z = getOverlayLayerZIndex(id);
		const ranges = value(`${id}-always-show`)
			? undefined
			: getTimedOverlayRanges(
					value(`${id}-time-ranges`),
					value(`${id}-time-appearance`),
					value(`${id}-time-disappearance`)
				).map((r) => [r.startTime, r.endTime]);
		if (ranges?.length === 0) continue;
		const styles = composite(global.findStyle(`${kind}-latin-text-style`), time);
		const format = String(value(`${id}-format`));
		const text =
			kind === 'surah'
				? format
						.replace(/<translation-([a-z_-]+)>/gi, (_, code: string) => translatedName(surah, code))
						.replace('<number>', String(surah))
						.replace('<transliteration>', Quran.surahs[surah - 1]?.name ?? '')
						.replace('<translation>', () => translatedName(surah, nameCodes[language]))
						.replace('<min-range>', String(range?.verseStart))
						.replace('<max-range>', String(range?.verseEnd))
				: format
						.replace('<number>', String(reciter.number))
						.replace('<transliteration>', reciter.latin)
						.replace('<arabic>', reciter.arabic);
		const x = Number(value(`${id}-horizontal-position`));
		const y = Number(value(`${id}-vertical-position`));
		const opacity = show * Number(value(`${kind}-opacity`));
		// Les deux libellés occupent leur place dans la colonne, même à opacité nulle.
		const gap = -16 * Number(value(`${kind}-latin-spacing`));
		const size = 16 * Number(value(`${kind}-size`));
		const fallback = kind === 'reciter' && reciter.number === -1;
		const arabicHeight = fallback ? 155 : size * 1.5;
		const latinHeight = text ? Number(styles['font-size']) * 1.5 * text.split('\n').length : 0;
		const font =
			kind === 'surah'
				? value('surah-calligraphy-style') === 'Calligraphy 2'
					? 'Surahs2'
					: 'Surahs'
				: fallback
					? 'Hafs'
					: 'Reciters';
		const glyph =
			kind === 'surah'
				? String(surah).padStart(3, '0')
				: fallback
					? reciter.arabic
					: String(reciter.number);
		if (glyph)
			rows.push({
				id: id + ':arabic',
				z,
				ranges,
				runs: [{ text: glyph, font }],
				styles: {
					...styles,
					'font-family': font,
					'font-size': fallback ? size / 2 : size,
					'horizontal-position': x,
					'vertical-position': y - (gap + latinHeight) / 2,
					width: 100,
					opacity: opacity * visible(`${kind}-show-arabic`)
				}
			});
		if (text)
			rows.push({
				id,
				z,
				ranges,
				runs: [{ text }],
				styles: {
					...styles,
					'horizontal-position': x,
					'vertical-position': y + (arabicHeight + gap) / 2,
					width: 70000 / width,
					opacity: opacity * visible(`${kind}-show-latin`) * Number(styles.opacity ?? 1)
				}
			});
	}
	const showNumber = visible('show-verse-number');
	const number =
		showNumber || global.findStyle('show-verse-number')?.keyframes.length
			? verseRange(time)
			: undefined;
	if (number) {
		const id = 'verse-number';
		const bounds = VerseRange.getExportVerseRange().getRangeForSurah(number.surah);
		const format = String(value('verse-number-format'));
		const text = format
			.replaceAll('<number>', String(number.verse))
			.replaceAll('<surah>', String(number.surah))
			.replaceAll('<verse>', String(number.verse))
			.replaceAll('<min-range>', String(bounds.verseStart))
			.replaceAll('<max-range>', String(bounds.verseEnd));
		const styles = composite(global.findStyle('verse-number-text-style'), time);
		rows.push({
			id,
			z: getOverlayLayerZIndex(id),
			runs: [{ text }],
			ranges: number.ranges,
			styles: {
				...styles,
				width: 70000 / width,
				'horizontal-position': value('verse-number-horizontal-position'),
				'vertical-position': value('verse-number-vertical-position'),
				// VerseNumber.svelte applique cette opacité au parent puis au composite.
				opacity: showNumber * Number(styles.opacity ?? 1) ** 2
			}
		});
	}
	for (const item of custom) {
		const category = item.category;
		if (!category) continue;
		const id = `custom:${item.id}`;
		const ranges = category.getStyle('always-show')?.getValueAt(time)
			? undefined
			: item.getTimedOverlayRanges().map((r) => [r.startTime, r.endTime]);
		if (ranges?.length === 0) continue;
		if (item instanceof CustomImageClip) {
			const bitmap = category.getStyle('filepath')?.getValueAt(time);
			const under = !category.getStyle('above-overlay')?.getValueAt(time);
			if (bitmap)
				rows.push({
					id,
					z: under ? -2 : getOverlayLayerZIndex(id),
					ranges,
					runs: [],
					styles: {
						bitmap,
						under,
						'image-scale': category.getStyle('scale')?.getValueAt(time) ?? 1,
						opacity: category.getStyle('opacity')?.getValueAt(time) ?? 1,
						'horizontal-position': category.getStyle('horizontal-position')?.getValueAt(time),
						'vertical-position': category.getStyle('vertical-position')?.getValueAt(time)
					}
				});
			continue;
		}
		const raw = String(category.getStyle('text')?.getValueAt(time) ?? '');
		const text = raw;
		const styles = composite(category.getCompositeStyle(), time);
		rows.push({
			id,
			z: getOverlayLayerZIndex(id),
			runs: [{ text }],
			ranges,
			styles: {
				...styles,
				width: category.getStyle('width')?.getValueAt(time) ?? 80,
				'horizontal-position': category.getStyle('horizontal-position')?.getValueAt(time),
				'vertical-position': category.getStyle('vertical-position')?.getValueAt(time)
			}
		});
	}
	return rows;
}
