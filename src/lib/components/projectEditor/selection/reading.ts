import { Quran, Verse, Word } from '$lib/classes/quran/Quran';
import RiwayahProvider, {
	getRiwayahFontFamily,
	isNonHafsRiwayah
} from '$lib/services/quran/RiwayahProvider';

/** @param {unknown} reading Lecture active. @returns {string} Police du texte du sélecteur. */
export function readingFont(reading: unknown): string {
	return isNonHafsRiwayah(reading) ? getRiwayahFontFamily(reading) : 'Hafs';
}

/** Conserve les indices canoniques et les traductions sans muter le corpus partagé.
 * @param {number} surah Sourate.
 * @param {number} verse Verset.
 * @param {unknown} reading Lecture effective.
 * @returns {Promise<Verse|undefined>} Texte de présentation uniquement. */
export async function verseForReading(
	surah: number,
	verse: number,
	reading: unknown
): Promise<Verse | undefined> {
	const source = await Quran.getVerse(surah, verse);
	if (!source || !isNonHafsRiwayah(reading)) return source;
	await RiwayahProvider.prefetch(reading);
	return new Verse(
		verse,
		source.words.map((word, index) => {
			const slice = RiwayahProvider.getVerseSlice(reading, surah, verse, index, index, false);
			return new Word(slice?.text ?? '', word.transliteration, word.translation);
		})
	);
}
