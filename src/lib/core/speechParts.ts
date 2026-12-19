import { getVerseWordCount, validInclusiveRange } from './quran';

/** Une plage de mots est locale à sa portion, y compris après un déplacement. */
export type TranslationInlineStyleRun = {
	startWordIndex: number;
	endWordIndex: number;
	bold: boolean;
	italic: boolean;
	underline: boolean;
	lineBreak?: boolean;
	color?: string | null;
	glow?: string | null;
	appearance?: import('./wordAppearance').WordAppearance;
};

/**
 * @param {TranslationInlineStyleRun[]} runs Styles locaux.
 * @param {number} start Premier mot inclus.
 * @param {number} end Premier mot exclu.
 * @returns {TranslationInlineStyleRun[]} Plages ramenées au début de la portion.
 */
export function sliceWordRuns(
	runs: TranslationInlineStyleRun[],
	start: number,
	end: number
): TranslationInlineStyleRun[] {
	if (end <= start) return [];
	return runs
		.filter((run) => run.endWordIndex >= start && run.startWordIndex < end)
		.map((run) => ({
			...run,
			...(run.appearance && { appearance: { ...run.appearance } }),
			startWordIndex: Math.max(run.startWordIndex, start) - start,
			endWordIndex: Math.min(end - 1, run.endWordIndex) - start
		}));
}

/**
 * @param {T[]} ranges Liens locaux vers une traduction inchangée.
 * @param {number} offset Début de la cible dans les coordonnées de la source.
 * @param {number} end Premier mot source exclu.
 * @returns {T[]} Liens des mots conservés, sans décaler les unités traduites.
 */
export function sliceWordLinks<T extends { arabicWordIndex: number }>(
	ranges: T[],
	offset: number,
	end: number
): T[] {
	return ranges
		.filter((r) => r.arabicWordIndex >= Math.max(0, offset) && r.arabicWordIndex < end)
		.map((r) => ({ ...r, arabicWordIndex: r.arabicWordIndex - offset }));
}

export type QuranTranscriptReference = {
	surah: number;
	verse: number;
	startWord: number | null;
	endWord: number | null;
};

type Occurrence = { readonly id: string; inlineStyleRuns?: TranslationInlineStyleRun[] };
export type TextPart = Occurrence & { type: 'text'; text: string };
export type CitationPart = Occurrence & { type: 'citation'; text: string };
export type QuranPart = Occurrence & { type: 'quran'; reference: QuranTranscriptReference };
export type SpeechPart = TextPart | CitationPart | QuranPart;

/** @param {string} text Contenu littéral. @returns {TextPart} Nouvelle zone libre. */
export function textPart(text = ''): TextPart {
	return { id: crypto.randomUUID(), type: 'text', text };
}

/** @param {string} text Contenu cité, même s'il ressemble à une référence. @returns {CitationPart} Nouvelle citation. */
export function citationPart(text = ''): CitationPart {
	return { id: crypto.randomUUID(), type: 'citation', text };
}

/** @param {QuranTranscriptReference} reference Passage inclusif. @returns {QuranPart} Nouvelle occurrence. */
export function quranPart(reference: QuranTranscriptReference): QuranPart {
	if (!validReference(reference)) throw new TypeError('Invalid Quran reference');
	return { id: crypto.randomUUID(), type: 'quran', reference: { ...reference } };
}

/** @param {QuranTranscriptReference} reference Passage à afficher. @returns {string} Référence lisible sans balisage. */
export function referenceKey(reference: QuranTranscriptReference): string {
	const { surah, verse, startWord, endWord } = reference;
	return surah + ':' + verse + (startWord === null ? '' : ':' + startWord + '-' + endWord);
}

/** @param {QuranTranscriptReference} ref Référence à contrôler. @returns {boolean} Bornes entières et cohérentes. */
export function validReference(ref: QuranTranscriptReference): boolean {
	if (!ref) return false;
	const count = getVerseWordCount(ref.surah, ref.verse);
	return ref.startWord === null && ref.endWord === null
		? count > 0
		: validInclusiveRange(ref.startWord, ref.endWord, count, 1);
}

/**
 * Écarte les clés réservées du dictionnaire et du registre de sérialisation.
 * @param {unknown} id Identifiant reçu du document ou de l'éditeur.
 * @returns {boolean} Identifiant utilisable dans toutes les tables de traduction.
 */
export function validSpeechPartId(id: unknown): id is string {
	return (
		typeof id === 'string' &&
		/^[a-zA-Z0-9_-]+$/.test(id) &&
		!(id in Object.prototype) &&
		id !== 'prototype' &&
		id !== '__className'
	);
}

/**
 * Conserve les zones de texte même vides car une langue peut y ajouter une phrase.
 * Deux zones devenues voisines gardent chacune leur identité et leurs traductions.
 * @param {readonly SpeechPart[]} parts Contenu en ordre de lecture.
 * @returns {SpeechPart[]} Contenu avec une zone libre de part et d'autre des blocs.
 */
export function withTextSlots(parts: readonly SpeechPart[]): SpeechPart[] {
	const result: SpeechPart[] = [];
	const ids = new Set<string>();
	for (const part of parts) {
		if (!validSpeechPartId(part.id) || ids.has(part.id))
			throw new TypeError('Invalid or duplicate speech part id');
		ids.add(part.id);
		if (part.type === 'quran' && !validReference(part.reference))
			throw new TypeError('Invalid Quran reference');
		if (part.type !== 'text' && result.at(-1)?.type !== 'text') result.push(textPart());
		result.push(part);
	}
	if (result.at(-1)?.type !== 'text') result.push(textPart());
	return result;
}

/** @param {string} left Texte précédent. @param {string} right Texte à ajouter. @returns {string} Séparateur typographique. */
export function speechSeparator(left: string, right: string): string {
	return left && right && !/[\s([{«“‘]$/u.test(left) && !/^[\s.,;:!?،؛؟…)\]}»”’]/u.test(right)
		? ' '
		: '';
}

/** @param {readonly SpeechPart[]} parts Portions à lire. @returns {string} Projection de recherche et d'affichage, jamais réinterprétée. */
export function speechText(parts: readonly SpeechPart[]): string {
	let result = '';
	for (const part of parts) {
		const value = part.type === 'quran' ? referenceKey(part.reference) : part.text;
		result += speechSeparator(result, value) + value;
	}
	return result;
}

/** @param {readonly SpeechPart[]} parts Portions du segment. @returns {boolean} Verset entier sans autre contenu. */
export function isCompleteQuranOnlySubtitle(parts: readonly SpeechPart[]): boolean {
	const blocks = parts.filter((part) => part.type !== 'text' || part.text.trim());
	return (
		blocks.length === 1 && blocks[0].type === 'quran' && blocks[0].reference.startWord === null
	);
}
