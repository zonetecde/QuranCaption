import { calligraphyFonts, surahCalligraphy } from '$lib/classes/quran/calligraphy';
import { continuesVerse } from '$lib/core/quran';
import { getClipIndexById } from '$lib/classes/timeline/tracks/Track.svelte';
import { animationKeys } from '$lib/classes/styles/definitions/animations';
import { clipFades } from '$lib/core/clipParameters';
import { isTextProperty } from '$lib/classes/styles/textProperties';
import SpeakersManager from '$lib/classes/project/Speaker';
import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import {
	type ClipWithTranslation,
	type CustomClip,
	CustomTextClip,
	type PredefinedSubtitleClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import type { Style } from '$lib/classes/styles/Style.svelte';
import type { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import type { Project } from '$lib/classes/project/Project';
import type { StylesData } from '$lib/classes/styles';
import {
	formatVerseNumberNumerals,
	getInlineStyleFlagsForWordIndex
} from '$lib/classes/translations/Translation.svelte';
import type { Layer, Run } from './nativeCaptions';
import type { StyleKeyframe, StyleName } from '$lib/classes/styles/types';
import { Quran } from '$lib/classes/quran/Quran';
import RecitersManager, { reciterCalligraphies } from '$lib/classes/quran/Reciter';
import type { SubtitleTrack } from '$lib/classes/timeline/tracks';

import { normalizeTimedOverlayRanges } from '$lib/services/styles/TimedOverlayRanges';
import { getDisplayedVerseNumber } from '$lib/services/styles/VerseNumberTimeline';
import {
	getPreferredSurahTranslationLanguage,
	getSurahTranslatedName,
	getSurahTranslationTagValues,
	resolveQuranTextTags
} from '$lib/services/quran/QuranTextTagResolver.svelte';

/** Références de la scène, calculées une fois par page ou par export. */
export type SceneSource = {
	verseIndex?: number;
	editWords?: boolean;
	preview?: ((style: Style, clip?: number) => string | number | boolean | undefined) & {
		camera?: import('$lib/core/cameraMotion').CameraPreset;
	};
	project: Project;
	subtitles: SubtitleTrack | SpeechTrack;
	custom: CustomClip[];
	bounds: VerseRange;
	z: (id: string) => number;
	curve: (
		row: Pick<Layer, 'curves'>,
		style: Style | undefined,
		keys?: StyleKeyframe[],
		name?: string,
		factor?: number
	) => void;
};

/** @param {Values} values Native properties for one layer.
 * @param {Style} style Slot in the style catalogue.
 * @param {unknown} value Effective definition.
 * @param {unknown} preview Optional transient replacement.
 * @returns {void} Only the native viewer receives a hover clock. */
export function projectAnimation(
	values: Layer['styles'],
	style: Style,
	value: unknown,
	preview: unknown
): void {
	if (preview !== undefined && !(style.id === 'animation-13' && preview === ''))
		values['preview-motion'] =
			values['preview-motion'] === undefined ? Number(style.id.slice(10)) : -1;
	if (preview ?? value) values[style.id] = preview ?? value;
}

/**
 * Résout les sous-styles sans lire le curseur de la prévisualisation.
 * @param {SceneSource} source Révision de la scène.
 * @param {Style | undefined} style Composite du projet.
 * @param {number} time Temps absolu en millisecondes.
 * @returns {Pick<Layer,'styles'|'curves'>} Valeurs et courbes du composite.
 */
function composite(
	source: SceneSource,
	style: Style | undefined,
	time: number
): Pick<Layer, 'styles' | 'curves'> {
	const row: Pick<Layer, 'styles' | 'curves'> = {
		styles: {
			'line-height': 1.5,
			'horizontal-text-alignment': 'center'
		}
	};
	if (Array.isArray(style?.value)) {
		for (const child of style.value as Style[]) {
			const preview = source.preview?.(child);
			if (child.valueType === 'animation') {
				projectAnimation(row.styles, child, child.value, preview);
				continue;
			}
			row.styles[child.id] = preview ?? child.getValueAt(time);
			if (preview === undefined) source.curve(row, child);
		}
	}
	return row;
}

/**
 * @param {ClipWithTranslation} clip Occurrence du numéro. @param {string} layer Calque.
 * @param {string} part Portion du discours ou chaîne vide pour une récitation.
 * @param {boolean} [edit] Inclure la cible de sélection.
 * @returns {Partial<Run>} Style et identité du numéro, indépendants du texte aligné.
 */
export function verseNumberRun(
	clip: ClipWithTranslation,
	layer: string,
	part: string,
	edit?: boolean
): Partial<Run> {
	const run = clip.verseNumberStyles[layer]?.[part];
	return {
		verse: layer !== 'verse-number',
		edit: edit ? JSON.stringify([clip.id, layer, part, 0, true]) : undefined,
		...(run && getInlineStyleFlagsForWordIndex([run], 0))
	};
}

/**
 * @param {NonNullable<ReturnType<typeof verseRange>>} number Occurrence du numéro superposé.
 * @param {VerseRange} range Étendue de la vidéo.
 * @param {StylesData} global Styles globaux du projet.
 * @param {number} time Instant de lecture en millisecondes.
 * @param {boolean} [edit] Inclure la cible de sélection. @returns {Run} Numéro formaté et stylé.
 */
export function numberOverlayRun(
	number: NonNullable<ReturnType<typeof verseRange>>,
	range: VerseRange,
	global: StylesData,
	time: number,
	edit?: boolean
): Run {
	const bounds = range.getRangeForSurah(number.surah);
	const format = String(global.getEffectiveValue('verse-number-format', undefined, time));
	const numerals = String(global.getEffectiveValue('verse-number-numeral-system', undefined, time));
	const verse = formatVerseNumberNumerals(number.verse, numerals);
	const text = resolveQuranTextTags(format, {
		number: verse,
		verse,
		surah: formatVerseNumberNumerals(number.surah, numerals),
		minRange: formatVerseNumberNumerals(bounds.verseStart, numerals),
		maxRange: formatVerseNumberNumerals(bounds.verseEnd, numerals)
	});
	return { text, ...verseNumberRun(number.first, 'verse-number', '', edit) };
}

/**
 * Regroupe les parties contiguës du même verset.
 * @param {Project} project Projet affiché.
 * @param {number} time Temps absolu en millisecondes.
 * @param {number} [index] Indice déjà résolu sur une piste ordonnée sans chevauchement, ou -1 dans un silence.
 * @returns {{surah:number,verse:number|string,ranges:number[][],first:SubtitleClip} | undefined} Numéro et plage du fondu.
 */
export function verseRange(project: Project, time: number, index?: number) {
	const track = project.content.timeline.getSubtitleTrack();
	const clips = track.clips;
	const anchor = index === undefined ? track.getCurrentClip(time) : clips[index];
	if (!(anchor instanceof SubtitleClip) || anchor.surah <= 0 || anchor.verse <= 0) return;
	const verse = getDisplayedVerseNumber(anchor, time, project.content.videoStyle);
	if (verse === '') return;
	let first = anchor;
	const pivot = index ?? getClipIndexById(track, anchor.id);
	const ranges = [[anchor.startTime, anchor.endTime]];
	for (const direction of [-1, 1]) {
		for (let i = pivot + direction; clips[i]; i += direction) {
			const candidate = clips[i];
			const previous = clips[i - direction];
			const gap =
				direction > 0
					? candidate.startTime - previous.endTime
					: previous.startTime - candidate.endTime;

			if (
				!(candidate instanceof SubtitleClip) ||
				!(previous instanceof SubtitleClip) ||
				!(direction > 0
					? continuesVerse(previous, candidate, gap)
					: continuesVerse(candidate, previous, gap)) ||
				getDisplayedVerseNumber(candidate, time, project.content.videoStyle) !== verse
			)
				break;
			if (direction > 0) ranges[0][1] = candidate.endTime;
			else {
				first = candidate;
				ranges[0][0] = candidate.startTime;
			}
		}
	}
	if (time >= ranges[0][1]) return;
	return { surah: anchor.surah, verse, ranges, first };
}

/** @param {Project} project Projet affiché. @param {string} id Décor animé.
 * @param {number} time Curseur en millisecondes. @returns {number[][]|undefined} Plages du décor ou undefined pour toute la vidéo. */
export function decorationRanges(
	project: Project,
	id: 'ayah-container' | 'surah-name' | 'reciter-name',
	time: number
): number[][] | undefined {
	const global = project.content.videoStyle.getStylesOfTarget('global');
	const always =
		id === 'ayah-container' ? ('always-show' as const) : (`${id}-always-show` as const);
	if (global.getEffectiveValue(always, undefined, time)) return;
	return normalizeTimedOverlayRanges(
		global.getEffectiveValue(`${id}-time-ranges`, undefined, time)
	).map((r) => [r.startTime, r.endTime]);
}

/**
 * Traduit les décorations en calques natifs dans le repère logique du projet.
 * @param {SceneSource} source Révision de la scène.
 * @param {number} time Temps absolu en millisecondes.
 * @param {SubtitleClip | PredefinedSubtitleClip | SpeechClip | undefined} clip Sous-titre de contexte.
 * @returns {Layer[]} Calques avec leurs plages de visibilité et leur ordre de composition.
 */
export function nativeDecorations(
	source: SceneSource,
	time: number,
	clip: SubtitleClip | PredefinedSubtitleClip | SpeechClip | undefined
): Layer[] {
	const { project } = source;
	const global = project.content.videoStyle.getStylesOfTarget('global');
	/** Lit un réglage global. @param {StyleName} id Identifiant. @returns {string | number | boolean} Valeur au temps demandé. */
	const value = (id: StyleName) => global.getEffectiveValue(id, undefined, time);
	/** Lit une visibilité animée. @param {StyleName} id Identifiant. @returns {number} Opacité de la bascule. */
	const visible = (id: StyleName) => global.getEffectiveVisibilityOpacity(id, undefined, time);
	const rows: Layer[] = [];
	const timedOverlaysHidden = project.content.timeline.getCustomClipTrack()?.hidden;
	const banner = value('ayah-container-image');
	if (value('show-ayah-container') && banner && (!timedOverlaysHidden || value('always-show'))) {
		const ranges = decorationRanges(project, 'ayah-container', time);
		if (ranges?.length !== 0) {
			const row: Layer = {
				id: 'ayah-container',
				z: source.z('ayah-container'),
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
			};
			for (const key of animationKeys.slice(0, 3)) {
				const style = global.findStyle(key);
				if (style) projectAnimation(row.styles, style, style.value, source.preview?.(style));
			}
			for (const axis of ['horizontal-position', 'vertical-position', 'width', 'height'] as const) {
				source.curve(
					row,
					global.findStyle(`ayah-container-${axis}`),
					undefined,
					axis.endsWith('position') ? axis : 'box-' + axis
				);
			}
			rows.push(row);
		}
	}

	const speech = project.kind === 'speech';
	const reciter = speech
		? SpeakersManager.getSpeakerObject(project.detail.speaker)
		: RecitersManager.getReciterObject(project.detail.reciter);
	const custom = source.custom.filter(
		(item) => item instanceof CustomTextClip && time >= item.startTime && time < item.endTime
	);
	const needsSurah =
		custom.length ||
		visible('show-surah-name') ||
		global.findStyle('show-surah-name')?.keyframes.length;
	const reference =
		clip instanceof SubtitleClip
			? clip
			: needsSurah && 'getContextSubtitle' in source.subtitles
				? source.subtitles.getContextSubtitle(time)
				: undefined;
	const surah = reference?.surah ?? 0;
	const hasSurah = surah > 0 && surah <= 114;
	const range = needsSurah && hasSurah ? source.bounds.getRangeForSurah(surah) : undefined;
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
	const { selected } = reciterCalligraphies(reciter, project.detail.reciterCalligraphy);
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
		const ranges = decorationRanges(project, id, time);
		if (ranges?.length === 0 || (timedOverlaysHidden && ranges)) continue;
		const label = composite(source, global.findStyle(`${kind}-latin-text-style`), time);
		const { styles } = label;
		for (const axis of ['horizontal-position', 'vertical-position'] as const)
			source.curve(label, global.findStyle(`${id}-${axis}`), undefined, axis);
		source.curve(label, global.findStyle(`${kind}-latin-spacing`), undefined, 'label-gap', -16);
		const format = String(value(`${id}-format`));
		const text =
			kind === 'surah'
				? resolveQuranTextTags(format, { ...tags, number: surah })
				: resolveQuranTextTags(format, {
						number: speech && reciter.number === -1 ? '' : reciter.number,
						transliteration: reciter.latin,
						arabic: speech ? reciter.arabic || reciter.latin : reciter.arabic
					});
		const x = Number(value(`${id}-horizontal-position`));
		const y = Number(value(`${id}-vertical-position`));
		const opacity = show * Number(value(`${kind}-opacity`));
		// Les deux libellés occupent leur place dans la colonne, même à opacité nulle.
		const gap = -16 * Number(value(`${kind}-latin-spacing`));
		const size = 16 * Number(value(`${kind}-size`));
		const fallback = kind === 'reciter' && selected.font === 'Hafs';
		const { font, text: glyph } =
			kind === 'surah' ? surahCalligraphy(value('surah-calligraphy-style'), surah) : selected;
		const microphone = kind === 'reciter' && value('show-microphone');
		const onLabel = !!text.trim() && !!visible(`${kind}-show-latin`);
		const showArabic = visible(`${kind}-show-arabic`);
		// Le libellé latin réserve une hauteur fixe, même sans façonner le glyphe caché.
		if (glyph && ((show && showArabic) || !calligraphyFonts.includes(font))) {
			const arabic: Layer = {
				curves: label.curves ? { ...label.curves } : undefined,
				id: id + ':arabic',
				z,
				ranges,
				runs: [{ text: glyph, font }],
				styles: {
					...styles,
					...(microphone &&
						!onLabel &&
						visible('reciter-show-arabic') && { 'show-microphone': true }),
					'font-family': font,
					'font-size': fallback ? size / 2 : size,
					'horizontal-position': x,
					'vertical-position': y,
					'label-gap': gap,
					width: 100,
					'text-color': value(`${kind}-arabic-color`),
					opacity: value(`${kind}-arabic-opacity`),
					'group-opacity': opacity * showArabic
				}
			};
			// Les effets et la composition restent communs, la typographie latine ne s'applique pas au glyphe.
			delete arabic.styles['custom-css'];
			delete arabic.styles['font-weight'];
			delete arabic.styles['enable-italic'];
			delete arabic.styles['text-transform'];
			if (arabic.curves) {
				delete arabic.curves['text-color'];
				delete arabic.curves.opacity;
				delete arabic.curves['font-size'];
			}
			source.curve(arabic, global.findStyle(`${kind}-arabic-opacity`), undefined, 'opacity');
			source.curve(arabic, global.findStyle(`${kind}-arabic-color`), undefined, 'text-color');
			source.curve(
				arabic,
				global.findStyle(`${kind}-size`),
				undefined,
				'font-size',
				fallback ? 8 : 16
			);
			source.curve(
				arabic,
				global.findStyle(`${kind}-opacity`),
				undefined,
				'group-opacity',
				show * showArabic
			);
			rows.push(arabic);
		}
		if (text) {
			source.curve(label, global.findStyle(`${kind}-size`), undefined, 'calligraphy-size', 16);
			source.curve(
				label,
				global.findStyle(`${kind}-opacity`),
				undefined,
				'group-opacity',
				show * visible(`${kind}-show-latin`)
			);
			rows.push({
				curves: label.curves,
				id,
				z,
				ranges,
				runs: [{ text }],
				styles: {
					...styles,
					'horizontal-position': x,
					'vertical-position': y,
					'label-gap': gap,
					'calligraphy-size': size,
					'plain-name': fallback,
					...(microphone && onLabel && { 'show-microphone': true }),
					'group-opacity': opacity * visible(`${kind}-show-latin`)
				}
			});
		}
	}
	const showNumber = visible('show-verse-number');
	const number =
		showNumber || global.findStyle('show-verse-number')?.keyframes.length
			? verseRange(project, time, source.verseIndex)
			: undefined;
	if (number) {
		const id = 'verse-number';
		const label = composite(source, global.findStyle('verse-number-text-style'), time);
		for (const axis of ['horizontal-position', 'vertical-position'] as const)
			source.curve(label, global.findStyle(`verse-number-${axis}`), undefined, axis);
		const { styles, curves } = label;
		rows.push({
			id,
			z: source.z(id),
			runs: [numberOverlayRun(number, source.bounds, global, time, source.editWords)],
			ranges: number.ranges,
			curves,
			styles: {
				...styles,

				'horizontal-position': value('verse-number-horizontal-position'),
				'vertical-position': value('verse-number-vertical-position'),
				'group-opacity': showNumber
			}
		});
	}
	for (const item of custom) {
		const category = item.category;
		if (!category) continue;
		const id = `custom:${item.id}`;
		const ranges = [[item.startTime, item.endTime]];
		const raw = String(category.getStyle('text')?.getValueAt(time) ?? '');
		const text = resolveQuranTextTags(raw, {
			...tags,
			verse: reference?.verse ?? '',
			number: reference?.verse ?? '',
			arabic: reciter.arabic
		});
		const label = composite(source, category.getCompositeStyle(), time);
		for (const style of category.styles)
			if (isTextProperty(style.id)) {
				label.styles[style.id] = style.getValueAt(time);
				source.curve(label, style);
			}
		rows.push({
			id,
			z: source.z(id),
			runs: [{ text }],
			ranges,
			fades: clipFades(item.adjustments),
			...label
		});
	}
	return rows;
}
