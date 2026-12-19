import {
	durationBetweenMs,
	durationMs,
	timelineMsToSeconds,
	timelineSecondsToMs,
	toSeconds
} from '$lib/core/time';
import type {
	ApplySegmentationResponseParams,
	SegmentationDraft,
	SegmentationSegment,
	StoredAlignedSegment
} from './types';

/**
 * Élargit les bornes des segments comme l'aligneur cloud (`pad_left_ms` / `pad_right_ms`).
 *
 * Chaque début recule de `padLeftMs` et chaque fin avance de `padRightMs`, sans jamais
 * chevaucher le segment voisin. Les mots, relatifs au début du segment, sont décalés
 * pour rester à la même position absolue.
 *
 * @param {SegmentationSegment[]} segments Segments triés par temps (modifiés en place).
 * @param {number} padLeftMs Avance du début de chaque segment (ms).
 * @param {number} padRightMs Retard de la fin de chaque segment (ms).
 * @param {number} [audioDurationS] Durée de l'audio, pour borner la fin du dernier segment.
 * @returns {void}
 */
export function padSegmentBoundaries(
	segments: SegmentationSegment[],
	padLeftMs: number,
	padRightMs: number,
	audioDurationS?: number
): void {
	const padLeftS = toSeconds(durationMs(padLeftMs));
	const padRightS = toSeconds(durationMs(padRightMs));
	const timed = segments.filter(
		(segment) => typeof segment.time_from === 'number' && typeof segment.time_to === 'number'
	);
	let previousEndS = 0;

	timed.forEach((segment, i) => {
		const originalFromS = segment.time_from!;
		const nextFromS = timed[i + 1]?.time_from ?? audioDurationS ?? Infinity;
		const timeFrom = Math.min(originalFromS, Math.max(previousEndS, originalFromS - padLeftS));
		const timeTo = Math.max(segment.time_to!, Math.min(nextFromS, segment.time_to! + padRightS));
		segment.time_from = timeFrom;
		segment.time_to = timeTo;
		previousEndS = timeTo;

		const shiftS = originalFromS - timeFrom;
		if (shiftS > 0 && segment.words) {
			segment.words = segment.words.map((word) => ({
				...word,
				start: word.start + shiftS,
				end: word.end + shiftS
			}));
		}
	});
}

/**
 * Applique les marges après le recalage ou le découpage, sans déplacer les mots dans l'audio.
 * @param {SegmentationDraft['clips']} clips Sous-titres du brouillon triés par début.
 * @param {StoredAlignedSegment[]} stored Alignements à conserver dans le projet.
 * @param {ApplySegmentationResponseParams['localOptions']} options Marges locales et fin du mix.
 * @returns {void}
 */
export function padLocalDraft(
	clips: SegmentationDraft['clips'],
	stored: StoredAlignedSegment[],
	options: ApplySegmentationResponseParams['localOptions']
): void {
	if (!options || (!options.padLeftMs && !options.padRightMs)) return;
	const segments = clips.map((clip) => ({
		time_from: timelineMsToSeconds(clip.startTime),
		time_to: timelineMsToSeconds(clip.endTime),
		words: clip.alignmentMetadata?.words
	}));
	padSegmentBoundaries(segments, options.padLeftMs, options.padRightMs, options.durationS);
	const byId = new Map(stored.map((segment) => [segment.clipId, segment]));
	clips.forEach((clip, index) => {
		const alignment = byId.get(clip.id);
		// Les clips non reconnus bornent la marge des voisins mais gardent leurs propres temps.
		if (!alignment || !clip.alignmentMetadata) return;
		const { time_from, time_to, words } = segments[index];
		clip.startTime = timelineSecondsToMs(time_from);
		clip.endTime = timelineSecondsToMs(time_to);
		clip.duration = durationBetweenMs(clip.startTime, clip.endTime);
		clip.alignmentMetadata.timeFrom = time_from;
		clip.alignmentMetadata.timeTo = time_to;
		clip.alignmentMetadata.words = words ?? [];
		alignment.words = clip.alignmentMetadata.words;
	});
}
