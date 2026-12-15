import type { Edition } from '$lib/classes/translations/Edition';
import { editionText } from '../translations/translationCatalog.svelte';
import { checkRequest, type RequestOptions } from './request';

/**
 * Lit une sourate de la source intégrale immuable et laisse la sélection au projet.
 * @param {{edition: Edition; surah: number}} input Édition et sourate.
 * @param {RequestOptions} options Contexte de la tâche.
 * @returns {Promise<Array<{verse:number;text:string}>>} Textes originaux.
 */
export async function fetchSurah(
	{ edition, surah }: { edition: Edition; surah: number },
	options: RequestOptions
): Promise<Array<{ verse: number; text: string }>> {
	if (!edition.provider) return [];
	const source = await editionText(edition);
	checkRequest(options);
	return source.verses
		.filter((row) => row.sura === surah)
		.map((row) => ({ verse: row.aya, text: row.translation }));
}
