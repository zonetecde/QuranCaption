import type { SpeechClip } from '$lib/classes/SpeechClip.svelte';
import type { ProjectTranslation } from '$lib/classes/ProjectTranslation.svelte';
import { getStructuredTranslationDraft } from '$lib/services/StructuredTranslationService';
import MinimalQuranProvider from '$lib/services/MinimalQuranProvider';
import type { Verse } from '$lib/classes/Quran';
import QPCFontProvider from '$lib/services/FontProvider';
import {
	buildTranslationInlineTextSegments,
	getInlineStyleFlagsForWordIndex,
	getTranslationWordCount,
	type VerseTranslation,
	type TranslationInlineStyleRun,
	type TranslationInlineTextSegment
} from '$lib/classes/Translation.svelte';
import {
	MARKER_REGEX,
	hasTranscriptReferenceMarkers,
	parseQuranTranscriptReference,
	type QuranTranscriptReference
} from '$lib/services/TranscriptMarkup';
import { getCachedTranscriptVerse } from '$lib/services/TranscriptReferenceService';

export type TranscriptReferenceRenderPart = {
	text: string;
	sourceStartIndex?: number;
	font?: string;
	words?: string[];
	suffix?: string;
	suffixFontFamily?: string | null;
	isQuran: boolean;
	isCitation: boolean;
	quranReference?: QuranTranscriptReference;
	extraCss: string;
};

/**
 * Retrouve l'index du premier mot source d'une portion rendue sans ses marqueurs.
 * @param {string} text Texte source du sous-titre.
 * @param {TranscriptReferenceRenderPart} part Portion rendue.
 * @returns {number} Index du premier mot dans le texte stocké.
 */
export function getTranscriptReferenceWordOffset(
	text: string,
	part: TranscriptReferenceRenderPart
): number {
	const firstWordOffset = Math.max(0, part.text.search(/\S/));
	return Math.max(
		0,
		getTranslationWordCount(text.slice(0, (part.sourceStartIndex ?? 0) + firstWordOffset + 1)) - 1
	);
}

/**
 * Applique les styles source à une portion résolue en conservant ses espaces.
 * @param {string} text Texte source du sous-titre.
 * @param {TranscriptReferenceRenderPart} part Portion rendue.
 * @param {TranslationInlineStyleRun[]} runs Styles indexés sur les mots source.
 * @returns {TranslationInlineTextSegment[]} Segments rendus avec leurs styles.
 */
export function getTranscriptReferenceInlineStyledSegments(
	text: string,
	part: TranscriptReferenceRenderPart,
	runs: TranslationInlineStyleRun[]
): TranslationInlineTextSegment[] {
	const offset = getTranscriptReferenceWordOffset(text, part);
	if (part.isQuran) {
		return [{ text: part.text, ...getInlineStyleFlagsForWordIndex(runs, offset) }];
	}
	return buildTranslationInlineTextSegments(
		part.text,
		runs
			.filter(
				(run) =>
					run.endWordIndex >= offset &&
					run.startWordIndex < offset + getTranslationWordCount(part.text)
			)
			.map((run) => ({
				...run,
				startWordIndex: run.startWordIndex - offset,
				endWordIndex: run.endWordIndex - offset
			}))
	);
}

/**
 * Retourne le texte et la police d'une plage Quran prête à afficher.
 * @param {QuranTranscriptReference} reference Référence validée.
 * @param {Verse} verse Verset local.
 * @param {string} mushafStyle Style de mushaf actif.
 * @param {string} fontFamily Police arabe active.
 * @param {boolean} showVerseNumber Afficher le numéro à la fin du verset.
 * @returns {TranscriptReferenceRenderPart} Partie de rendu Quran.
 */
function buildQuranRenderPart(
	reference: QuranTranscriptReference,
	verse: Verse,
	mushafStyle: string,
	fontFamily: string,
	showVerseNumber = true
): TranscriptReferenceRenderPart {
	const startIndex = (reference.startWord ?? 1) - 1;
	const endIndex = (reference.endWord ?? verse.words.length) - 1;
	const uthmani = verse.getArabicTextBetweenTwoIndexes(startIndex, endIndex);
	const verseNumber = showVerseNumber && endIndex === verse.words.length - 1 ? ` ۝${verse.id}` : '';

	if (mushafStyle === 'Minimal Quran') {
		const words = MinimalQuranProvider.getVerseWordsSlice(
			reference.surah,
			reference.verse,
			startIndex,
			endIndex
		);
		if (words)
			return {
				text: words.join(' ') + verseNumber,
				words,
				suffix: verseNumber,
				isQuran: true,
				isCitation: false,
				quranReference: reference,
				extraCss: 'unicode-bidi: isolate;'
			};
	}

	if (mushafStyle === 'Indopak') {
		return {
			font: 'IndoPak',
			words: verse.words.slice(startIndex, endIndex + 1).map((word) => word.indopak),
			text: verse.getArabicTextBetweenTwoIndexes(startIndex, endIndex, 'indopak') + verseNumber,
			suffix: verseNumber,
			suffixFontFamily: null,
			isQuran: true,
			isCitation: false,
			quranReference: reference,
			extraCss: 'font-family: IndoPak, sans-serif; unicode-bidi: isolate;'
		};
	}

	const qpcVersion = fontFamily === 'QPC1' ? '1' : fontFamily === 'QPC2' ? '2' : null;
	if (mushafStyle === 'Tajweed' || qpcVersion) {
		const version = qpcVersion ?? '2';
		const glyphWords = QPCFontProvider.getQuranVerseGlyphWords(
			reference.surah,
			reference.verse,
			startIndex,
			endIndex,
			version
		);
		if (glyphWords.length !== endIndex - startIndex + 1) {
			return {
				font: 'Hafs',
				words: verse.words.slice(startIndex, endIndex + 1).map((word) => word.arabic),
				text: uthmani + verseNumber,
				suffix: verseNumber,
				suffixFontFamily: null,
				isQuran: true,
				isCitation: false,
				quranReference: reference,
				extraCss: 'font-family: Hafs, sans-serif;'
			};
		}
		const font =
			mushafStyle === 'Tajweed'
				? `${QPCFontProvider.getTajweedFontNameForVerse(reference.surah, reference.verse)}, ${QPCFontProvider.getFontNameForVerse(reference.surah, reference.verse, '2')}`
				: QPCFontProvider.getFontNameForVerse(reference.surah, reference.verse, version);
		const verseNumberGlyph =
			showVerseNumber && endIndex === verse.words.length - 1
				? QPCFontProvider.getQuranVerseNumberGlyph(
						reference.surah,
						reference.verse,
						endIndex,
						version
					)
				: '';
		const suffix = verseNumberGlyph ? ` ${verseNumberGlyph}` : '';
		return {
			font,
			text: glyphWords.join(' ') + suffix,
			words: glyphWords,
			suffix,
			suffixFontFamily: font,
			isQuran: true,
			isCitation: false,
			quranReference: reference,
			extraCss: `font-family: ${font}; unicode-bidi: isolate;`
		};
	}

	return {
		font: fontFamily,
		words: verse.words.slice(startIndex, endIndex + 1).map((word) => word.arabic),
		text: uthmani + verseNumber,
		suffix: verseNumber,
		suffixFontFamily: null,
		isQuran: true,
		isCitation: false,
		quranReference: reference,
		extraCss: 'unicode-bidi: isolate;'
	};
}

/**
 * Transforme les marqueurs stockés en parties de rendu synchrones.
 * @param {string} text Texte source du sous-titre.
 * @param {string} mushafStyle Style de mushaf actif.
 * @param {string} fontFamily Police arabe active.
 * @param {boolean} showVerseNumber Afficher le numéro à la fin du verset.
 * @returns {TranscriptReferenceRenderPart[] | null} Parties rendues ou `null` sans marqueur.
 */
export function getTranscriptReferenceRenderParts(
	text: string,
	mushafStyle: string,
	fontFamily: string,
	showVerseNumber = true
): TranscriptReferenceRenderPart[] | null {
	if (!hasTranscriptReferenceMarkers(text)) return null;

	const parts: TranscriptReferenceRenderPart[] = [];
	const plainCss = '';
	let cursor = 0;
	for (const match of text.matchAll(MARKER_REGEX)) {
		if (match.index > cursor) {
			parts.push({
				text: text.slice(cursor, match.index),
				sourceStartIndex: cursor,
				isQuran: false,
				isCitation: false,
				extraCss: plainCss
			});
		}

		const value = match[1].trim();
		const reference = parseQuranTranscriptReference(value);
		if (!reference) {
			parts.push({
				text: value,
				sourceStartIndex: match.index + 2 + match[1].indexOf(value),
				isQuran: false,
				isCitation: true,
				extraCss: plainCss
			});
		} else {
			const verse = getCachedTranscriptVerse(reference.surah, reference.verse);
			if (
				verse &&
				(reference.startWord ?? 1) > 0 &&
				(reference.endWord ?? verse.words.length) <= verse.words.length &&
				(reference.startWord ?? 1) <= (reference.endWord ?? verse.words.length)
			) {
				parts.push({
					...buildQuranRenderPart(reference, verse, mushafStyle, fontFamily, showVerseNumber),
					sourceStartIndex: match.index
				});
			} else {
				parts.push({
					text: match[0],
					sourceStartIndex: match.index,
					isQuran: false,
					isCitation: false,
					extraCss: plainCss
				});
			}
		}
		cursor = match.index + match[0].length;
	}

	if (cursor < text.length) {
		parts.push({
			text: text.slice(cursor),
			sourceStartIndex: cursor,
			isQuran: false,
			isCitation: false,
			extraCss: plainCss
		});
	}
	return parts;
}

/**
 * Résout une traduction sans exposer ses marqueurs à l'écran.
 * @param {ProjectTranslation} projectTranslation Catalogue des traductions du projet.
 * @param {SpeechClip} clip Sous-titre source.
 * @param {string} id Identifiant de l'édition.
 * @param {VerseTranslation} translation Texte et ajustement des ancres.
 * @returns {TranscriptReferenceRenderPart[]} Fragments dans l'ordre des références.
 */
export function translatedParts(
	projectTranslation: ProjectTranslation,
	clip: SpeechClip,
	id: string,
	translation: VerseTranslation
): TranscriptReferenceRenderPart[] {
	const draft = getStructuredTranslationDraft(clip.text, translation.text);
	const result: TranscriptReferenceRenderPart[] = [];
	let offset = 0;
	for (const [i, text] of draft.freeTexts.entries()) {
		if (text)
			result.push({
				text,
				sourceStartIndex: offset,
				isCitation: false,
				isQuran: false,
				extraCss: ''
			});
		offset += text.length;
		const anchor = draft.anchors[i];
		if (!anchor) continue;
		const value =
			anchor.type === 'citation'
				? anchor.value
				: projectTranslation.resolveSpeechQuranText(id, translation, anchor);
		result.push({
			text: value,
			sourceStartIndex: offset,
			isCitation: anchor.type === 'citation',
			isQuran: anchor.type === 'quran',
			quranReference: anchor.quranReference ?? undefined,
			extraCss: ''
		});
		offset += value.length;
	}
	return result;
}
