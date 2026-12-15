import { Quran, type Verse } from '$lib/classes/quran/Quran';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { SvelteMap } from 'svelte/reactivity';

import {
	type SpeechPart,
	type QuranTranscriptReference,
	referenceKey,
	speechSeparator,
	validReference
} from '$lib/core/speechParts';
export type { QuranTranscriptReference } from '$lib/core/speechParts';

export type TranscriptReferenceLogicalPart = {
	source: SpeechPart;
	text: string;
	referenceType: 'quran' | 'citation' | null;
	quranReference?: QuranTranscriptReference;
	wordCount: number | null;
};

export type TranscriptReferenceExportFormat = 'Plain' | 'V1' | 'V2';

const verseCache = new SvelteMap<string, Verse>();
const versePromises = new Map<string, Promise<Verse | null>>();

/**
 * Retourne le nombre de mots canoniques couvert par une référence Quran.
 * Pour un verset complet, le corpus doit déjà être chargé dans le cache.
 * @param {QuranTranscriptReference} reference Référence à inspecter.
 * @returns {number | null} Nombre de mots, ou `null` tant que le verset n'est pas chargé.
 */
export function getQuranTranscriptReferenceWordCount(
	reference: QuranTranscriptReference
): number | null {
	if (reference.startWord !== null && reference.endWord !== null) {
		return reference.endWord - reference.startWord + 1;
	}
	return verseCache.get(`${reference.surah}:${reference.verse}`)?.words.length ?? null;
}

/**
 * Résout les portions logiques avec les comptes de mots déjà présents dans le corpus local.
 * @param {readonly SpeechPart[]} parts Contenu du sous-titre.
 * @returns {TranscriptReferenceLogicalPart[]} Portions résolues sans déclencher de chargement.
 */
export function getTranscriptReferenceLogicalParts(
	parts: readonly SpeechPart[]
): TranscriptReferenceLogicalPart[] {
	return parts
		.filter((part) => part.type === 'quran' || part.text.trim())
		.map((part) =>
			part.type === 'quran'
				? {
						source: part,
						text: referenceKey(part.reference),
						referenceType: part.type,
						quranReference: part.reference,
						wordCount: getQuranTranscriptReferenceWordCount(part.reference)
					}
				: {
						source: part,
						text: part.text,
						referenceType: part.type === 'citation' ? part.type : null,
						wordCount: part.text.trim().split(/\s+/u).length
					}
		);
}

/**
 * Consulte un verset chargé sans dépendance à l'interface de rendu.
 * @param {number} surah Sourate recherchée.
 * @param {number} verse Verset recherché.
 * @returns {Verse | undefined} Verset en cache, s'il existe.
 */
export function getCachedTranscriptVerse(surah: number, verse: number): Verse | undefined {
	return verseCache.get(`${surah}:${verse}`);
}

/**
 * Charge et met en cache un verset utilisé par une référence de transcription.
 * @param {number} surah Numéro de sourate.
 * @param {number} verse Numéro de verset.
 * @returns {Promise<Verse | null>} Verset trouvé ou `null`.
 */
export async function loadReferencedVerse(surah: number, verse: number): Promise<Verse | null> {
	const key = `${surah}:${verse}`;
	const cached = verseCache.get(key);
	if (cached) return cached;
	const pending = versePromises.get(key);
	if (pending) return pending;

	const promise = Quran.load()
		.then(() => Quran.getVerse(surah, verse))
		.then((resolved) => {
			if (resolved) verseCache.set(key, resolved);
			return resolved ?? null;
		})
		.catch(() => null)
		.finally(() => versePromises.delete(key));
	versePromises.set(key, promise);
	return promise;
}

/**
 * Valide toutes les références Quran d'un texte avec les fichiers locaux.
 * @param {readonly SpeechPart[]} parts Portions à valider.
 * @returns {Promise<string|null>} Première erreur rencontrée.
 */
export async function validateTranscriptQuranReferences(
	parts: readonly SpeechPart[]
): Promise<string | null> {
	for (const part of parts) {
		if (part.type !== 'quran') continue;
		const ref = part.reference;
		const args = { reference: referenceKey(ref) };
		if (!validReference(ref)) return get(LL).editor.quranReferenceInvalid(args);
		const verse = await loadReferencedVerse(ref.surah, ref.verse);
		if (!verse) return get(LL).editor.quranReferenceMissing(args);
		if (ref.endWord !== null && ref.endWord > verse.words.length)
			return get(LL).editor.quranWordRangeMissing(args);
	}
	return null;
}

/**
 * @param {readonly (readonly SpeechPart[])[]} contents Contenus des clips à préparer.
 * @returns {Promise<void>} Résolution des versets nécessaires et des glyphes.
 */
export async function prefetchTranscriptReferences(
	contents: readonly (readonly SpeechPart[])[]
): Promise<void> {
	const references = contents.flat().filter((part) => part.type === 'quran');
	if (!references.length) return;
	await Promise.all([
		...references.map(({ reference }) => loadReferencedVerse(reference.surah, reference.verse))
	]);
}

/**
 * Formate les références Quran pour un fichier de sous-titres, sans dépendre
 * des styles actifs de la preview.
 * @param {readonly SpeechPart[]} parts Portions du discours.
 * @param {TranscriptReferenceExportFormat} format Format arabe demandé.
 * @param {boolean} includeVerseNumbers Inclut le numéro à la fin des versets complets.
 * @returns {Promise<string>} Texte prêt à être exporté.
 */
export async function formatTranscriptReferencesForExport(
	parts: readonly SpeechPart[],
	format: TranscriptReferenceExportFormat,
	includeVerseNumbers: boolean,
	includeAyahParentheses: boolean
): Promise<string> {
	if (format !== 'Plain' && parts.some((part) => part.type === 'quran'))
		await QPCFontProvider.loadLayout(format === 'V1' ? '1' : '2');
	let result = '';
	for (const part of parts) {
		if (part.type !== 'quran') {
			result += speechSeparator(result, part.text) + part.text;
			continue;
		}
		const { reference } = part;
		const verse = await loadReferencedVerse(reference.surah, reference.verse);
		if (!verse)
			throw new Error(get(LL).editor.quranReferenceMissing({ reference: referenceKey(reference) }));
		if (
			!validReference(reference) ||
			(reference.endWord !== null && reference.endWord > verse.words.length)
		)
			throw new Error(get(LL).editor.quranWordRangeMissing({ reference: referenceKey(reference) }));
		const startIndex = (reference.startWord ?? 1) - 1;
		const endIndex = (reference.endWord ?? verse.words.length) - 1;
		const qpcVersion = format === 'V1' ? '1' : format === 'V2' ? '2' : null;
		const glyphWords = qpcVersion
			? QPCFontProvider.getQuranVerseGlyphWords(
					reference.surah,
					reference.verse,
					startIndex,
					endIndex,
					qpcVersion
				)
			: [];
		const verseText =
			glyphWords.length === endIndex - startIndex + 1
				? glyphWords.join(' ')
				: verse.getArabicTextBetweenTwoIndexes(startIndex, endIndex);
		const verseNumber =
			includeVerseNumbers && endIndex === verse.words.length - 1
				? ' ' +
					String(verse.id).replace(/\d/g, (digit) => String.fromCharCode(0x0660 + Number(digit)))
				: '';
		const isFullVerse = startIndex === 0 && endIndex === verse.words.length - 1;
		const rendered =
			includeAyahParentheses && isFullVerse
				? `\uFD3F${verseText}${verseNumber}\uFD3E`
				: verseText + verseNumber;
		result += speechSeparator(result, rendered) + rendered;
	}

	return result;
}
