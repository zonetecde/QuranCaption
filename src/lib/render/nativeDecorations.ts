import SpeakersManager from '$lib/classes/Speaker';
import type { SpeechClip } from '$lib/classes/SpeechClip.svelte';
import type { SpeechTrack } from '$lib/classes/tracks/SpeechTrack.svelte';
import { CustomImageClip } from '$lib/classes/Clip.svelte';
import {
	CustomTextClip,
	type PredefinedSubtitleClip,
	SilenceClip,
	type Style,
	SubtitleClip,
	type VerseRange,
	type Project
} from '$lib/classes';
import type { StyleName } from '$lib/classes/videoStyles/types';
import { Quran } from '$lib/classes/Quran';
import RecitersManager from '$lib/classes/Reciter';
import type { SubtitleTrack } from '$lib/classes/Track.svelte';
import type { CustomClip } from '$lib/classes/Clip.svelte';

import { getTimedOverlayRanges } from '$lib/services/TimedOverlayRanges';
import { getDisplayedVerseNumber } from '$lib/services/VerseNumberTimeline';
import {
	getPreferredSurahTranslationLanguage,
	getSurahTranslatedName,
	getSurahTranslationTagValues,
	resolveQuranTextTags
} from '$lib/services/QuranTextTagResolver.svelte';

/** Références de la scène, calculées une fois par page ou par export. */
export type SceneSource = {
	project: Project;
	subtitles: SubtitleTrack | SpeechTrack;
	custom: CustomClip[];
	bounds: VerseRange;
	fade: number;
	z: (id: string) => number;
};
type Decoration = {
	id: string;
	z: number;
	styles: Record<string, unknown>;
	runs: { text: string; font?: string }[];
	ranges?: number[][];
};

/**
 * Résout les sous-styles sans lire le curseur de la prévisualisation.
 * @param {number} fade Durée de fondu des images clés.
 * @param {Style | undefined} style Composite du projet.
 * @param {number} time Temps absolu en millisecondes.
 * @returns {Record<string, unknown>} Valeurs effectives du composite.
 */
function composite(style: Style | undefined, time: number, fade: number): Record<string, unknown> {
	const values: Record<string, unknown> = {
		'line-height': 1.5,
		'horizontal-text-alignment': 'center'
	};
	if (Array.isArray(style?.value)) {
		for (const child of style.value as Style[]) values[child.id] = child.getValueAt(time, fade);
	}
	return values;
}

/**
 * Regroupe les parties contiguës du même verset et leurs silences, comme VerseNumber.svelte.
 * @param {SceneSource} source Révision de la scène.
 * @param {number} time Temps absolu en millisecondes.
 * @returns {{surah:number,verse:number|string,ranges:number[][]} | undefined} Numéro et plage du fondu.
 */
function verseRange(source: SceneSource, time: number) {
	const track = source.subtitles;
	const clips = track.clips;
	const current = track.getCurrentClip(time);
	if (!current) return;
	const index = clips.indexOf(current);
	let pivot = index;
	while (clips[pivot] instanceof SilenceClip) pivot--;
	const anchor = clips[pivot];
	if (!(anchor instanceof SubtitleClip) || anchor.surah <= 0 || anchor.verse <= 0) return;
	const verse = getDisplayedVerseNumber(
		anchor,
		time,
		source.project.content.videoStyle,
		source.fade
	);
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
				getDisplayedVerseNumber(candidate, time, source.project.content.videoStyle, source.fade) !==
					verse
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
 * @param {SceneSource} source Révision de la scène.
 * @param {number} time Temps absolu en millisecondes.
 * @param {SubtitleClip | PredefinedSubtitleClip | SpeechClip | undefined} clip Sous-titre affiché.
 * @param {number} width Largeur logique en pixels.
 * @param {number} _height Hauteur logique en pixels. Les ordonnées partent du centre.
 * @returns {Decoration[]} Calques avec leurs plages de visibilité et leur ordre V3.
 */
export function nativeDecorations(
	source: SceneSource,
	time: number,
	clip: SubtitleClip | PredefinedSubtitleClip | SpeechClip | undefined,
	width: number,
	_height: number
): Decoration[] {
	const { project, fade } = source;
	const global = project.content.videoStyle.getStylesOfTarget('global');
	/** Lit un réglage global. @param {StyleName} id Identifiant. @returns {string | number | boolean} Valeur au temps demandé. */
	const value = (id: StyleName) => global.getEffectiveValue(id, undefined, time, fade);
	/** Lit une visibilité animée. @param {StyleName} id Identifiant. @returns {number} Opacité de la bascule. */
	const visible = (id: StyleName) =>
		global.getEffectiveVisibilityOpacity(id, undefined, time, fade);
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

	const speech = project.kind === 'speech';
	const reciter = speech
		? SpeakersManager.getSpeakerObject(project.detail.speaker)
		: RecitersManager.getReciterObject(project.detail.reciter);
	const custom = source.custom.filter(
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
			: 'getCurrentSurah' in source.subtitles
				? source.subtitles.getCurrentSurah(time)
				: 0;
	const hasSurah = surah > 0 && surah <= 114;
	const range = hasSurah ? source.bounds.getRangeForSurah(surah) : undefined;
	const tags = range
		? {
				surah,
				minRange: range.verseStart,
				maxRange: range.verseEnd,
				transliteration: Quran.surahs[surah - 1]?.name,
				translation: getSurahTranslatedName(
					surah,
					getPreferredSurahTranslationLanguage(
						project.content.projectTranslation.addedTranslationEditions
					)
				),
				translations: getSurahTranslationTagValues(surah)
			}
		: {};
	for (const kind of ['surah', 'reciter'] as const) {
		const id = `${kind}-name` as const;
		const show = visible(`show-${id}`);
		if (!show && !global.findStyle(`show-${id}`)?.keyframes.length) continue;
		if (
			kind === 'surah'
				? !hasSurah
				: !reciter.latin || reciter.latin === 'not set' || reciter.latin === 'Unknown speaker'
		)
			continue;
		const z = source.z(id);
		const ranges = value(`${id}-always-show`)
			? undefined
			: getTimedOverlayRanges(
					value(`${id}-time-ranges`),
					value(`${id}-time-appearance`),
					value(`${id}-time-disappearance`)
				).map((r) => [r.startTime, r.endTime]);
		if (ranges?.length === 0) continue;
		const styles = composite(global.findStyle(`${kind}-latin-text-style`), time, fade);
		const format = String(value(`${id}-format`));
		const text =
			kind === 'surah'
				? resolveQuranTextTags(format, { ...tags, number: surah })
				: resolveQuranTextTags(format, {
						number: reciter.number,
						transliteration: reciter.latin,
						arabic: reciter.arabic
					});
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
					: speech
						? 'Speakers'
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
			? verseRange(source, time)
			: undefined;
	if (number) {
		const id = 'verse-number';
		const bounds = source.bounds.getRangeForSurah(number.surah);
		const format = String(value('verse-number-format'));
		const text = resolveQuranTextTags(format, {
			number: number.verse,
			verse: number.verse,
			surah: number.surah,
			minRange: bounds.verseStart,
			maxRange: bounds.verseEnd
		});
		const styles = composite(global.findStyle('verse-number-text-style'), time, fade);
		rows.push({
			id,
			z: source.z(id),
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
		const ranges = category.getStyle('always-show')?.getValueAt(time, fade)
			? undefined
			: item.getTimedOverlayRanges().map((r) => [r.startTime, r.endTime]);
		if (ranges?.length === 0) continue;
		if (item instanceof CustomImageClip) {
			const bitmap = category.getStyle('filepath')?.getValueAt(time, fade);
			const under = !category.getStyle('above-overlay')?.getValueAt(time, fade);
			if (bitmap)
				rows.push({
					id,
					z: under ? -2 : source.z(id),
					ranges,
					runs: [],
					styles: {
						bitmap,
						under,
						'image-scale': category.getStyle('scale')?.getValueAt(time, fade) ?? 1,
						opacity: category.getStyle('opacity')?.getValueAt(time, fade) ?? 1,
						'horizontal-position': category.getStyle('horizontal-position')?.getValueAt(time, fade),
						'vertical-position': category.getStyle('vertical-position')?.getValueAt(time, fade)
					}
				});
			continue;
		}
		const raw = String(category.getStyle('text')?.getValueAt(time, fade) ?? '');
		const text = resolveQuranTextTags(raw, {
			...tags,
			verse: clip instanceof SubtitleClip ? clip.verse : undefined,
			number: clip instanceof SubtitleClip ? clip.verse : undefined,
			arabic: reciter.arabic
		});
		const styles = composite(category.getCompositeStyle(), time, fade);
		rows.push({
			id,
			z: source.z(id),
			runs: [{ text }],
			ranges,
			styles: {
				...styles,
				width: category.getStyle('width')?.getValueAt(time, fade) ?? 80,
				'horizontal-position': category.getStyle('horizontal-position')?.getValueAt(time, fade),
				'vertical-position': category.getStyle('vertical-position')?.getValueAt(time, fade)
			}
		});
	}
	return rows;
}
