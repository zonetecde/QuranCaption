import type { Edition } from '$lib/classes/Edition';
import { QdcTranslationService } from '../QdcTranslationService';
import type { RequestOptions } from './request';

type PunctuationVerseItem = [number, string];
type SaheehVerseItem = { surah: number; ayah: number; verse: string };
type SaheehResponse = { quran?: { 'en.sahih'?: Record<string, SaheehVerseItem> } };
type StandardSurahVerse = { verse: number; text: string };
type StandardSurahResponse = { chapter?: StandardSurahVerse[] };

/**
 * Charge une sourate depuis la source déclarée par l'édition.
 * @param {{edition: Edition; surah: number}} input Édition et sourate.
 * @param {RequestOptions} options Contexte de la tâche.
 * @returns {Promise<StandardSurahVerse[]>} Textes par verset.
 */
export async function fetchSurah(
	{ edition, surah }: { edition: Edition; surah: number },
	options: RequestOptions
): Promise<StandardSurahVerse[]> {
	if (QdcTranslationService.isQdcEdition(edition))
		return QdcTranslationService.getSurahTranslationVerses(edition, surah);
	const response = await fetch(buildSurahUrl(edition, surah), { signal: options.signal });
	if (!response.ok) throw new Error(String(response.status));
	return extractSurahFromResponse(await response.json(), surah, edition);
}
/**
 * Construit l'adresse d'une sourate.
 * @param {Edition} edition Source de traduction.
 * @param {number} surah Sourate.
 * @returns {string} Adresse des textes.
 */
function buildSurahUrl(edition: Edition, surah: number): string {
	// Si l'édition fait partie des 5 traductions prises via une autre API (pour les poncutations en fin de verset)
	if (edition.comments === 'Ponctuation') {
		return edition.link.replace('{chapter}', surah.toString());
	}

	// Si l'édition fait partie d'une demande spéciale (saheeh international)
	if (edition.comments === 'Saheeh International') {
		return edition.link;
	}

	// Pour les éditions normales, on prend juste la sourate complète
	const baseUrl = edition.link.replace('.json', '');
	return `${baseUrl}/${surah}.json`;
}

/**
 * Extrait les versets du format de l'édition.
 * @param {unknown} data Réponse brute.
 * @param {number} surah Sourate.
 * @param {Edition} edition Source de traduction.
 * @returns {StandardSurahVerse[]} Textes par verset.
 */
function extractSurahFromResponse(
	data: unknown,
	surah: number,
	edition: Edition
): Array<{ verse: number; text: string }> {
	if (edition.comments === 'Ponctuation') {
		// Format: array with verse index as key
		const verses = [];
		const punctuationData = Array.isArray(data)
			? (data as Array<PunctuationVerseItem | undefined>)
			: [];
		for (let i = 1; i < punctuationData.length; i++) {
			const item = punctuationData[i];
			if (item && typeof item[1] === 'string') {
				verses.push({ verse: i, text: item[1] });
			}
		}
		return verses;
	} else if (edition.comments === 'Saheeh International') {
		// Format: nested object structure
		const verses = [];
		const saheehData = (data as SaheehResponse).quran?.['en.sahih'] ?? {};
		for (const key in saheehData) {
			const item = saheehData[key];
			if (item.surah === surah) {
				verses.push({ verse: item.ayah, text: item.verse });
			}
		}
		return verses;
	} else {
		// Format standard: { "chapter": [{"chapter": 1, "verse": 1, "text": "..."}, ...] }
		const standardData = data as StandardSurahResponse;
		if (standardData.chapter && Array.isArray(standardData.chapter)) {
			return standardData.chapter.map((item) => ({
				verse: item.verse,
				text: item.text
			}));
		}
		return [];
	}
}
