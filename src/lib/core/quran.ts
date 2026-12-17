import { wordCounts } from './quranWordCounts';

export type VerseRef = { surah: number; verse: number; word: number };

/**
 * L'index reprend les longueurs de static/quran. Toutes les lectures utilisent les
 * coordonnées Hafs dans le projet, après conversion des références natives.
 * @param {unknown} surah Numéro de sourate.
 * @returns {number} Nombre de versets, ou zéro pour une sourate inconnue.
 */
export function getVerseCount(surah: unknown): number {
	return Number.isSafeInteger(surah) ? (wordCounts[Number(surah) - 1]?.length ?? 0) : 0;
}

/**
 * @param {unknown} surah Numéro de sourate.
 * @param {unknown} verse Numéro de verset.
 * @returns {number} Nombre de mots, ou zéro si le verset n'existe pas.
 */
export function getVerseWordCount(surah: unknown, verse: unknown): number {
	if (!Number.isSafeInteger(surah) || !Number.isSafeInteger(verse)) return 0;
	return wordCounts[Number(surah) - 1]?.[Number(verse) - 1] ?? 0;
}

/**
 * @param {unknown} start Premier indice inclus.
 * @param {unknown} end Dernier indice inclus.
 * @param {number} count Nombre de versets de la sourate ou de mots du verset.
 * @param {0 | 1} base Origine des indices de la plage.
 * @returns {boolean} Plage entière, ordonnée et comprise dans les bornes.
 */
export function validInclusiveRange(
	start: unknown,
	end: unknown,
	count: number,
	base: 0 | 1
): boolean {
	return (
		Number.isSafeInteger(start) &&
		Number.isSafeInteger(end) &&
		Number(start) >= base &&
		Number(end) >= Number(start) &&
		Number(end) < count + base
	);
}

/**
 * @param {string} key Clé de traduction ou de minutage au format sourate:verset.
 * @returns {{ surah: number; verse: number } | null} Coordonnées du verset s'il existe.
 */
export function parseVerseKey(key: string): { surah: number; verse: number } | null {
	const match = /^(\d+):(\d+)$/.exec(key);
	if (!match) return null;
	const surah = Number(match[1]);
	const verse = Number(match[2]);
	return getVerseWordCount(surah, verse) ? { surah, verse } : null;
}

/**
 * @param {unknown} ref Position brute sourate:verset:mot, éventuellement dans une autre lecture.
 * @returns {VerseRef | null} Coordonnées à vérifier dans le découpage de la lecture concernée.
 */
export function parseWordLocation(ref: unknown): VerseRef | null {
	const match = typeof ref === 'string' && ref.match(/^(\d+):(\d+):(\d+)$/);
	if (!match) return null;
	return { surah: Number(match[1]), verse: Number(match[2]), word: Number(match[3]) };
}

/**
 * @param {unknown} ref Position après conversion vers le découpage du projet.
 * @returns {VerseRef | null} Mot du corpus ou null si la référence est invalide.
 */
export function parseVerseRef(ref: unknown): VerseRef | null {
	const position = parseWordLocation(ref);
	if (
		!position ||
		position.word < 1 ||
		position.word > getVerseWordCount(position.surah, position.verse)
	)
		return null;
	return position;
}

/**
 * Compare deux références de versets (ordre croissant sourate > verset > mot).
 *
 * @param {VerseRef} a Première référence.
 * @param {VerseRef} b Deuxième référence.
 * @returns {number} Nombre négatif si a < b, 0 si égal, positif si a > b.
 */
export function compareVerseRefs(a: VerseRef, b: VerseRef): number {
	if (a.surah !== b.surah) return a.surah - b.surah;
	if (a.verse !== b.verse) return a.verse - b.verse;
	return a.word - b.word;
}

/**
 * @param {unknown} from Premier mot du segment.
 * @param {unknown} to Dernier mot du segment.
 * @param {unknown} words Mots horodatés, éventuellement répétés.
 * @returns {boolean} Segment contenu dans une sourate, avec des mots valides.
 */
export function validQuranAlignment(from: unknown, to: unknown, words: unknown): boolean {
	const start = parseVerseRef(from);
	const end = parseVerseRef(to);
	if (!start || !end || start.surah !== end.surah || compareVerseRefs(start, end) > 0) return false;
	return (
		Array.isArray(words) &&
		words.every((word) => {
			const ref = parseVerseRef(word?.location);
			return ref && compareVerseRefs(start, ref) <= 0 && compareVerseRefs(ref, end) <= 0;
		})
	);
}

/**
 * @param {string} location Position du mot aligné.
 * @param {number} surah Sourate du clip.
 * @param {number} verse Verset du clip.
 * @returns {number | null} Index à partir de zéro, uniquement dans le verset attendu.
 */
export function wordIndexInVerse(location: string, surah: number, verse: number): number | null {
	const ref = parseVerseRef(location);
	return ref?.surah === surah && ref.verse === verse ? ref.word - 1 : null;
}

type VerseSegment = { surah: number; verse: number; startWordIndex: number };

/**
 * Un retour au même mot ou en arrière commence une nouvelle récitation.
 * @param {VerseSegment} previous Segment précédent.
 * @param {VerseSegment} next Segment suivant.
 * @param {number} gap Intervalle en ms, avec une tolérance de 1 ms pour les bornes inclusives.
 * @returns {boolean} Les segments appartiennent à la même occurrence.
 */
export function continuesVerse(previous: VerseSegment, next: VerseSegment, gap: number): boolean {
	return (
		gap <= 1 &&
		previous.surah === next.surah &&
		previous.verse === next.verse &&
		next.startWordIndex > previous.startWordIndex
	);
}
