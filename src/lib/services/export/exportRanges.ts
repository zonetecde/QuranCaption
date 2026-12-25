import type { Project } from '$lib/classes/project/Project';
import {
	PredefinedSubtitleClip,
	SubtitleClip,
	type Clip,
	type PredefinedSubtitleType
} from '$lib/classes/timeline/clips/Clip.svelte';

export interface TimeRange {
	start: number;
	end: number;
}

const RETAINED_PREDEFINED_RECITATION_TYPES = new Set<PredefinedSubtitleType>([
	'Basmala',
	"Isti'adha",
	'Amin'
]);

/**
 * Regroupe les clips de récitation conservés dans l'export et ajoute les marges de coupe.
 * @param {Clip[]} clips Clips de sous-titres ordonnables de la timeline source.
 * @param {number} rangeStart Début de la plage d'export en millisecondes.
 * @param {number} rangeEnd Fin de la plage d'export en millisecondes.
 * @param {number} minimumSilenceMs Silence minimal à retirer entre deux récitations.
 * @param {number} cutMarginMs Marge conservée autour de chaque plage de récitation.
 * @returns {TimeRange[]} Plages de récitation concaténées par l'export vidéo.
 */
export function getRecitationRangesForExport(
	clips: Clip[],
	rangeStart: number,
	rangeEnd: number,
	minimumSilenceMs: number,
	cutMarginMs: number
): TimeRange[] {
	const orderedClips = clips.every((c, i) => !i || clips[i - 1].startTime <= c.startTime)
		? clips
		: [...clips].sort((a, b) => a.startTime - b.startTime);
	let separatorEnd = -Infinity;
	const ranges: TimeRange[] = [];
	const clampedMinimumSilenceMs = Math.max(0, minimumSilenceMs);

	for (const clip of orderedClips) {
		if (clip.startTime >= rangeEnd) break;
		if (clip.endTime <= rangeStart || clip.endTime <= clip.startTime) continue;
		if (clip instanceof PredefinedSubtitleClip) {
			if (!RETAINED_PREDEFINED_RECITATION_TYPES.has(clip.predefinedSubtitleType)) {
				separatorEnd = Math.max(separatorEnd, clip.endTime);
				continue;
			}
		} else if (!(clip instanceof SubtitleClip)) continue;
		const start = Math.max(rangeStart, clip.startTime);
		const end = Math.min(rangeEnd, clip.endTime);
		const current = ranges.at(-1);
		if (!current) {
			ranges.push({ start, end });
			continue;
		}

		if (separatorEnd < current.end && start - current.end < clampedMinimumSilenceMs) {
			current.end = Math.max(current.end, end);
		} else {
			ranges.push({ start, end });
		}
	}

	const paddedRanges: TimeRange[] = [];
	const clampedCutMarginMs = Math.max(0, cutMarginMs);
	for (const range of ranges) {
		const paddedRange = {
			start: Math.max(rangeStart, range.start - clampedCutMarginMs),
			end: Math.min(rangeEnd, range.end + clampedCutMarginMs)
		};
		const previous = paddedRanges.at(-1);
		if (previous && paddedRange.start <= previous.end) {
			previous.end = Math.max(previous.end, paddedRange.end);
		} else {
			paddedRanges.push(paddedRange);
		}
	}

	return paddedRanges;
}

/**
 * Convertit un timestamp source vers la timeline obtenue après concaténation des plages conservées.
 * @param {number} timeMs Timestamp dans la timeline originale.
 * @param {TimeRange[]} ranges Plages conservées, triées dans l'ordre de lecture.
 * @returns {number} Timestamp correspondant dans la vidéo raccourcie.
 */
export function mapTimeToExportRanges(timeMs: number, ranges: TimeRange[]): number {
	let elapsedMs = 0;

	for (const range of ranges) {
		if (timeMs < range.start) return elapsedMs;
		if (timeMs <= range.end) return elapsedMs + timeMs - range.start;
		elapsedMs += range.end - range.start;
	}

	return elapsedMs;
}

/**
 * Retire des plages temporelles d'une liste de segments conservés.
 * @param {TimeRange[]} ranges Plages sources à conserver.
 * @param {TimeRange[]} excludedRanges Plages à retirer, éventuellement superposées.
 * @returns {TimeRange[]} Plages restantes, triées dans l'ordre de lecture.
 */
export function excludeTimeRanges(ranges: TimeRange[], excludedRanges: TimeRange[]): TimeRange[] {
	let remainingRanges = ranges
		.filter((range) => range.end > range.start)
		.sort((a, b) => a.start - b.start)
		.map((range) => ({ ...range }));

	for (const excluded of excludedRanges
		.filter((range) => range.end > range.start)
		.sort((a, b) => a.start - b.start)) {
		remainingRanges = remainingRanges.flatMap((range) => {
			if (excluded.end <= range.start || excluded.start >= range.end) return [range];

			const parts: TimeRange[] = [];
			if (excluded.start > range.start) {
				parts.push({ start: range.start, end: Math.min(excluded.start, range.end) });
			}
			if (excluded.end < range.end) {
				parts.push({ start: Math.max(excluded.end, range.start), end: range.end });
			}
			return parts;
		});
	}

	return remainingRanges;
}

/**
 * Calcule une capture à la fin de chaque sous-titre intersectant la plage d'images.
 * @param {readonly { startTime: number; endTime: number }[]} clips Sous-titres à exporter.
 * @param {number} rangeStart Début inclus de la plage en millisecondes.
 * @param {number} rangeEnd Fin exclue de la plage en millisecondes.
 * @returns {number[]} Instants de capture ordonnés, à la fin de chaque sous-titre moins 1 ms.
 */
export function getSubtitleImageCaptureTimings(
	clips: readonly { startTime: number; endTime: number }[],
	rangeStart: number,
	rangeEnd: number
): number[] {
	if (!(rangeEnd > rangeStart)) return [];
	return clips
		.filter(
			(clip) =>
				clip.endTime > rangeStart && clip.startTime < rangeEnd && clip.endTime > clip.startTime
		)
		.sort((a, b) => a.startTime - b.startTime)
		.map((clip) => Math.max(clip.startTime, clip.endTime - 1));
}

/** @param {Project} project Projet source. @param {number} start Début inclus. @param {number} end Fin exclue.
 * @param {boolean} only Récitation uniquement. @returns {TimeRange[]} Intervalles réellement lus. */
export function retainedRanges(
	project: Project,
	start: number,
	end: number,
	only = project.projectEditorState.export.exportOnlyRecitation
): TimeRange[] {
	const state = project.projectEditorState.export;
	if (!(end > start && start >= 0)) return [];
	const segments =
		only && project.kind !== 'speech'
			? getRecitationRangesForExport(
					project.content.timeline.getSubtitleTrack().clips,
					start,
					end,
					state.recitationMinimumSilenceMs ?? 3000,
					state.recitationCutMarginMs ?? 350
				)
			: [{ start, end }];
	return excludeTimeRanges(
		segments,
		(state.exportRangeMode === 'time' || !state.exportRangeMode
			? (state.skipRanges ?? [])
			: []
		).map((r) => ({ start: r.startTime, end: r.endTime }))
	);
}
/**
 * Autorise une fin prolongée tant que la sélection commence dans le projet.
 * @param {number} start Début en millisecondes.
 * @param {number} end Fin en millisecondes.
 * @param {number} duration Durée du projet en millisecondes.
 * @returns {boolean} Plage vidéo exportable.
 */
export function validVideoRange(start: number, end: number, duration: number): boolean {
	return (
		Number.isFinite(duration) &&
		start >= 0 &&
		start < duration &&
		Number.isFinite(end) &&
		end > start
	);
}

/** @param {number} ms Durée retenue. @returns {number} Durée ajoutée après fondu. */
export function promotionDuration(ms: number): number {
	return ms > 0 ? 3500 - Math.min(400, ms / 2) : 0;
}
/** @param {Project} project Projet source. @returns {{width:number,height:number}} Dimensions paires de sortie. */
export function outputDimensions(project: Project) {
	const { width, height } = project.content.videoStyle
		.getStylesOfTarget('global')
		.findStyle('video-dimension')!.value as { width: number; height: number };
	const size = project.projectEditorState.export.outputSize;
	const scale = size ? size / Math.min(width, height) : 1;
	return {
		width: Math.round((width * scale) / 2) * 2,
		height: Math.round((height * scale) / 2) * 2
	};
}
