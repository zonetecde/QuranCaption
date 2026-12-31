import { verseMarker, verseMarkerFont } from '$lib/classes/quran/calligraphy';
import type {
	VisualMergeGroup,
	TimedSubtitle
} from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
import { nativeParameter } from '$lib/core/keyframes';
import { nativeEnvironment } from '$lib/core/cameraMotion';
import { continuesVerse, wordIndexInVerse } from '$lib/core/quran';
import { Quran } from '$lib/classes/quran/Quran';
import {
	WBW_TRANSLATION_LANGUAGES,
	WbwTranslationService
} from '$lib/services/translations/WbwTranslationService';
import type { ClipFades } from '$lib/core/clipParameters';
import { previewSize } from './previewSize';
import type { Interval } from '$lib/core/tracks';
import type { TimeRange } from '$lib/services/export/exportRanges';
import { frameRate, timelineMs, timelineMsToSeconds, wordTimeMs } from '$lib/core/time';
import { upperBound, type KeyframeMode } from '$lib/core/keyframes';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { speechContent, speechReferences } from './speechCaptions';
import {
	type Clip,
	CustomClip,
	PredefinedSubtitleClip,
	SubtitleClip,
	getForcedFontForPredefinedSubtitle
} from '$lib/classes/timeline/clips/Clip.svelte';
import {
	getInlineStyleFlagsForWordIndex,
	tokenizeTranslationText,
	VerseTranslation,
	type TranslationInlineStyleFlags
} from '$lib/classes/translations/Translation.svelte';
import { readZones } from '$lib/classes/styles/overlayZones';
import type { Style, StyleKeyframe, StyleName } from '$lib/classes/styles';
import { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import { TrackType } from '$lib/classes/enums';
import { type Project } from '$lib/classes/project/Project';
import { applyNativeCss } from './nativeCss';
import { videoSchedule } from './nativeProject';
import { getOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';
import { isWordByWordVisualEnabled } from '$lib/services/styles/StyleVisualResolver';
import { subtitleEchoLayers } from './subtitleEcho';
import {
	animationKeys,
	activeMadd,
	readingStyles,
	parseAnimation
} from '$lib/classes/styles/definitions/animations';
import { normalizeTimedOverlayRanges, screenRanges } from '$lib/services/styles/TimedOverlayRanges';
import { getRiwayahFontFamily, isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
import QPC from '$lib/services/styles/FontProvider';
import { getDecorativeBracketGlyphs } from './decorativeBrackets';
import {
	getMergedClipsWithoutWordOverlap,
	hasSharedMergedTranslation
} from './visualMergeOverlayUtils';
import {
	nativeDecorations,
	projectAnimation,
	type SceneSource,
	verseNumberRun,
	verseRange,
	numberOverlayRun
} from './nativeDecorations';

type CaptionSource = SceneSource & {
	pilotCategories?: { id: string; styles: Style[] }[];
	merges: Map<string, { group: VisualMergeGroup<TimedSubtitle>; row: Layer }>;
	animated: Set<string>;
	staticValues: Map<string, Values>;
	localTranslations: Set<string>;
	ayahs: Map<number, [number, number]>;
	end: number;
	references?: Map<string, ReturnType<typeof speechReferences>>;
	schedule: ReturnType<typeof videoSchedule>;
};

type Subtitle = SubtitleClip | PredefinedSubtitleClip;
export type Values = Record<string, unknown>;
export type Run = Partial<TranslationInlineStyleFlags> & {
	madds?: [number, number, number][];
	wordSource?: [number, number, ...number[]];
	guides?: [phonetics: string, translation: string];
	edit?: string;
	part?: string;
	text: string;
	font?: string;
	verse?: boolean;
	words?: number[];
};
/**
 * Résout les aides mot à mot sur la copie destinée au moteur, uniquement pour les pages visibles ou exportées.
 * @param {{rows: Layer[]}[]} captions Scènes à préparer.
 * @returns {Promise<void>} Aides dans l’ordre phonétique puis traduction.
 */
export async function resolveWordGuides(captions: { rows: Layer[] }[]): Promise<void> {
	const chapters = new Map<number, Awaited<ReturnType<typeof Quran.getSurah>>>();
	for (const { rows } of captions) {
		for (const { id, styles, runs } of rows) {
			if (id !== 'arabic' || !runs.some((run) => run.wordSource)) continue;
			const language =
				!!styles['word-translation'] &&
				WBW_TRANSLATION_LANGUAGES.find(
					(entry) => entry.label === styles['word-translation-language']
				);
			const meanings = language
				? await WbwTranslationService.loadLanguage(language.code)
				: undefined;
			if (styles['word-phonetics']) await Quran.load();
			for (const run of runs) {
				if (!run.wordSource) continue;
				const [surah, verse, ...indices] = run.wordSource;
				const guides: [string, string] = ['', ''];
				if (styles['word-phonetics']) {
					if (!chapters.has(surah)) chapters.set(surah, await Quran.getSurah(surah));
					const words = chapters.get(surah)!.verses[verse - 1]?.words;
					guides[0] = indices
						.map((i) => words?.[i]?.transliteration)
						.filter(Boolean)
						.join(' ');
				}
				if (meanings) {
					const words = meanings[surah]?.[verse]?.[0];
					// Le pack regroupe « بعد ما » (8:6) et « إل ياسين » (37:130) en une seule entrée.
					const joined =
						surah === 8 && verse === 6 ? 4 : surah === 37 && verse === 130 ? 3 : Infinity;
					const positions = new Set(indices.map((i) => (i >= joined ? i - 1 : i)));
					guides[1] = [...positions]
						.map((i) => words?.[i])
						.filter(Boolean)
						.join(' ');
				}
				run.guides = guides;
				delete run.wordSource;
			}
		}
	}
}

export type Layer = {
	zones?: { styles: Values }[];
	id: string;
	z: number;
	styles: Values;
	runs: Run[];
	ranges?: number[][];
	ayah?: [number, number];
	span?: [number, number];
	fades?: Required<ClipFades>;
	background?: number[][];
	times?: number[][];
	links?: number[];
	subtitle?: boolean;
	sequence?: number;
	curves?: Record<string, [number, number | string, KeyframeMode?][]>;
};

/** @param {Style|undefined} style Définition du contrôle.
 * @param {StyleKeyframe[]} keys Clés effectives.
 * @returns {boolean} Propriété interpolée par le moteur natif. */
function continuous(style: Style | undefined, keys: StyleKeyframe[]): boolean {
	return style?.valueType === 'color' || typeof keys[0]?.value === 'number';
}

/** @param {Style} style Propriété simple ou composite.
 * @param {StyleKeyframe[]} [keys] Surcharge locale éventuelle.
 * @returns {number[]} Instants où le contenu ou un sélecteur change de valeur. */
function discreteTimes(style: Style, keys = style.keyframes): number[] {
	if (style.valueType === 'composite' && Array.isArray(style.value))
		return (style.value as Style[]).flatMap((child) => discreteTimes(child));
	return continuous(style, keys) ? [] : keys.slice(1).map((key) => key.time);
}

/** Résout les polices par page sans charger les fichiers dans la WebView pour l'export.
 * @param {Subtitle} clip Clip V3. @param {Layer} row Valeurs effectives et courbes.
 * @returns {string} Nom demandé au cache Rust.
 */
function family(clip: Subtitle, row: Layer): string {
	const { styles: s, curves } = row;
	const name = String(s['font-family']);
	if (clip instanceof PredefinedSubtitleClip) {
		const type = clip.predefinedSubtitleType;
		const prefix = type === 'Basmala' ? 'basmala' : type === "Isti'adha" ? 'istiadha' : '';
		if (prefix && s[prefix + '-style'] !== 'current-font') {
			const key = prefix + '-scale';
			if (curves?.scale || curves?.[key]) {
				s['symbol-scale'] = s[key] ?? 100;
				if (curves[key]) curves['symbol-scale'] = curves[key];
			} else s['scale'] = (Number(s.scale ?? 100) * Number(s[key] ?? 100)) / 100;
			if (curves) delete curves['letter-spacing'];
			s['letter-spacing'] = 0;
			return prefix === 'basmala' ? 'Basmalah' : 'Elgharib-istieadha';
		}
		return (
			getForcedFontForPredefinedSubtitle(type, name) ??
			(['QPC1', 'QPC2'].includes(name) ? name + 'BSML' : name)
		);
	}
	if (isNonHafsRiwayah(s.riwayah)) return getRiwayahFontFamily(s.riwayah);
	if (s['mushaf-style'] === 'Indopak') return 'IndoPak';
	if (s['mushaf-style'] === 'Tajweed')
		return (
			QPC.getTajweedFontNameForVerse(clip.surah, clip.verse) +
			', ' +
			QPC.getFontNameForVerse(clip.surah, clip.verse, '2')
		);
	return name === 'QPC1' || name === 'QPC2'
		? QPC.getFontNameForVerse(clip.surah, clip.verse, name === 'QPC1' ? '1' : '2')
		: name;
}

/** Conserve les indices coraniques et les correspondances des traductions à travers les fusions.
 * @param {SceneSource} sourceRevision Révision de la scène.
 * @param {Layer} row Calque à compléter. @param {Subtitle[]} clips Sources visibles.
 * @param {number} time Temps média. @param {boolean} shared Traduction commune à plusieurs clips.
 * @returns {void} Segments avec temps absolus en ms.
 */
function content(
	sourceRevision: Pick<SceneSource, 'project' | 'subtitles' | 'editWords' | 'preview'>,
	row: Layer,
	clips: Subtitle[],
	time: number,
	shared = false
): void {
	const { id, styles: s, runs } = row;
	const { videoStyle } = sourceRevision.project.content;
	const styles = videoStyle.getStylesOfTarget('arabic');
	const arabic = id === 'arabic';
	// Les glyphes QPC et le texte de la lecture doivent suivre la police temporaire du calque.
	const preview = sourceRevision.preview;
	const arabicStyles =
		arabic && preview
			? {
					findStyle: styles.findStyle.bind(styles),
					getEffectiveValue: (key: StyleName, clip?: number, at?: number) => {
						const item = styles.findStyle(key);
						return (item && preview(item, clip)) ?? styles.getEffectiveValue(key, clip, at);
					}
				}
			: styles;
	const stretch = arabic && activeMadd(s['animation-11']);
	// Les guides sont indexés sur les mots de Hafs. Conserver les préférences dans le projet.
	if (arabic && isNonHafsRiwayah(s.riwayah)) {
		s['word-phonetics'] = false;
		s['word-translation'] = false;
	}
	const timed =
		!shared &&
		(!!s['animation-13'] || isWordByWordVisualEnabled((k) => s[k] as string | boolean | number)) &&
		clips.every(
			(c) =>
				(c instanceof SubtitleClip || (arabic && c instanceof PredefinedSubtitleClip)) &&
				c.alignmentMetadata?.words.length
		);
	const times: number[][] = [];
	let pendingNumber: Run | undefined;
	const brackets =
		arabic && s['show-decorative-brackets']
			? getDecorativeBracketGlyphs(String(s['decorative-brackets-font-family']))
			: null;
	if (brackets) runs.push({ text: brackets.closing, font: 'QPC2BSML' });
	for (const [index, c] of clips.entries()) {
		const font = arabic ? family(c, row) : undefined;
		const original = sourceRevision.editWords ? sourceRevision.subtitles.getClipById(c.id) : c;
		if (c instanceof PredefinedSubtitleClip) {
			const text = arabic ? c.getText(time, arabicStyles) : c.translations[id]?.getText();
			if (text) {
				const styles = arabic ? c.arabicInlineStyleRuns : c.translations[id]?.inlineStyleRuns;
				const metadata = timed && arabic ? c.alignmentMetadata : null;
				// Un glyphe calligraphique ne peut pas porter plusieurs repères distincts.
				const aligned =
					metadata && text.split(/\s+/).filter(Boolean).length === metadata.words.length;
				const basmala =
					arabic &&
					(s['word-phonetics'] || s['word-translation']) &&
					c.predefinedSubtitleType === 'Basmala' &&
					text.trim().split(/\s+/).length === 4;
				if (!basmala && !aligned && !sourceRevision.editWords && !styles?.length)
					runs.push({ text, font });
				else {
					let index = 0;
					const tokens = arabic
						? text
								.split(/(\s+)/)
								.filter(Boolean)
								.map((text) => ({ text, wordIndex: text.trim() ? index++ : null }))
						: tokenizeTranslationText(c.translations[id].text);
					for (const { text, wordIndex } of tokens) {
						if (wordIndex === null) runs.push({ text, font });
						else {
							const timing = aligned && metadata.words[wordIndex];
							const words = timing ? [times.length] : undefined;
							if (timing && wordIndex && c.wordLinks?.includes(wordIndex))
								(row.links ??= []).push(times.length);
							if (timing)
								times.push([
									wordTimeMs(metadata.timeFrom, timing.start),
									wordTimeMs(metadata.timeFrom, timing.end)
								]);
							runs.push({
								text,
								font,
								words,
								wordSource: basmala ? [1, 1, wordIndex] : undefined,
								...getInlineStyleFlagsForWordIndex(styles ?? [], wordIndex),
								edit: sourceRevision.editWords
									? JSON.stringify([c.id, id, '', wordIndex])
									: undefined
							});
						}
					}
				}
			}
			continue;
		}
		const source = c.alignmentMetadata;
		const originS =
			clips.length > 1 || !source ? timelineMsToSeconds(c.startTime) : source.timeFrom;
		const words = source?.words ?? [];
		// Un repère manquant laisse son emplacement vide. Garder la première occurrence.
		const byIndex: typeof words = [];
		if (timed) {
			for (const word of words) {
				const index = wordIndexInVerse(word.location, c.surah, c.verse);
				if (index !== null && index >= c.startWordIndex && index <= c.endWordIndex)
					byIndex[index - c.startWordIndex] ??= word;
			}
		}
		if (arabic) {
			const parts = c.getArabicRenderParts('preview', time, arabicStyles);
			const visible = parts.words ?? parts.text.split(/\s+/).filter(Boolean);
			const skip = Math.max(0, c.text.split(/\s+/).filter(Boolean).length - visible.length);
			let previousTimed = false;
			for (const [i, text] of visible.entries()) {
				const indexes = parts.sourceWordIndexes?.[i]?.map((n) => n - c.startWordIndex) ?? [
					i + skip
				];
				const flags = getInlineStyleFlagsForWordIndex(c.arabicInlineStyleRuns, indexes[0]);
				const timing = indexes.map((n) => byIndex[n]).filter(Boolean);
				// Une position absente ou ambiguë ne doit pas décaler les mots suivants.
				if (
					s['animation-13'] &&
					(timing.length !== indexes.length ||
						timing.some(
							(w, j) =>
								w.location &&
								w.location !== [c.surah, c.verse, c.startWordIndex + indexes[j] + 1].join(':')
						))
				)
					s['camera-block'] = true;
				if (i || index) runs.push({ text: ' ', font });
				const inner = i + 1 < visible.length && parts.verseEnds?.[i];
				const marker =
					inner &&
					verseMarker(s['verse-number-style'], inner, s['verse-number-use-text-color'] === false);
				const run: Run = {
					text: marker ? text.split('\u00A0')[0] : text,
					font,
					...flags,
					edit: sourceRevision.editWords
						? JSON.stringify([
								c.id,
								id,
								'',
								indexes[0] +
									(original instanceof SubtitleClip
										? c.startWordIndex - original.startWordIndex
										: 0)
							])
						: undefined
				};
				if (stretch && c.madd && indexes.length === 1) {
					for (const { word, letter, start, end } of c.madd.intervals) {
						if (word === c.startWordIndex + indexes[0] && c.startTime + start < c.endTime)
							(run.madds ??= []).push([
								letter,
								c.startTime + start,
								Math.min(c.endTime, c.startTime + end)
							]);
					}
					// Une page QPC dessine le mot en bloc. Seul le mot animé reprend ses lettres Hafs.
					if (
						font?.includes('QPC') &&
						run.madds?.some(([, a, b]) => b - a >= (stretch.maddMin ?? 500))
					) {
						const originalWord = c.text.trim().split(/\s+/)[indexes[0]];
						if (originalWord) {
							run.text = originalWord;
							run.font = 'Hafs';
						}
					}
				}
				if (s['word-phonetics'] || s['word-translation'])
					run.wordSource = [c.surah, c.verse, ...indexes.map((n) => c.startWordIndex + n)];
				if (timed && timing.length) {
					if (previousTimed && c.wordLinks?.includes(indexes[0]))
						(row.links ??= []).push(times.length);
					run.words = [times.length];
					times.push([
						wordTimeMs(originS, Math.min(...timing.map((w) => w.start))),
						wordTimeMs(originS, Math.max(...timing.map((w) => w.end)))
					]);
				}
				previousTimed = !!run.words;
				runs.push(run);
				if (marker)
					runs.push({
						...verseNumberRun(c, id, '', sourceRevision.editWords),
						text: '\u00A0' + marker,
						font: verseMarkerFont(s['verse-number-style']),
						words: run.words
					});
			}
			if (parts.suffix) {
				const marker = verseMarker(
					s['verse-number-style'],
					parts.verseEnds?.[visible.length - 1] ?? c.verse,
					s['verse-number-use-text-color'] === false
				);
				const suffix = marker ? ' ' + marker : parts.suffix;
				runs.push({
					text: s['verse-number-new-line'] ? '\n' + suffix.trimStart() : suffix,
					...verseNumberRun(c, id, '', sourceRevision.editWords),
					font: marker
						? verseMarkerFont(s['verse-number-style'])
						: (parts.suffixFontFamily ?? font),
					words: visible.length ? runs.at(-1)?.words : undefined
				});
			}
		} else {
			const tr = c.translations[id];
			if (!tr) continue;
			if (index && !runs.at(-1)?.text.endsWith('—') && !/[\u3040-\u9fff]/u.test(tr.text))
				runs.push({ text: ' ' });
			const verse = tr instanceof VerseTranslation ? tr : undefined;
			if (!verse && !sourceRevision.editWords && !tr.inlineStyleRuns?.length) {
				runs.push({ text: tr.getText() });
				continue;
			}
			const { prefix, suffix } = verse?.getFormattedTextParts(id, c, time, videoStyle) ?? {};
			const full = original instanceof SubtitleClip ? original.translations[id] : undefined;
			const offset =
				verse && full instanceof VerseTranslation ? verse.startWordIndex - full.startWordIndex : 0;
			const ranges =
				timed && verse
					? verse.getNormalizedWbwRanges(c.text.split(' ').filter(Boolean).length)
					: [];
			const links = new Map<number, number>();
			for (const i of [...new Set(ranges.map((r) => r.arabicWordIndex))].sort((a, b) => a - b)) {
				const w = byIndex[i];
				if (!w) continue;
				if (links.has(i - 1) && c.wordLinks?.includes(i)) (row.links ??= []).push(times.length);
				links.set(i, times.length);
				times.push([wordTimeMs(originS, w.start), wordTimeMs(originS, w.end)]);
			}
			// Le numéro reste attaché à l'extrémité où il est affiché, même en cas de fusion.
			const previous = clips[index - 1];
			if (
				pendingNumber &&
				(!(previous instanceof SubtitleClip) ||
					!continuesVerse(previous, c, c.startTime - previous.endTime))
			)
				pendingNumber = undefined;
			// Un seul préfixe pour les fragments du même verset fusionnés à l’écran.
			const label = (pendingNumber ? undefined : prefix) || suffix;
			if (label) {
				pendingNumber = { ...verseNumberRun(c, id, '', sourceRevision.editWords), text: label };
				if (prefix) runs.push(pendingNumber);
			}
			if (pendingNumber && !pendingNumber.words && links.size) {
				const anchor = suffix ? times.length - 1 : times.length - links.size;
				pendingNumber.words = [anchor];
			}
			for (const token of tokenizeTranslationText(tr.text)) {
				const i = token.wordIndex;
				if (i === null) {
					// L’espace inséré après un tiret sert uniquement à sélectionner le mot suivant.
					const text = runs.at(-1)?.text.endsWith('—') ? token.text.replace(/^ /, '') : token.text;
					if (text) runs.push({ text });
					continue;
				}
				runs.push({
					text: token.text,
					edit: sourceRevision.editWords ? JSON.stringify([c.id, id, '', i + offset]) : undefined,
					...getInlineStyleFlagsForWordIndex(tr.inlineStyleRuns ?? [], i),
					words: ranges
						.filter(
							(r) => i >= r.startUnitIndex && i <= r.endUnitIndex && links.has(r.arabicWordIndex)
						)
						.map((r) => links.get(r.arabicWordIndex)!)
				});
			}
			if (pendingNumber && suffix) runs.push(pendingNumber);
			if (c.isLastWordsOfVerse) pendingNumber = undefined;
		}
	}
	if (brackets) runs.push({ text: brackets.opening, font: 'QPC2BSML' });
	if (times.length) row.times = times;
}

const runStyles = [
	'font-family',
	'mushaf-style',
	'riwayah',
	'show-verse-number',
	'verse-number-style',
	'verse-number-use-text-color',
	'verse-number-new-line',
	'verse-number-keep-with-word',
	'show-decorative-brackets',
	'decorative-brackets-font-family',
	'salawat-as-symbol',
	'basmala-style',
	'istiadha-style'
] as const;
const pilotStyles = new Set<string>([
	...runStyles,
	'animation-13',
	'show-subtitles',
	'text-direction',
	'text-orientation',
	'word-phonetics',
	'word-translation'
]);

/**
 * @param {Project} project Projet ouvert. @param {Subtitle | SpeechClip} clip Occurrence listée.
 * @param {string} id Calque. @param {ReturnType<typeof speechReferences>} [references] Citations de la piste.
 * @param {VerseRange} [bounds] Versets retenus dans la plage d’export.
 * @returns {Run[]} Texte et cibles de l’aperçu au début du clip, sans calcul de géométrie.
 */
export function listCaptionRuns(
	project: Project,
	clip: Subtitle | SpeechClip,
	id: string,
	references?: ReturnType<typeof speechReferences>,
	bounds = project.detail.verseRange
): Run[] {
	const { videoStyle, timeline } = project.content;
	if (id === 'verse-number') {
		if (!(clip instanceof SubtitleClip)) return [];
		const global = videoStyle.getStylesOfTarget('global');
		if (!global.getEffectiveVisibilityOpacity('show-verse-number', undefined, clip.startTime))
			return [];
		const number = verseRange(project, clip.startTime);
		if (!number || number.first !== clip) return [];
		return [numberOverlayRun(number, bounds, global, clip.startTime, true)];
	}
	if (!videoStyle.doesTargetStyleExist(id)) return [];
	const target = videoStyle.getStylesOfTarget(id);
	const time = clip.startTime;
	const row: Layer = { id, styles: {}, z: 0, runs: [] };
	for (const key of runStyles) row.styles[key] = target.getEffectiveValue(key, clip.id, time);
	const source = { project, subtitles: timeline.getSubtitleTrack(), editWords: true };
	if (clip instanceof SpeechClip)
		speechContent(source, row, [clip], references ?? speechReferences([clip]), time);
	else content(source, row, [clip], time);
	return row.runs;
}

/** Lit les déclarations simples avec le même service que les contrôles V3.
 * @param {CaptionSource} source Révision de la scène.
 * @param {Layer} row Calque cible. @param {number|undefined} clip Référence. @param {number} time Temps absolu.
 * @returns {Values} Déclarations résolues, sans données de l'éditeur.
 */
function values(source: CaptionSource, row: Layer, clip: number | undefined, time: number): Values {
	const target = row.id;
	const styles = source.project.content.videoStyle.getStylesOfTarget(target);
	const shared =
		!source.preview &&
		!source.animated.has(target) &&
		(clip === undefined || !styles.overrides[clip]);
	const cached = shared && source.staticValues.get(target);
	if (cached) return Object.assign(row.styles, cached);
	const result = row.styles;
	for (const category of source.pilotCategories ?? styles.categories)
		for (const item of category.styles) {
			const k = item.id as StyleName;
			if (item.valueType === 'composite') continue;
			if (
				category.id === 'effects' &&
				k !== 'effects-enable' &&
				k !== 'opacity' &&
				!result['effects-enable']
			)
				continue;
			if (
				target === 'global' &&
				!/^(overlay-|background-overlay-|anti-collision|spacing|video-frame-)/.test(k)
			)
				continue;
			const preview = source.preview?.(item, clip);
			if (item.valueType === 'animation') {
				projectAnimation(result, item, styles.getEffectiveValue(k, clip, time), preview);
				continue;
			}
			if (preview !== undefined) {
				result[k] = preview;
				continue;
			}
			source.curve(row, item, styles.getEffectiveKeyframes(k, clip));
			result[k] =
				k === 'show-subtitles' || k === 'overlay-enable' || k === 'video-frame-enable'
					? styles.getEffectiveVisibilityOpacity(k, clip, time)
					: styles.getEffectiveValue(k, clip, time);
		}
	// Les numéros, le CSS et les styles de discours modifient ensuite chaque calque séparément.
	if (shared) source.staticValues.set(target, { ...result });
	return result;
}

/** Prépare les calques visibles entre deux événements du projet, indépendamment du curseur.
 * @param {CaptionSource} source Révision de la scène.
 * @param {boolean} pilotOnly Préparer uniquement la piste de lecture.
 * @param {number} time Temps absolu. @param {Subtitle|undefined} active Sous-titre affiché.
 * @param {Subtitle|undefined} bg Clip de fond. @param {string[]} targets Cibles.
 * @param {number[]} size Résolution logique. @returns {Layer[]} Calques triés par profondeur.
 */
function layers(
	source: CaptionSource,
	time: number,
	active: Subtitle | SpeechClip | undefined,
	bg: Subtitle | SpeechClip | undefined,
	targets: string[],
	size: number[],
	pilotOnly: boolean
): Layer[] {
	// Dans un silence, réutiliser le curseur sauf à la borne ambiguë d'un clip de durée nulle.
	const context = source.verseIndex === -1 && bg?.startTime !== time ? bg : active;
	const rows: Layer[] = pilotOnly ? [] : nativeDecorations(source, time, context);
	for (const id of targets) {
		// Les intervalles sont visités dans l'ordre. Seul le dernier groupe de chaque piste est utile.
		const key = active && 'visualMerges' in active && active.visualMerges[id];
		const cached = source.merges.get(id);
		const current =
			cached && key === cached.group.groupId && time < cached.group.endTime ? cached : undefined;
		if (current && !source.animated.has(id) && !source.animated.has('arabic')) {
			if (current.row.runs.length || current.row.background) rows.push(current.row);
			continue;
		}
		const merged =
			current?.group ??
			(key && active ? source.subtitles.getVisualMergeGroupForClipId(active.id, id) : null);
		const ref = merged?.firstClip ?? active;
		const row: Layer = { id, styles: {}, z: source.z(id), runs: [], subtitle: true };
		const s = values(source, row, ref?.id ?? bg?.id, time);
		if (s['animation-13']) {
			if (parseAnimation(s['animation-13'])?.enabled === false) delete s['animation-13'];
			else {
				delete s['animation-12'];
				if (ref && 'alignmentMetadata' in ref && ref.needsWbwTimestampReview)
					s['camera-block'] = true;
			}
		}
		if (pilotOnly && !s['animation-13']) continue;
		const timingMode = s['background-timing'];
		if (s['background-enable'] || s['border-enable']) {
			if (timingMode === 'custom-timing') {
				if (!source.project.content.timeline.getCustomClipTrack()?.hidden) {
					const ranges = normalizeTimedOverlayRanges(s['time-ranges']);
					if (ranges.length) row.background = ranges.map((r) => [r.startTime, r.endTime]);
				}
			} else {
				// Le moteur gère le fondu du sous-titre, sans ajouter celui des plages manuelles.
				row.background = [];
			}
		}
		if (ref && (merged || id === 'arabic' || ref.translations[id])) {
			const timing = subtitleTiming(ref, source.ayahs, merged);
			row.ranges = [timing.range];
			if (timing.ayah && animationKeys.some((key) => s[key])) row.ayah = timing.ayah;
			if (ref instanceof SpeechClip && source.references) {
				const clips = merged?.clips.filter(
					(clip): clip is SpeechClip => clip instanceof SpeechClip
				) ?? [ref];
				speechContent(source, row, clips, source.references.get(id)!, time);
			} else if (!(ref instanceof SpeechClip)) {
				const sources = merged
					? getMergedClipsWithoutWordOverlap(
							merged.clips.filter(
								(clip): clip is SubtitleClip =>
									clip instanceof SubtitleClip && (id === 'arabic' || !!clip.translations[id])
							),
							source.localTranslations
						)
					: undefined;
				const shared = !!sources && id !== 'arabic' && hasSharedMergedTranslation(sources, id);
				content(
					source,
					row,
					sources ? (shared ? sources.slice(-1) : sources) : [ref],
					time,
					shared
				);
			}
		}
		if (!row.runs.length && timingMode === 'follow-subtitles') continue;
		if (merged) source.merges.set(id, { group: merged, row });
		if (row.runs.length || row.background) rows.push(row);
	}
	if (pilotOnly) return rows.filter((row) => !source.project.content.layerFlags[row.id]?.hidden);
	const { schedule } = source;

	const media = schedule.findLast(
		({ clip, start, end, trackId }) =>
			source.z('track:' + trackId) < 0 &&
			!clip.adjustments.naturalSize &&
			time >= start &&
			(time < end || end === 0)
	)?.clip;
	const global: Layer = { id: 'global', z: source.z('overlay'), runs: [], styles: {} };
	const styles = values(source, global, media?.id, time);
	if (styles['overlay-zones']) {
		global.zones = readZones(styles['overlay-zones']).map((styles) => ({ styles }));
		delete styles['overlay-zones'];
	}
	rows.push(global);
	const globals = source.project.content.videoStyle.getStylesOfTarget('global');
	const wave = globals.findStyle('audio-visualizer-enable');
	if (wave?.value || wave?.keyframes.length) {
		const id = 'audio-visualizer';
		const row: Layer = { id, z: source.z(id), runs: [], styles: {} };
		for (const item of globals.categories.find((category) => category.id === id)!.styles) {
			const key = item.id as StyleName;
			source.curve(row, item, globals.getEffectiveKeyframes(key));
			row.styles[key] = globals.getEffectiveValue(key, undefined, time);
		}
		rows.push(row);
	}
	if (
		styles['video-frame-enable'] ||
		source.project.content.videoStyle.getStylesOfTarget('global').findStyle('video-frame-enable')
			?.keyframes.length
	)
		rows.push({
			id: 'video-frame',
			curves: global.curves,
			z: source.z('video-frame'),
			runs: [],
			styles
		});
	for (const row of rows) {
		if (!row.ranges && !row.subtitle && animationKeys.some((key) => row.styles[key]))
			row.span = [0, source.end];
		if (
			row.curves &&
			(row.styles['custom-css'] || row.styles['background-css'] || row.styles['overlay-custom-css'])
		) {
			// Les déclarations CSS explicites priment sur les réglages animés.
			const base = row.styles;
			row.styles = Object.create(base);
			applyNativeCss(row, size);
			for (const key of Object.keys(row.styles)) delete row.curves[key];
			row.styles = Object.assign(base, row.styles);
		} else applyNativeCss(row, size);
		const reading = row.times?.length && readingStyles(row.styles['animation-11']);
		if (reading) {
			Object.assign(row.styles, reading);
			if (row.curves) delete row.curves['text-color'];
		}
		if (
			row.styles[
				row.id === 'arabic' ? 'verse-number-use-text-color' : 'verse-number-use-translation-color'
			]
		) {
			row.styles['verse-number-color'] = row.styles['text-color'];
			if (row.curves?.['text-color']) row.curves['verse-number-color'] = row.curves['text-color'];
			else if (row.curves) delete row.curves['verse-number-color'];
		}
	}
	// Le SVG et le filtre partagent le style de composition mais restent déplaçables séparément.
	delete styles['overlay-custom-css'];
	if (styles['overlay-svg']) {
		rows.push({
			id: 'overlay-svg',
			curves:
				styles['overlay-enable'] && global.curves?.['overlay-opacity']
					? { opacity: global.curves['overlay-opacity'] }
					: undefined,
			z: source.z('overlay-svg'),
			runs: [],
			styles: {
				bitmap: styles['overlay-svg'],
				stretch: true,
				opacity: Number(styles['overlay-enable']) * Number(styles['overlay-opacity'] ?? 1)
			}
		});
		delete styles['overlay-svg'];
	}
	const flags = source.project.content.layerFlags;
	if (flags.overlay?.hidden) {
		styles['overlay-enable'] = 0;
		if (global.curves) delete global.curves['overlay-enable'];
	}
	return rows
		.filter(
			(row) =>
				row.id === 'global' ||
				!flags[row.id.replace(/^(surah-name|reciter-name):arabic$/, '$1')]?.hidden
		)
		.sort((a, b) => a.z - b.z)
		.flatMap((row) =>
			row.subtitle && row.styles['animation-12'] ? [...subtitleEchoLayers(row), row] : row
		);
}

/** @param {Clip} clip Segment affiché. @param {Map<number,[number,number]>} ayahs Plages des occurrences.
 * @param {object|null} merged Groupe visuel de cette cible.
 * @returns {{range:[number,number],ayah:[number,number]|undefined}} Horloges communes à la scène et à l’inspecteur. */
export function subtitleTiming(
	clip: Clip,
	ayahs: Map<number, [number, number]>,
	merged?: { firstClip: Clip; lastClip: Clip; startTime: number; endTime: number } | null
): { range: [number, number]; ayah: [number, number] | undefined } {
	const range = merged ?? clip;
	const first = ayahs.get(merged?.firstClip.id ?? clip.id);
	const last = merged ? ayahs.get(merged.lastClip.id) : first;
	return {
		range: [range.startTime, range.endTime],
		ayah: first && last ? [first[0], last[1]] : undefined
	};
}

/** @param {readonly Clip[]} clips Timeline order, including repeated recitations.
 * @returns {Map<number,[number,number]>} Shared bounds of each distinct occurrence in milliseconds. */
export function ayahRanges(clips: readonly Clip[]): Map<number, [number, number]> {
	const ayahs = new Map<number, [number, number]>();
	let previous: SubtitleClip | undefined;
	for (const clip of clips) {
		if (clip instanceof SubtitleClip) {
			const range =
				previous && continuesVerse(previous, clip, clip.startTime - previous.endTime)
					? ayahs.get(previous.id)
					: undefined;
			if (range) range[1] = clip.endTime;
			ayahs.set(clip.id, range ?? [clip.startTime, clip.endTime]);
			previous = clip;
		} else previous = undefined;
	}
	return ayahs;
}

/** Conserve les groupes et les horloges de lecture indépendamment de la page affichée.
 * @param {Project} project Projet affiché.
 * @param {SceneSource['preview']} [preview] Valeurs temporaires de la bibliothèque.
 * @returns {Layer[] | undefined} Piste pilote allégée, sans les autres calques ni les styles de rendu.
 */
export function nativePilot(
	project: Project,
	preview?: SceneSource['preview']
): Layer[] | undefined {
	const env = preview?.camera?.environment ?? project.content.environment;
	const { videoStyle, layerFlags, timeline } = project.content;
	if (
		(env.kind === 'staticScene' &&
			(env.mode !== 2 || (!env.parallax && !env.parameters?.parallax?.length))) ||
		(env.mode === 1 && !env.opacity && !env.parameters?.opacity?.length) ||
		(!env.follow && !env.parameters?.follow?.length) ||
		layerFlags[env.pilot]?.hidden ||
		(env.pilot === 'arabic'
			? timeline.getSubtitleTrack().hidden
			: timeline.translations[env.pilot]?.hidden)
	)
		return;
	const styles = videoStyle.getStylesOfTarget(env.pilot);
	const camera = styles.findStyle('animation-13');
	const animation = parseAnimation(camera?.value);
	// Une carte survolée ou une surcharge locale peut activer une caméra absente du style commun.
	if (
		!camera ||
		((!animation || animation.enabled === false || animation.camera?.transition === 1) &&
			!camera.keyframes.length &&
			!Object.values(styles.overrides).some((local) => local['animation-13']) &&
			!Object.values(styles.overrideKeyframes).some((local) => local['animation-13']?.length) &&
			(!preview || !timeline.getSubtitleTrack().clips.some((clip) => preview(camera, clip.id))))
	)
		return;
	const path: Layer[] = [];
	for (const { rows } of nativeCaptions(
		project,
		30,
		undefined,
		undefined,
		preview,
		false,
		'pilot'
	)) {
		const r = rows[0];
		if (!r?.ranges || !r.runs.length || path.at(-1)?.sequence === r.sequence) continue;
		const { id, z, ranges, sequence, times, links, styles, curves } = r;
		path.push({
			id,
			z,
			ranges,
			sequence,
			times,
			links,
			curves,
			styles: {
				'animation-13': styles['animation-13'],
				'show-subtitles': styles['show-subtitles'],
				'text-direction': styles['text-direction'],
				speech: styles.speech,
				'camera-block': styles['camera-block']
			},
			runs: r.runs.map(({ text, words, font, verse }) => ({ text, words, font, verse }))
		});
	}
	return path;
}

/** Fige le montage et les courbes partagées entre l'aperçu et l'export.
 * @param {Project} project Révision à afficher.
 * @param {number} fps Cadence de la vidéo.
 * @param {[number, number, 'neighbors'?]} [range] Fenêtre en ms, avec voisins 3D pour le lecteur.
 * @param {SceneSource['preview']} [preview] Temporary values supplied only by the viewer.
 * @param {boolean} [editWords] Inclure les cibles de l’outil de mise en forme.
 * @param {Interval & { skipRanges?: Interval[], cameraRanges?: TimeRange[] }} [bounds] Limites d’export et segments conservés.
 * @param {Layer[] | number | 'pilot'} [pilot] Trajectoire autonome, révision du lecteur ou préparation du pilote seul.
 * @returns {object[]} Intervalles et images clés en temps absolu.
 */
export function nativeCaptions(
	project: Project,
	fps = 30,
	range?: [number, number, 'neighbors'?],
	bounds?: Interval & { skipRanges?: Interval[]; cameraRanges?: TimeRange[] },
	preview?: SceneSource['preview'],
	editWords = false,
	pilot?: Layer[] | number | 'pilot'
) {
	const pilotOnly = pilot === 'pilot';
	const env = preview?.camera?.environment ?? project.content.environment;
	const rate = frameRate(fps);
	const { videoStyle: video, timeline, projectTranslation } = project.content;
	const schedule = pilotOnly ? [] : videoSchedule(project);
	const subtitles = timeline.getSubtitleTrack();
	const global = video.getStylesOfTarget('global');
	const dim = global.findStyle('video-dimension')!.value as { width: number; height: number };
	const size = previewSize(dim);
	let targets = [
		...(subtitles.hidden ? [] : ['arabic']),
		...projectTranslation.addedTranslationEditions
			.map((e) => e.name)
			.filter((id) => !timeline.translations[id]?.hidden && video.doesTargetStyleExist(id))
	];
	if (pilotOnly) targets = targets.filter((id) => id === env.pilot);
	const subs = (subtitles.clips as Clip[])
		.filter(
			(c): c is Subtitle | SpeechClip =>
				c instanceof SpeechClip || c instanceof SubtitleClip || c instanceof PredefinedSubtitleClip
		)
		.sort((a, b) => a.startTime - b.startTime);
	// Réutiliser le curseur pour les numéros uniquement si les indices et les intervalles coïncident.
	const ordered =
		!pilotOnly &&
		project.kind !== 'speech' &&
		subs.length === subtitles.clips.length &&
		subs.every((c, i) => c === subtitles.clips[i] && (!i || subs[i - 1].endTime <= c.startTime));
	const custom = pilotOnly
		? []
		: timeline.tracks
				.filter((t) => t.type === TrackType.CustomClip && !t.hidden)
				.flatMap((t) => t.clips.filter((c): c is CustomClip => c instanceof CustomClip));
	const order = getOverlayLayerOrder(project.content);
	const filter = order.indexOf('overlay');
	const depth = new Map(order.map((id, i) => [id, i - filter]));
	let startTime = 0,
		endTime = 0;
	// Les traductions et les réglages par clip peuvent déplacer les limites de chaque citation.
	const references =
		project.kind === 'speech' ? new Map<string, ReturnType<typeof speechReferences>>() : undefined;
	if (references) {
		const clips = subs.filter((clip): clip is SpeechClip => clip instanceof SpeechClip);
		const ranges =
			bounds && (bounds.cameraRanges ?? [{ start: bounds.startTime, end: bounds.endTime }]);
		for (const id of targets) references.set(id, speechReferences(clips, ranges, project, id));
	}
	const source: CaptionSource = {
		// Sélectionner une seule fois les styles qui déterminent le texte et les groupes du pilote.
		pilotCategories: pilotOnly
			? video.getStylesOfTarget(env.pilot).categories.map(({ id, styles }) => ({
					id,
					styles: styles.filter((style) => pilotStyles.has(style.id))
				}))
			: undefined,
		ayahs: ayahRanges(subs),
		merges: new Map(),
		animated: new Set(),
		staticValues: new Map(),
		localTranslations: new Set(
			projectTranslation.addedTranslationEditions
				.filter((e) => e.source === 'srt-import')
				.map((e) => e.name)
		),
		end: Math.max(timeline.getLongestTrackDuration().ms, bounds?.endTime ?? 0),
		preview,
		editWords,
		/** Limite la courbe au plan en gardant les deux voisines nécessaires à l'interpolation.
		 * @param {Pick<Layer,'curves'>} row Calque cible. @param {Style|undefined} style Propriété.
		 * @param {StyleKeyframe[]} [keys] Courbe locale ou globale. @param {string} [name] Clé native.
		 * @param {number} [factor] Conversion d'unité. @returns {void} */
		curve(row, style, keys = style?.keyframes, name = style?.id, factor = 1) {
			if (
				!name ||
				!keys ||
				keys.length < 2 ||
				keys[0].time >= endTime ||
				keys[keys.length - 1].time <= startTime ||
				!continuous(style, keys)
			)
				return;
			const first = Math.max(0, upperBound(keys, startTime) - 1);
			const last = upperBound(keys, endTime);
			const points = keys.slice(first, last + (keys[last - 1]?.time === endTime ? 0 : 1));
			row.curves ??= {};
			row.curves[name] = points.map(({ time, value }) => [
				time,
				typeof value === 'number' ? value * factor : String(value)
			]);
			if (keys[0].easing) row.curves[name][0][2] = keys[0].easing;
		},
		project,
		references,
		subtitles,
		schedule,
		custom,
		bounds: VerseRange.forVideo(
			subs.filter((c): c is SubtitleClip => c instanceof SubtitleClip),
			{
				videoStartTime: bounds?.startTime ?? 0,
				videoEndTime: bounds?.endTime ?? 0,
				skipRanges: bounds?.skipRanges
			}
		),
		/** Résout la profondeur du calque dans cette scène.
		 * @param {string} id Identifiant du calque.
		 * @returns {number} Profondeur native.
		 */
		z(id) {
			return depth.get(id)!;
		}
	};
	const ids =
		project.kind === 'speech'
			? targets.flatMap((id) => [id, id + '-quran', id + '-citation'])
			: targets;
	const steps = (pilotOnly ? ids : [...ids, 'global']).flatMap((id) => {
		const styles = video.getStylesOfTarget(id);
		if (
			Object.keys(styles.overrideKeyframes).length ||
			styles.categories.some((c) => c.styles.some((style) => style.keyframes.length))
		) {
			source.animated.add(id);
			if (project.kind === 'speech') source.animated.add(id.replace(/-(quran|citation)$/, ''));
		}
		const base = styles.categories.flatMap((c) =>
			c.styles.flatMap((style) => discreteTimes(style))
		);
		return base.concat(
			Object.values(styles.overrideKeyframes).flatMap((local) =>
				Object.entries(local).flatMap(([name, keys]) => {
					const style = styles.findStyle(name as StyleName);
					return style ? discreteTimes(style, keys) : [];
				})
			)
		);
	});
	const cuts = [
		...new Set([
			0,
			...(pilotOnly
				? subs.map((c) => c.startTime)
				: timeline.tracks.flatMap((t) => t.clips.flatMap((c) => [c.startTime, c.endTime]))),
			...schedule.flatMap(({ start, end }) => [start, end]),
			...steps,
			...custom.flatMap((c) => c.category?.styles.flatMap((style) => discreteTimes(style)) ?? [])
		])
	].sort((a, b) => a - b);
	let cursor = 0;
	// Conserve les bornes réelles des clips pour les fondus et le surlignage mot par mot.
	const environment =
		!pilotOnly &&
		(env.kind !== 'staticScene' || env.mode === 2) &&
		(env.mode !== 1 || env.opacity > 0 || env.parameters?.opacity?.length)
			? { ...nativeEnvironment(env), preview: !!preview?.camera?.environment }
			: undefined;
	const path = environment && range ? (pilot ?? nativePilot(project, preview)) : undefined;
	const previewCamera = source.preview?.camera?.cameraMotion;
	const camera = pilotOnly
		? []
		: (previewCamera ?? project.content.cameraMotion).flatMap((fx) => {
				if (!fx.enabled) return [];
				// Seuls les mouvements ajoutés par la carte tournent en boucle, même sur un projet long.
				const audition = previewCamera && !project.content.cameraMotion.includes(fx);
				// Les balayages ont besoin d'une durée courte. Les oscillations restent continues.
				const sweep = audition && ['zoomIn', 'zoomOut', 'pan', 'roll', 'spin'].includes(fx.kind);
				const ranges = audition
					? [
							{
								startTime: 0,
								endTime: fx.end === null ? (sweep ? 4000 : 2147483647) : fx.end - fx.start
							}
						]
					: screenRanges(fx, source.end, true);
				// Le zoom sans retour se met en pause entre les plages, sans cumuler les cadrages.
				const pause =
					fx.keepZoom && (fx.kind === 'zoomIn' || fx.kind === 'zoomOut') && ranges.length > 1;
				const spans = pause
					? [
							{
								startTime: ranges[0].startTime,
								endTime:
									ranges[0].startTime + ranges.reduce((sum, r) => sum + r.endTime - r.startTime, 0)
							}
						]
					: ranges;
				return spans.map(({ startTime, endTime }) => ({
					...fx,
					curves: undefined,
					parameters: undefined,
					speed: nativeParameter(fx, 'speed', fx.speed),
					hold: nativeParameter(fx, 'hold', fx.hold),
					damping: nativeParameter(fx, 'damping', fx.damping),
					direction: nativeParameter(fx, 'direction', fx.direction),
					x: fx.curves?.x ?? nativeParameter(fx, 'x', fx.x),
					y: fx.curves?.y ?? nativeParameter(fx, 'y', fx.y),
					z: fx.curves?.z ?? fx.z,
					pitch: fx.curves?.pitch ?? fx.pitch,
					yaw: fx.curves?.yaw ?? fx.yaw,
					fov: fx.curves?.fov ?? fx.fov,
					zoom: fx.curves?.zoom ?? fx.zoom,
					rotation: fx.curves?.rotation ?? nativeParameter(fx, 'rotation', fx.rotation),
					...(pause ? { zoom_ranges: ranges.map((r) => [r.startTime, r.endTime]) } : {}),
					...(audition ? { preview: true } : {}),
					pivot_x: fx.curves?.pivotX ?? nativeParameter(fx, 'pivotX', fx.pivotX),
					pivot_y: fx.curves?.pivotY ?? nativeParameter(fx, 'pivotY', fx.pivotY),
					edge_blur: nativeParameter(fx, 'edgeBlur', fx.edgeBlur, 100),
					start: startTime,
					end: endTime,
					intensity: fx.keys.length ? fx.keys : fx.intensity
				}));
			});
	// L’export arrondit à la microseconde, alors que les clips peuvent garder plus de décimales.
	const cameraRanges =
		bounds &&
		(bounds.cameraRanges ?? [{ start: bounds.startTime, end: bounds.endTime }]).map(
			({ start, end }) => ({
				start: timelineMs(start),
				end: end && Number.isFinite(end) ? timelineMs(end) : Infinity
			})
		);
	const firstCut = range
		? Math.max(
				0,
				cuts.findLastIndex((t) => t <= range[0])
			)
		: 0;
	const limit = range ? cuts.findIndex((t) => t >= range[1]) : -1;
	const indices: number[] = [];
	for (let i = firstCut; i < (limit < 0 ? cuts.length : limit); i++) indices.push(i);
	if (range?.[2] === 'neighbors') {
		// Le moteur consulte la scène à 1,01 ms de la jonction, même si le trajet dépasse la page.
		const extra = new Set<number>();
		for (const side of [0, 1]) {
			const clip =
				side === 0
					? subs.find((c) => c.endTime > range[0])
					: subs.findLast((c) => c.startTime < range[1]);
			if (!clip || clip.startTime >= range[1] || clip.endTime <= range[0]) continue;
			for (const id of targets) {
				const group =
					'visualMerges' in clip && clip.visualMerges[id]
						? subtitles.getVisualMergeGroupForClipId(clip.id, id)
						: null;
				const ref = group?.firstClip ?? clip;
				const edge = side === 0 ? ref.startTime : (group ?? clip).endTime;
				const time = edge + (side === 0 ? -1.01 : 1.01);
				if (
					time < 0 ||
					time >= subs[subs.length - 1].endTime ||
					(time >= range[0] && time < range[1])
				)
					continue;
				const styles = video.getStylesOfTarget(id);
				if (
					!styles.getEffectiveValue('animation-13', ref.id, edge) &&
					!styles.getEffectiveKeyframes('animation-13', ref.id).length
				)
					continue;
				const index = cuts.findLastIndex((t) => t <= time);
				if (index >= 0 && (index < firstCut || (limit >= 0 && index >= limit))) extra.add(index);
			}
		}
		if (extra.size) {
			indices.push(...extra);
			indices.sort((a, b) => a - b);
		}
	}
	return indices.map((index, i) => {
		const start = cuts[index];
		const end = cuts[index + 1] ?? 2147483647;
		while (cursor + 1 < subs.length && subs[cursor + 1].startTime <= start) cursor++;
		const bg = subs[cursor];
		const active = bg && start >= bg.startTime && start < bg.endTime ? bg : undefined;
		if (ordered) source.verseIndex = active ? cursor : -1;
		startTime = start;
		endTime = end;
		const rows = layers(source, start, active, bg, targets, size, pilotOnly);
		for (const row of rows) {
			if (!row.styles['animation-13']) continue;
			if (environment?.preview && row.id === env.pilot) row.styles['preview-motion'] ??= 13;
			const span = row.ranges?.[0];
			// Une fusion garde l’indice de son premier clip, même en arrivant en milieu de groupe.
			if (row.sequence === undefined) {
				let first = cursor;
				while (span && first > 0 && subs[first].startTime > span[0]) first--;
				row.sequence = first;
			}
			if (span && cameraRanges) {
				// Une coupe interne au même sous-titre ne doit pas isoler ses deux extrémités.
				const a = timelineMs(span[0]);
				const b = timelineMs(span[1]);
				const first = cameraRanges.find((r) => r.end > a && r.start < b);
				const last = cameraRanges.findLast((r) => r.end > a && r.start < b);
				if (!first || !last) continue;
				// Le moteur relie aussi les clips séparés par un silence de 1 ms au plus.
				const merge = source.merges.get(row.id);
				const count = merge?.row === row ? merge.group.clips.length : 1;
				const prev = timelineMs(subs[row.sequence - 1]?.endTime ?? span[0]);
				const next = timelineMs(subs[row.sequence + count]?.startTime ?? span[1]);
				if (first.start >= a || (a - prev <= 1000 && first.start >= prev))
					row.styles['camera-no-prev'] = true;
				if (last.end <= b || (next - b <= 1000 && last.end <= next))
					row.styles['camera-no-next'] = true;
			}
		}
		return {
			...(i === 0 && environment ? { environment } : {}),
			...(i === 0 && typeof path === 'number' ? { camera_path_id: path } : {}),
			...(i === 0 && Array.isArray(path) ? { camera_path: path } : {}),
			...(i === 0 && camera.length ? { camera_motion: camera } : {}),
			start,
			end,
			size,
			output: [dim.width, dim.height],
			...rate,
			rows
		};
	});
}
