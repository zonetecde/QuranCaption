import { getVerseWordCount, parseVerseRef } from '$lib/core/quran';
import type { SegmentationSegment } from './types';
import type { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';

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
	if (!words.length || !Number.isFinite(duration) || duration <= 0) return true;
	let previous = 0;
	let expected = start;
	for (const word of words) {
		if (
			!Number.isFinite(word.start) ||
			!Number.isFinite(word.end) ||
			word.start < 0 ||
			word.start + 0.001 < previous ||
			word.end <= word.start ||
			word.end > duration + 0.001
		)
			return true;
		previous = word.end;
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
			s.review_checks?.joins?.some((j) => j.review)
	);
	clip.needsCoverageReview ||= segments.some(
		(s) =>
			s.has_missing_words ||
			s.potentially_undersegmented ||
			s.has_repeated_words ||
			s.words?.some((w) => w.is_repetition)
	);
	clip.needsWbwTimestampReview = segments.some(invalidTimings);
	clip.hasBeenVerified = false;
}
