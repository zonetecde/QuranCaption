import { Quran, type Word } from '$lib/classes/quran/Quran';
import RiwayahProvider, {
	type RiwayahRenderSlice,
	getRiwayahFontFamily,
	isNonHafsRiwayah
} from '$lib/services/quran/RiwayahProvider';

/** @param {unknown} reading Lecture active. @returns {string} Police du texte du sélecteur. */
export function readingFont(reading: unknown): string {
	return isNonHafsRiwayah(reading) ? getRiwayahFontFamily(reading) : 'var(--ui-hafs, Hafs)';
}

export type ReadingWord = {
	first: number;
	last: number;
	word: string;
	translation: string;
	transliteration: string;
};

/**
 * Regroupe les références d'un même mot prononcé, y compris leurs aides de lecture.
 * @param {string[]} source Texte canonique du passage.
 * @param {RiwayahRenderSlice|null} slice Texte de la lecture choisie.
 * @param {number} offset Première position du passage dans le verset.
 * @param {Word[]} verse Mots du verset de référence.
 * @returns {ReadingWord[]} Mots éditables avec leurs bornes dans le passage.
 */
export function readingWords(
	source: string[],
	slice: RiwayahRenderSlice | null,
	offset = 0,
	verse: Word[] = []
): ReadingWord[] {
	const groups = source.map((word, first) => ({
		first,
		last: first,
		word: '',
		translation: '',
		transliteration: ''
	}));
	slice?.sourceWordIndexes.forEach((indexes, i) => {
		const first = Math.max(0, indexes[0] - offset);
		const group = groups[first];
		if (!group) return;
		group.last = Math.min(source.length - 1, indexes[indexes.length - 1] - offset);
		group.word = (group.word + ' ' + slice.words[i]).trim();
	});
	const result: ReadingWord[] = [];
	for (let i = 0; i < groups.length; i++) {
		const group = groups[i];
		group.word ||= source[i];
		if (verse.length) {
			const labels = verse.slice(offset + i, offset + group.last + 1);
			group.translation = labels
				.map((w) => w.translation)
				.filter(Boolean)
				.join(' ');
			group.transliteration = labels
				.map((w) => w.transliteration)
				.filter(Boolean)
				.join(' ');
		}
		result.push(group);
		i = group.last;
	}
	return result;
}

/** Conserve les indices canoniques et les traductions sans muter le corpus partagé.
 * @param {number} surah Sourate.
 * @param {number} verse Verset.
 * @param {unknown} reading Lecture effective.
 * @returns {Promise<ReadingWord[]>} Mots et plages de sélection du verset. */
export async function verseForReading(
	surah: number,
	verse: number,
	reading: unknown
): Promise<ReadingWord[]> {
	const source = await Quran.getVerse(surah, verse);
	if (!source) return [];
	let slice = null;
	if (isNonHafsRiwayah(reading)) {
		await RiwayahProvider.prefetch(reading);
		slice = RiwayahProvider.getVerseSlice(reading, surah, verse, 0, source.words.length - 1, false);
	}
	return readingWords(
		source.words.map((w) => w.arabic),
		slice,
		0,
		source.words
	);
}
