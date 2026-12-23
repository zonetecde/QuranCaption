import type { ManualWordByWordDraftWord } from '$lib/services/translations/WbwHelper';

export type WordTime = { start: number; end: number };

/**
 * Conserve les seuls timings mesurés dans le texte courant, sans reprendre les
 * positions provisoires du brouillon utilisé dans la timeline.
 * @param {readonly ManualWordByWordDraftWord[]} words Mots attendus du brouillon.
 * @param {readonly (WordTime & {location?: string})[]} recorded Timings existants.
 * @param {number} duration Durée du sous-titre en secondes.
 * @returns {WordTime[]} Mots déjà calés.
 */
export function recordedTimings(
	words: readonly ManualWordByWordDraftWord[],
	recorded: readonly (WordTime & { location?: string })[],
	duration: number
): WordTime[] {
	if (recorded.length !== words.length) return [];
	const result: WordTime[] = [];
	for (const [index, time] of recorded.entries()) {
		if (
			(words[index].location && words[index].location !== time.location) ||
			!Number.isFinite(time.start) ||
			!Number.isFinite(time.end) ||
			time.start < (result.at(-1)?.end ?? 0) ||
			time.end <= time.start ||
			time.end > duration + 0.001 ||
			(index < words.length - 1 && time.end >= duration)
		)
			break;
		result.push({ start: time.start, end: Math.min(duration, time.end) });
	}
	return result;
}

/**
 * Marque la fin du mot et complète le dernier dès que sa borne de début est connue.
 * @param {WordTime[]} current Timings ordinaux déjà saisis.
 * @param {number} length Nombre de mots dans le sous-titre.
 * @param {number} end Instant relatif en secondes.
 * @param {number} duration Durée disponible en secondes.
 * @param {number} [firstStart] Début du premier mot après le silence initial.
 * @returns {WordTime[] | null} Brouillon enrichi ou temps impossible à saisir.
 */
export function stampWordEnd(
	current: WordTime[],
	length: number,
	end: number,
	duration: number,
	firstStart = 0
): WordTime[] | null {
	const start = current.at(-1)?.end ?? firstStart;
	if (
		current.length >= length ||
		!Number.isFinite(end) ||
		end <= start ||
		end > duration ||
		(end === duration && current.length !== length - 1)
	)
		return null;
	const next = [...current, { start, end }];
	if (next.length === length - 1) next.push({ start: end, end: duration });
	return next;
}

/**
 * Déplace la coupe entre deux mots sans produire de durée nulle ni inverser les bornes.
 * @param {WordTime[]} words Timings ordinaux déjà saisis.
 * @param {number} index Index du mot dont on ajuste la fin.
 * @param {number} seconds Nouvelle position en secondes dans le sous-titre.
 * @param {number} duration Durée du sous-titre en secondes.
 * @returns {WordTime[]} Copie du brouillon mise à jour.
 */
export function moveWordBoundary(
	words: WordTime[],
	index: number,
	seconds: number,
	duration: number
): WordTime[] {
	const left = words[index];
	const right = words[index + 1];
	if (!left || !Number.isFinite(seconds)) return words;
	const upper = right?.end ?? duration;
	const gap = Math.min(0.01, (upper - left.start) / 3);
	const end = Math.max(left.start + gap, Math.min(upper - gap, seconds));
	const next = [...words];
	next[index] = { ...left, end };
	if (right) next[index + 1] = { ...right, start: end };
	return next;
}
