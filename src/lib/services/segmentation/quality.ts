import { getVerseWordCount, parseVerseRef } from '$lib/core/quran';
import type { SegmentationSegment } from './types';
import type { TranscriptWordTiming } from '../speech/transcription';
import RiwayahProvider, { isNonHafsRiwayah } from '../quran/RiwayahProvider';
import type { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';

/**
 * @param {unknown} reading Lecture des mots avant projection vers Hafs.
 * @param {TranscriptWordTiming | undefined} previous Repère précédent.
 * @param {TranscriptWordTiming} word Repère courant.
 * @returns {boolean} Un seul mot prononcé couvre les deux positions consécutives.
 */
export function sharesWordTiming(
	reading: unknown,
	previous: TranscriptWordTiming | undefined,
	word: TranscriptWordTiming
): boolean {
	if (
		!previous ||
		previous.start !== word.start ||
		previous.end !== word.end ||
		!word.word ||
		previous.word !== word.word ||
		!isNonHafsRiwayah(reading)
	)
		return false;
	const left = parseVerseRef(previous.location);
	const right = parseVerseRef(word.location);
	if (
		!left ||
		!right ||
		left.surah !== right.surah ||
		left.verse !== right.verse ||
		left.word + 1 !== right.word
	)
		return false;
	const slice = RiwayahProvider.getVerseSlice(
		reading,
		left.surah,
		left.verse,
		left.word - 1,
		right.word - 1,
		false
	);
	return !!slice?.sourceWordIndexes.some(
		(indexes, i) =>
			slice.words[i] === word.word &&
			indexes.includes(left.word - 1) &&
			indexes.includes(right.word - 1)
	);
}

/**
 * Partage uniquement les intervalles qui cessent de représenter un seul mot.
 * @param {SubtitleClip} clip Sous-titre en coordonnées Hafs.
 * @param {unknown} from Lecture d'origine.
 * @param {unknown} to Nouvelle lecture.
 * @returns {void} Conserve les bornes externes et les minutages déjà distincts.
 */
export function adaptSharedTimings(clip: SubtitleClip, from: unknown, to: unknown): void {
	const alignment = clip.alignmentMetadata;
	if (from === to || !isNonHafsRiwayah(from) || !alignment?.words.length) return;
	const { words, timeFrom, timeTo, refFrom, refTo } = alignment;
	if (!words.some((w, i) => sharesWordTiming(from, words[i - 1], w))) return;
	const segment = { words, time_from: timeFrom, time_to: timeTo, ref_from: refFrom, ref_to: refTo };
	if (invalidTimings({ ...segment, mappedReading: from })) return;

	const labels = clip.text.trim().split(/\s+/u);
	const next = words.slice();
	for (let first = 0; first < words.length; first++) {
		let last = first;
		while (last + 1 < words.length && sharesWordTiming(from, words[last], words[last + 1])) last++;
		if (last === first) continue;
		if (!sharesWordTiming(to, words[first], words[first + 1])) {
			// Sans frontière acoustique interne, répartir la durée à parts égales.
			const { start, end } = words[first];
			const step = (end - start) / (last - first + 1);
			for (let i = first; i <= last; i++) {
				next[i] = {
					...words[i],
					word: labels[i],
					start: start + step * (i - first),
					end: i === last ? end : start + step * (i - first + 1)
				};
			}
		}
		first = last;
	}
	if (next.some((w, i) => w !== words[i])) {
		clip.alignmentMetadata = { ...alignment, words: next };
		clip.needsWbwTimestampReview = false;
	}
}

/** Contrôle les occurrences et les bornes relatives avant tout arrondi ou découpage.
 * @param {SegmentationSegment} segment Réponse du moteur.
 * @returns {boolean} Vrai si au moins un repère est manquant ou incohérent.
 */
export function invalidTimings(segment: SegmentationSegment): boolean {
	const words = segment.words ?? [];
	const duration = (segment.time_to ?? 0) - (segment.time_from ?? 0);
	const start = parseVerseRef(segment.ref_from);
	const end = parseVerseRef(segment.ref_to);
	if (!start || !end) {
		if (segment.special_type !== "Isti'adha" && segment.special_type !== 'Basmala') return false;
		if (words.length !== (segment.special_type === 'Basmala' ? 4 : 5)) return true;
	}
	if (!Array.isArray(words) || !words.length || !Number.isFinite(duration) || duration <= 0)
		return true;
	let previous: TranscriptWordTiming | undefined;
	let expected = start;
	for (const word of words) {
		if (
			!Number.isFinite(word?.start) ||
			!Number.isFinite(word.end) ||
			word.start < 0 ||
			(previous &&
				word.start + 0.001 < previous.end &&
				!sharesWordTiming(segment.mappedReading, previous, word)) ||
			word.end <= word.start ||
			word.end > duration + 0.001
		)
			return true;
		previous = word;
		if (!expected) continue;
		const { surah, verse, word: index } = expected;
		if (word.location !== [surah, verse, index].join(':')) return true;
		expected =
			index === getVerseWordCount(surah, verse)
				? { surah, verse: verse + 1, word: 1 }
				: { surah, verse, word: index + 1 };
	}
	return !!end && words.at(-1)?.location !== segment.ref_to;
}

/** Conserve séparément les alertes de texte, de couverture et de synchronisation.
 * @param {SubtitleClip | PredefinedSubtitleClip} clip Clip préparé ou recalé.
 * @param {SegmentationSegment[]} segments Occurrences à l’origine du clip.
 * @returns {void} Met à jour les indicateurs persistants.
 */
export function reviewAlignment(
	clip: SubtitleClip | PredefinedSubtitleClip,
	segments: SegmentationSegment[]
): void {
	clip.needsReview ||= segments.some(
		(s) =>
			(s.confidence != null &&
				(!Number.isFinite(s.confidence) || s.confidence <= 0.75 || s.confidence > 1)) ||
			s.words?.some((w) => w.score != null && w.score <= 0.75) ||
			(s.review_checks?.row?.forced && s.review_checks.row.forced !== 'ok') ||
			s.review_checks?.joins?.some((j) => j.review) ||
			s.has_repeated_words ||
			s.words?.some((w) => w.is_repetition)
	);
	clip.needsCoverageReview ||= segments.some(
		(s) => s.has_missing_words || s.potentially_undersegmented
	);
	clip.needsWbwTimestampReview = segments.some(invalidTimings);
	clip.hasBeenVerified = false;
}
