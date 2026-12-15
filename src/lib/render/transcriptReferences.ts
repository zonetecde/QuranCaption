import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { ProjectTranslation } from '$lib/classes/translations/ProjectTranslation.svelte';
import {
	referenceKey,
	speechSeparator,
	type SpeechPart,
	type QuranPart,
	type QuranTranscriptReference
} from '$lib/core/speechParts';
import MinimalQuranProvider from '$lib/services/quran/MinimalQuranProvider';
import type { Verse } from '$lib/classes/quran/Quran';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import {
	buildTranslationInlineTextSegments,
	getInlineStyleFlagsForWordIndex,
	getTranslationWordCount,
	toggleTranslationInlineStyleRuns,
	type TranslationInlineStyleFlags,
	type SpeechTranslation,
	type TranslationInlineStyleRun,
	type TranslationInlineTextSegment
} from '$lib/classes/translations/Translation.svelte';
import {
	getCachedTranscriptVerse,
	getQuranTranscriptReferenceWordCount
} from '$lib/services/speech/TranscriptReferenceService';

export type TranscriptReferenceRenderPart = {
	id: string;
	inlineStyleRuns?: TranslationInlineStyleRun[];
	styleUnitCount: number;
	/** Taille de la portion prononcée à laquelle se rapporte une traduction synchronisée. */
	sourceWordCount?: number | null;
	text: string;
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
 * Applique une sélection de l'éditeur aux indices locaux de chaque portion traversée.
 * @param {TranscriptReferenceRenderPart[]} rendered Portions affichées dans l'ordre de sélection.
 * @param {number} start Premier mot inclus.
 * @param {number} end Dernier mot inclus.
 * @param {TranslationInlineStyleFlags} flags Styles à basculer.
 * @param {(id: string, runs: TranslationInlineStyleRun[]) => void} setRuns Écriture dans l'historique de l'éditeur.
 * @returns {void} Met à jour les seules portions sélectionnées.
 */
export function toggleSpeechInlineStyles(
	rendered: TranscriptReferenceRenderPart[],
	start: number,
	end: number,
	flags: TranslationInlineStyleFlags,
	setRuns: (id: string, runs: TranslationInlineStyleRun[]) => void
): void {
	let offset = 0;
	for (const { id, styleUnitCount, inlineStyleRuns } of rendered) {
		const first = Math.max(0, Math.min(start, end) - offset);
		const last = Math.min(styleUnitCount - 1, Math.max(start, end) - offset);
		if (first <= last)
			setRuns(
				id,
				toggleTranslationInlineStyleRuns(inlineStyleRuns ?? [], styleUnitCount, first, last, flags)
			);
		offset += styleUnitCount;
	}
}

/**
 * Applique les styles locaux en conservant une seule unité de sélection par passage Quran.
 * @param {TranscriptReferenceRenderPart} part Portion du texte source.
 * @returns {TranslationInlineTextSegment[]} Segments rendus avec leurs styles.
 */
export function getTranscriptReferenceInlineStyledSegments(
	part: TranscriptReferenceRenderPart
): TranslationInlineTextSegment[] {
	const runs = part.inlineStyleRuns ?? [];
	if (part.isQuran) return [{ text: part.text, ...getInlineStyleFlagsForWordIndex(runs, 0) }];
	return buildTranslationInlineTextSegments(part.text, runs);
}

/**
 * Retourne le texte et la police d'une plage Quran prête à afficher.
 * @param {QuranPart} part Portion de la référence validée.
 * @param {Verse} verse Verset local.
 * @param {string} mushafStyle Style de mushaf actif.
 * @param {string} fontFamily Police arabe active.
 * @param {boolean} showVerseNumber Afficher le numéro à la fin du verset.
 * @returns {TranscriptReferenceRenderPart} Partie de rendu Quran.
 */
function buildQuranRenderPart(
	part: QuranPart,
	verse: Verse,
	mushafStyle: string,
	fontFamily: string,
	showVerseNumber = true
): TranscriptReferenceRenderPart {
	const { reference, id, inlineStyleRuns } = part;
	const base = {
		id,
		inlineStyleRuns,
		styleUnitCount: 1,
		isQuran: true,
		isCitation: false,
		quranReference: reference
	};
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
				...base,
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
			...base,
			extraCss: 'font-family: IndoPak, sans-serif; unicode-bidi: isolate;'
		};
	}

	const qpcVersion = fontFamily === 'QPC1' ? '1' : fontFamily === 'QPC2' ? '2' : null;
	if (mushafStyle === 'Tajweed' || qpcVersion) {
		const version = mushafStyle === 'Tajweed' ? '2' : (qpcVersion ?? '2');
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
				...base,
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
			...base,
			extraCss: `font-family: ${font}; unicode-bidi: isolate;`
		};
	}

	return {
		font: fontFamily,
		words: verse.words.slice(startIndex, endIndex + 1).map((word) => word.arabic),
		text: uthmani + verseNumber,
		suffix: verseNumber,
		suffixFontFamily: null,
		...base,
		extraCss: 'unicode-bidi: isolate;'
	};
}

/**
 * Ajoute uniquement les espaces de présentation entre portions voisines.
 * @param {TranscriptReferenceRenderPart[]} parts Fragments de la projection courante.
 * @returns {TranscriptReferenceRenderPart[]} Fragments espacés sans modifier le modèle.
 */
function spaceParts(parts: TranscriptReferenceRenderPart[]): TranscriptReferenceRenderPart[] {
	let previous = '';
	for (const part of parts) {
		if (!part.text) continue;
		part.text = speechSeparator(previous, part.text) + part.text;
		previous = part.text;
	}
	return parts;
}

/**
 * Prépare chaque portion selon sa nature explicite et son identité persistante.
 * @param {readonly SpeechPart[]} parts Source du sous-titre.
 * @param {string} mushafStyle Style de mushaf actif.
 * @param {string} fontFamily Police arabe active.
 * @param {boolean} showVerseNumber Afficher le numéro à la fin du verset.
 * @returns {TranscriptReferenceRenderPart[]} Fragments dans l'ordre de lecture.
 */
export function getTranscriptReferenceRenderParts(
	parts: readonly SpeechPart[],
	mushafStyle: string,
	fontFamily: string,
	showVerseNumber = true
): TranscriptReferenceRenderPart[] {
	return spaceParts(
		parts.map((part) => {
			if (part.type !== 'quran')
				return {
					id: part.id,
					text: part.text,
					isCitation: part.type === 'citation',
					isQuran: false,
					inlineStyleRuns: part.inlineStyleRuns,
					styleUnitCount: getTranslationWordCount(part.text),
					extraCss: ''
				};
			const { reference } = part;
			const verse = getCachedTranscriptVerse(reference.surah, reference.verse);
			if (
				verse &&
				(reference.startWord ?? 1) > 0 &&
				(reference.endWord ?? verse.words.length) <= verse.words.length &&
				(reference.startWord ?? 1) <= (reference.endWord ?? verse.words.length)
			)
				return buildQuranRenderPart(part, verse, mushafStyle, fontFamily, showVerseNumber);
			return {
				id: part.id,
				text: referenceKey(reference),
				isQuran: true,
				isCitation: false,
				quranReference: reference,
				inlineStyleRuns: part.inlineStyleRuns,
				styleUnitCount: 1,
				extraCss: ''
			};
		})
	);
}

/**
 * Résout chaque traduction à partir de l'identifiant de la portion source.
 * @param {ProjectTranslation} projectTranslation Catalogue des traductions du projet.
 * @param {SpeechClip} clip Sous-titre source.
 * @param {string} id Identifiant de l'édition.
 * @param {SpeechTranslation} translation Texte et ajustement des portions.
 * @returns {TranscriptReferenceRenderPart[]} Fragments dans l'ordre de lecture.
 */
export function translatedParts(
	projectTranslation: ProjectTranslation,
	clip: SpeechClip,
	id: string,
	translation: SpeechTranslation
): TranscriptReferenceRenderPart[] {
	const linked = Object.values(translation.parts).some((part) => part.wbwRanges?.length);
	return spaceParts(
		clip.parts.map((part) => {
			const text =
				part.type === 'quran'
					? projectTranslation.resolveSpeechQuranText(id, translation, part)
					: translation.textPart(part.id).text;
			return {
				id: part.id,
				text,
				inlineStyleRuns: translation.parts[part.id].inlineStyleRuns,
				sourceWordCount: linked
					? part.type === 'quran'
						? getQuranTranscriptReferenceWordCount(part.reference)
						: getTranslationWordCount(part.text)
					: undefined,
				styleUnitCount: getTranslationWordCount(text),
				isCitation: part.type === 'citation',
				isQuran: part.type === 'quran',
				quranReference: part.type === 'quran' ? part.reference : undefined,
				extraCss: ''
			};
		})
	);
}
