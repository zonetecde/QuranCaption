import {
	type Clip,
	ClipWithTranslation,
	PredefinedSubtitleClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';

export type TimedVerseRangeEntry = {
	verseKey: string;
	newOccurrence?: boolean;
	startTime: number;
	endTime: number;
};

export type VerseRangeSliderOption = {
	key: string;
	surah: number;
	startTime: number;
	endTime: number;
};

/**
 * Regroupe les entrées temporelles consécutives appartenant au même verset.
 *
 * @param {TimedVerseRangeEntry[]} entries Entrées à convertir dans l'ordre de la timeline.
 * @returns {VerseRangeSliderOption[]} Versets utilisables par le slider.
 */
export function buildVerseRangeSliderOptions(
	entries: TimedVerseRangeEntry[]
): VerseRangeSliderOption[] {
	const options: VerseRangeSliderOption[] = [];

	for (const entry of [...entries].sort((first, second) => first.startTime - second.startTime)) {
		const previous = options.at(-1);
		if (previous?.key === entry.verseKey && !entry.newOccurrence) {
			previous.startTime = Math.min(previous.startTime, entry.startTime);
			previous.endTime = Math.max(previous.endTime, entry.endTime);
			continue;
		}

		options.push({
			key: entry.verseKey,
			surah: Number(entry.verseKey.split(':')[0]) || 0,
			startTime: entry.startTime,
			endTime: entry.endTime
		});
	}

	return options;
}

/**
 * Retrouve les bornes de versets correspondant à une plage temporelle.
 *
 * @param {VerseRangeSliderOption[]} verses Versets disponibles.
 * @param {number} startTimeMs Début temporel courant.
 * @param {number} endTimeMs Fin temporelle courante.
 * @returns {{start: number; end: number}} Index de début et de fin bornés.
 */
export function getVerseRangeSliderIndexes(
	verses: VerseRangeSliderOption[],
	startTimeMs: number,
	endTimeMs: number
): { start: number; end: number } {
	if (verses.length === 0) return { start: 0, end: 0 };

	const exactStart = verses.findIndex((verse) => verse.startTime === startTimeMs);
	const overlappingStart = verses.findIndex((verse) => verse.endTime >= startTimeMs);
	const start =
		exactStart >= 0 ? exactStart : overlappingStart >= 0 ? overlappingStart : verses.length - 1;
	const exactEnd = verses.findLastIndex((verse) => verse.endTime === endTimeMs);
	const overlappingEnd = verses.findLastIndex((verse) => verse.startTime <= endTimeMs);
	const matchingEnd = exactEnd >= 0 ? exactEnd : overlappingEnd;

	return { start, end: Math.max(start, matchingEnd) };
}

/** Regroupe les fragments sans fusionner les répétitions d'un même verset.
 * @param {Clip[]} clips Versets et formules prédéfinies de la piste de récitation.
 * @returns {VerseRangeSliderOption[]} Occurrences affichées par le sélecteur et la timeline.
 */
export function exportVerseOptions(clips: Clip[]): VerseRangeSliderOption[] {
	return buildVerseRangeSliderOptions(
		clips
			.filter((c) => c instanceof SubtitleClip || c instanceof PredefinedSubtitleClip)
			.filter((c) => c.endTime > c.startTime)
			.map((c) => ({
				verseKey: c instanceof SubtitleClip ? c.getVerseKey() : c.predefinedSubtitleType,
				newOccurrence: c instanceof PredefinedSubtitleClip || !(c.startWordIndex > 0),
				startTime: c.startTime,
				endTime: c.endTime
			}))
	);
}

/**
 * Découpe la sélection sans doubler une occurrence couverte par plusieurs extraits.
 * @param {Clip[]} clips Sous-titres de la piste principale.
 * @param {readonly {startTime: number, endTime: number}[]} selection Plages demandées.
 * @param {'verse'|'subtitle'} mode Unité de chaque vidéo.
 * @returns {{startTime: number, endTime: number}[]} Vidéos dans l’ordre de lecture.
 */
export function splitVideoRanges(
	clips: Clip[],
	selection: readonly { startTime: number; endTime: number }[],
	mode: 'verse' | 'subtitle'
): { startTime: number; endTime: number }[] {
	const units =
		mode === 'verse'
			? exportVerseOptions(clips).filter((unit) => unit.surah > 0)
			: clips
					.filter((clip) => clip instanceof ClipWithTranslation && clip.endTime > clip.startTime)
					.sort((a, b) => a.startTime - b.startTime);
	const ranges: { startTime: number; endTime: number }[] = [];
	for (const { startTime, endTime } of [...selection].sort((a, b) => a.startTime - b.startTime)) {
		if (!(endTime > startTime)) continue;
		const last = ranges.at(-1);
		if (last && last.endTime >= startTime) last.endTime = Math.max(last.endTime, endTime);
		else ranges.push({ startTime, endTime });
	}
	return ranges.flatMap((range) =>
		units
			.filter((unit) => unit.startTime < range.endTime && unit.endTime > range.startTime)
			.map((unit) => ({
				startTime: Math.max(unit.startTime, range.startTime),
				endTime: Math.min(unit.endTime, range.endTime)
			}))
	);
}

/** Cherche l'intervalle le plus proche, avec priorité à la borne demandée en cas d'égalité.
 * @param {VerseRangeSliderOption[]} units Occurrences ou sous-titres ordonnés.
 * @param {number} ms Position du curseur.
 * @param {'start'|'end'} edge Borne à modifier.
 * @returns {number} Index ciblé ou -1.
 */
export function unitAtCursor(
	units: VerseRangeSliderOption[],
	ms: number,
	edge: 'start' | 'end'
): number {
	let index = -1;
	let distance = Infinity;
	for (const [i, unit] of units.entries()) {
		const gap = Math.max(0, unit.startTime - ms, ms - unit.endTime);
		if (gap < distance || (gap === distance && edge === 'start')) {
			distance = gap;
			index = i;
		}
	}
	return index;
}
