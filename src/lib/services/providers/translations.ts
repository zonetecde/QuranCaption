import { annotatedVerse } from '../translations/footnotes';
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
): Promise<
	Array<{ verse: number; text: string; notes?: ReturnType<typeof annotatedVerse>['notes'] }>
> {
	if (!edition.provider && edition.personal !== 'local') return [];
	const source = await editionText(edition);
	checkRequest(options);
	return source.verses
		.filter((row) => row.sura === surah)
		.map((row) => {
			const { text, notes } = annotatedVerse(row, !!edition.includeNotes);
			return notes.length ? { verse: row.aya, text, notes } : { verse: row.aya, text };
		});
}
