import type { SpeechClip } from '$lib/classes/SpeechClip.svelte';
import {
	formatVerseNumberNumerals,
	getInlineStyleFlagsForWordIndex,
	tokenizeTranslationText,
	VerseTranslation
} from '$lib/classes/Translation.svelte';
import {
	MARKER_REGEX,
	parseQuranTranscriptReference,
	type QuranTranscriptReference
} from '$lib/services/TranscriptMarkup';
import { isWordByWordVisualEnabled } from '$lib/services/StyleVisualResolver';
import { getDecorativeBracketGlyphs } from './decorativeBrackets';
import type { Layer, Run, Values } from './nativeCaptions';
import type { SceneSource } from './nativeDecorations';
import { collapseSalawatDisplaySegments } from './salawat';
import {
	translatedParts,
	getTranscriptReferenceRenderParts,
	getTranscriptReferenceWordOffset,
	type TranscriptReferenceRenderPart
} from './transcriptReferences';

type SpeechReferences = {
	first: Map<string, number>;
	continuations: Set<string>;
};

/**
 * Indexe les citations sans reparcourir toute la piste à chaque image.
 * @param {SpeechClip[]} clips Sous-titres ordonnés.
 * @returns {SpeechReferences} Premières occurrences et bornes de versets découpés.
 */
export function speechReferences(clips: SpeechClip[]): SpeechReferences {
	const first = new Map<string, number>();
	const continuations = new Set<string>();
	for (const [i, clip] of clips.entries()) {
		for (const match of clip.text.matchAll(MARKER_REGEX)) {
			const ref = parseQuranTranscriptReference(match[1]);
			if (!ref) continue;
			const key = ref.surah + ':' + ref.verse;
			if (!first.has(key)) first.set(key, clip.id);
			if (!ref.startWord || i === 0 || clip.text.slice(0, match.index).trim()) continue;
			const previous = clips[i - 1];
			const marker = previous.text.match(/\{\{([^{}]+)\}\}\s*$/);
			const end = marker && parseQuranTranscriptReference(marker[1]);
			if (
				end?.surah === ref.surah &&
				end.verse === ref.verse &&
				end.endWord === ref.startWord - 1
			) {
				continuations.add(previous.id + ':end');
				continuations.add(clip.id + ':start');
			}
		}
	}
	return { first, continuations };
}

const inlineKeys = [
	'font-family',
	'font-size',
	'font-weight',
	'enable-italic',
	'letter-spacing',
	'word-spacing',
	'text-transform',
	'text-color',
	'text-neon-enable',
	'text-neon-color',
	'text-intensity',
	'text-glow-enable',
	'text-glow-color',
	'text-glow-blur',
	'opacity',
	'blur',
	'contrast',
	'brightness',
	'verse-number-color',
	'show-verse-number',
	'verse-number-numeral-system',
	'verse-number-format',
	'verse-number-position',
	'mushaf-style',
	'show-decorative-brackets',
	'decorative-brackets-font-family'
] as const;

/**
 * Résout une catégorie au temps de la scène, y compris les surcharges du clip.
 * @param {SceneSource} source Révision explicite.
 * @param {Layer} row Paragraphe original ou traduction.
 * @param {number} clipId Identifiant du sous-titre.
 * @param {number} time Temps absolu en millisecondes.
 * @param {'quran'|'citation'} category Type de contenu.
 * @returns {{prefix:string,values:Values}} Clés pour le cache de rendu et valeurs courantes.
 */
function inlineStyles(
	source: SceneSource,
	row: Layer,
	clipId: number,
	time: number,
	category: 'quran' | 'citation'
) {
	const prefix = clipId + ':' + category + ':';
	const target = source.project.content.videoStyle.getStylesOfTarget(row.id + '-' + category);
	const values: Values = {};
	for (const key of inlineKeys) {
		const value = target.getEffectiveValue(key, clipId, time, source.fade);
		values[key] = value;
		if (value !== undefined) row.styles[prefix + key] = value;
	}
	return { prefix, values };
}

/**
 * Détermine le numéro d'une première citation traduite.
 * @param {QuranTranscriptReference} reference Ancre du texte original.
 * @param {number} clipId Identifiant du sous-titre.
 * @param {Values} styles Styles Quran de l'édition.
 * @param {SpeechReferences} refs Index de la scène.
 * @returns {string} Numéro formaté, vide pour une continuation.
 */
function translatedNumber(
	reference: QuranTranscriptReference,
	clipId: number,
	styles: Values,
	refs: SpeechReferences
): string {
	const { surah, verse, startWord } = reference;
	if (
		!styles['show-verse-number'] ||
		(startWord ?? 1) !== 1 ||
		refs.first.get(surah + ':' + verse) !== clipId
	)
		return '';
	const numerals = String(styles['verse-number-numeral-system']);
	return String(styles['verse-number-format'] ?? '<number>. ')
		.replaceAll('<surah>', formatVerseNumberNumerals(surah, numerals))
		.replaceAll('<number>', formatVerseNumberNumerals(verse, numerals));
}

/**
 * Construit les fragments natifs et les correspondances temporelles de la parole.
 * @param {SceneSource} source Révision de la scène.
 * @param {Layer} row Paragraphe à remplir.
 * @param {SpeechClip[]} clips Sous-titres du groupe visuel.
 * @param {SpeechReferences} refs Références de la piste.
 * @param {number} time Temps média.
 * @returns {void} Fragments et timings prêts pour le moteur partagé.
 */
export function speechContent(
	source: SceneSource,
	row: Layer,
	clips: SpeechClip[],
	refs: SpeechReferences,
	time: number
): void {
	const { id, styles } = row;
	const original = id === 'arabic';
	styles.speech = true;
	if (original) styles['text-direction'] = styles['text-orientation'] !== 'ltr';
	const timed = isWordByWordVisualEnabled((key) => styles[key] as string | boolean | number);
	const times: number[][] = [];
	const runs: Array<Run & { referenceType?: string }> = [];
	for (const clip of clips) {
		const translation = original ? undefined : clip.translations[id];
		if (!original && !translation) continue;
		const tr = translation instanceof VerseTranslation ? translation : undefined;
		const text = original ? clip.text : (tr?.text ?? translation?.getText() ?? '');
		const quran = clip.text.includes('{{')
			? inlineStyles(source, row, clip.id, time, 'quran')
			: undefined;
		const q = quran?.values ?? {};
		const parts: TranscriptReferenceRenderPart[] = (original
			? getTranscriptReferenceRenderParts(
					text,
					String(q['mushaf-style']),
					String(q['font-family']),
					Boolean(q['show-verse-number'])
				)
			: tr?.isStructuredTranslation
				? translatedParts(source.project.content.projectTranslation, clip, id, tr)
				: null) ?? [{ text, isQuran: false, isCitation: false, extraCss: '' }];
		const citation = parts.some((part) => part.isCitation)
			? inlineStyles(source, row, clip.id, time, 'citation')
			: undefined;
		const resolved = original ? text : parts.map((p) => p.text).join('');
		const flags = original ? clip.arabicInlineStyleRuns : tr?.inlineStyleRuns;
		const words = timed ? (clip.alignmentMetadata?.words ?? []) : [];
		const links = tr && words.length ? tr.getNormalizedWbwRanges(words.length) : [];
		const start = times.length;
		if (original || links.length)
			for (const word of words)
				times.push([clip.startTime + word.start * 1000, clip.startTime + word.end * 1000]);
		if (runs.length && !/\s$/.test(runs.at(-1)!.text) && !/^\s/.test(resolved))
			runs.push({ text: ' ' });
		let current = 0;
		for (const [index, part] of parts.entries()) {
			const prefix = part.isQuran ? quran?.prefix : part.isCitation ? citation?.prefix : undefined;
			const base = {
				part: prefix,
				referenceType: part.isQuran ? 'quran' : part.isCitation ? 'citation' : undefined,
				font: part.font
			};
			const offset = getTranscriptReferenceWordOffset(resolved, part);
			const brackets =
				original && part.isQuran && q['show-decorative-brackets']
					? getDecorativeBracketGlyphs(String(q['decorative-brackets-font-family']))
					: null;
			const number =
				!original && part.quranReference
					? translatedNumber(part.quranReference, clip.id, q, refs)
					: '';
			const before = q['verse-number-position'] !== 'after';
			const fragment: Run[] = [];
			const tokens = part.words
				? part.words.map((text, wordIndex) => ({ text, wordIndex }))
				: tokenizeTranslationText(part.text);
			for (const { wordIndex, text } of tokens) {
				if (wordIndex === null) {
					fragment.push({ text });
					continue;
				}
				if (part.words && wordIndex) fragment.push({ text: ' ' });
				const unit = offset + (original && part.isQuran ? 0 : wordIndex);
				const indexes = original
					? current < words.length
						? [start + current]
						: []
					: links
							.filter((r) => unit >= r.startUnitIndex && unit <= r.endUnitIndex)
							.map((r) => start + r.arabicWordIndex);
				fragment.push({
					...base,
					text,
					...getInlineStyleFlagsForWordIndex(flags ?? [], unit),
					words: indexes
				});
				current++;
			}
			const first = fragment.find((r) => r.words?.length)?.words;
			const last = fragment.findLast((r) => r.words?.length)?.words;
			if (brackets && (index > 0 || !refs.continuations.has(clip.id + ':start')))
				runs.push({ ...base, text: brackets.closing + ' ', font: 'QPC2BSML', words: first });
			if (number && before) runs.push({ ...base, text: number, verse: true, words: first });
			runs.push(...fragment);
			if (number && !before) runs.push({ ...base, text: number, verse: true, words: last });
			if (part.suffix)
				runs.push({
					...base,
					text: part.suffix,
					font: part.suffixFontFamily ?? 'Hafs',
					verse: true,
					words: last
				});
			if (brackets && (index < parts.length - 1 || !refs.continuations.has(clip.id + ':end')))
				runs.push({ ...base, text: ' ' + brackets.opening, font: 'QPC2BSML', words: last });
		}
	}
	row.runs =
		original && styles['salawat-as-symbol']
			? collapseSalawatDisplaySegments(runs, (parts, text) => ({
					...parts[0],
					text,
					words: parts.flatMap((part) => part.words ?? [])
				}))
			: runs;
	if (times.length) row.times = times;
}
