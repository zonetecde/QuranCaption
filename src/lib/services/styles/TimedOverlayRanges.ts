import type { ScreenEffect } from '$lib/core/screenEffects';
import type { TimedOverlayRange } from '$lib/core/time';

export type { TimedOverlayRange };

export const MIN_TIMED_OVERLAY_DURATION = 100;

/**
 * Convertit une valeur inconnue en temps fini et positif.
 * @param {unknown} value Valeur à convertir.
 * @returns {number | null} Temps exploitable ou `null`.
 */
function toTimedOverlayTime(value: unknown): number | null {
	if (typeof value !== 'number' || !Number.isFinite(value)) return null;
	return Math.max(0, value);
}

/**
 * Nettoie une liste de plages temporelles et la trie si nécessaire.
 * @param {unknown} value Valeur potentiellement issue d'un projet sérialisé.
 * @param {boolean} [sort=true] Trie les plages par apparition.
 * @returns {TimedOverlayRange[]} Plages valides.
 */
export function normalizeTimedOverlayRanges(value: unknown, sort = true): TimedOverlayRange[] {
	if (!Array.isArray(value)) return [];

	const ranges = value.flatMap((item): TimedOverlayRange[] => {
		if (!item || typeof item !== 'object') return [];
		const raw = item as { startTime?: unknown; endTime?: unknown };
		const startTime = toTimedOverlayTime(raw.startTime);
		const endTime = toTimedOverlayTime(raw.endTime);
		return startTime !== null && endTime !== null && endTime > startTime
			? [{ startTime, endTime }]
			: [];
	});

	return sort ? ranges.sort((left, right) => left.startTime - right.startTime) : ranges;
}

/**
 * Modifie une borne sans invalider la durée minimale de la plage.
 * @param {TimedOverlayRange[]} ranges Plages actuelles.
 * @param {number} index Index de la plage à modifier.
 * @param {'startTime' | 'endTime'} field Borne à modifier.
 * @param {number} value Nouvelle valeur en millisecondes.
 * @returns {TimedOverlayRange[]} Nouvelles plages indépendantes de l'entrée.
 */
export function updateTimedOverlayRange(
	ranges: TimedOverlayRange[],
	index: number,
	field: 'startTime' | 'endTime',
	value: number
): TimedOverlayRange[] {
	if (!Number.isFinite(value) || !ranges[index]) return ranges.map((range) => ({ ...range }));

	const nextRanges = ranges.map((range) => ({ ...range }));
	const current = nextRanges[index];

	if (field === 'startTime') {
		const maximum = current.endTime - MIN_TIMED_OVERLAY_DURATION;
		current.startTime = Math.min(maximum, Math.max(0, value));
	} else {
		const minimum = current.startTime + MIN_TIMED_OVERLAY_DURATION;
		current.endTime = Math.max(minimum, value);
	}

	return nextRanges;
}

/**
 * Ajoute une plage après la dernière plage existante.
 * @param {TimedOverlayRange[]} ranges Plages actuelles.
 * @returns {TimedOverlayRange[]} Plages avec une nouvelle apparition.
 */
export function appendTimedOverlayRange(ranges: TimedOverlayRange[]): TimedOverlayRange[] {
	const normalizedRanges = normalizeTimedOverlayRanges(ranges);
	const startTime = (normalizedRanges.at(-1)?.endTime ?? 0) + 1000;
	return [...normalizedRanges, { startTime, endTime: startTime + 3000 }];
}

/** @param {ScreenEffect} fx Effet ouvert. @param {number} duration Durée du projet en ms.
 * @param {boolean} [merge] Réunir les chevauchements pour la lecture.
 * @returns {TimedOverlayRange[]} Apparitions dans l’ordre du montage. */
export function screenRanges(
	fx: Pick<ScreenEffect, 'start' | 'end' | 'additionalRanges'>,
	duration: number,
	merge = false
): TimedOverlayRange[] {
	const first = { startTime: fx.start, endTime: fx.end ?? duration };
	if (!fx.additionalRanges?.length || fx.end === null) return [first];
	const ranges = normalizeTimedOverlayRanges([first, ...fx.additionalRanges]);
	if (!merge) return ranges;
	const result: TimedOverlayRange[] = [];
	for (const range of ranges) {
		const last = result.at(-1);
		if (last && range.startTime < last.endTime)
			last.endTime = Math.max(last.endTime, range.endTime);
		else result.push(range);
	}
	return result;
}

/** @param {unknown} ranges Apparitions modifiées dans le panneau ou la timeline.
 * @returns {Partial<ScreenEffect>} Plage principale et apparitions suivantes, ou projet entier. */
export function screenTiming(
	ranges: unknown
): Pick<ScreenEffect, 'start' | 'end' | 'additionalRanges'> {
	const [first, ...additionalRanges] = normalizeTimedOverlayRanges(ranges);
	return { start: first?.startTime ?? 0, end: first?.endTime ?? null, additionalRanges };
}
