// Microsecondes entières dans le cœur. Le JSON V4 et l'éditeur conservent leurs millisecondes.
declare const clock: unique symbol;
type Ticks<K extends string> = number & { readonly [clock]: K };
export type TimelineTime = Ticks<'timeline'>;
export type RelativeTime = Ticks<'relative'>;
export type SourceTime = Ticks<'source'>;
export type Duration = Ticks<'duration'>;

/** @param {number} value Microsecondes calculées. @returns {number} Entier représentable sans perte. */
function ticks(value: number): number {
	const result = Math.round(value);
	if (!Number.isSafeInteger(result)) throw new RangeError('Invalid time');
	return result;
}

/** @param {number} ms Position du montage. @returns {TimelineTime} Instant absolu. */
export function timelineMs(ms: number): TimelineTime {
	return ticks(ms * 1000) as TimelineTime;
}

/** @param {number} seconds Position du montage. @returns {TimelineTime} Instant absolu. */
export function timelineSeconds(seconds: number): TimelineTime {
	return ticks(seconds * 1_000_000) as TimelineTime;
}

/** @param {number} ms Décalage signé. @returns {RelativeTime} Position locale. */
export function relativeMs(ms: number): RelativeTime {
	return ticks(ms * 1000) as RelativeTime;
}

/** @param {number} seconds Décalage signé. @returns {RelativeTime} Position locale. */
export function relativeSeconds(seconds: number): RelativeTime {
	return ticks(seconds * 1_000_000) as RelativeTime;
}

/** @param {number} ms Position dans le fichier média. @returns {SourceTime} Instant source. */
export function sourceMs(ms: number): SourceTime {
	return ticks(ms * 1000) as SourceTime;
}

/** @param {number} ms Durée en millisecondes. @returns {Duration} Durée positive ou nulle. */
export function durationMs(ms: number): Duration {
	return ticks(Math.max(0, ms) * 1000) as Duration;
}

/** @param {number} seconds Durée du média. @returns {Duration} Microsecondes non négatives. */
export function durationSeconds(seconds: number): Duration {
	return ticks(Math.max(0, seconds) * 1_000_000) as Duration;
}

/** @param {number} ms Instant du montage. @param {number} originMs Début du segment. @returns {number} Position locale WBW en secondes. */
export function wordOffsetSeconds(ms: number, originMs: number): number {
	return toSeconds(relativeTo(timelineMs(ms), timelineMs(originMs)));
}

/** @param {TimelineTime} start Début. @param {TimelineTime} end Fin exclusive. @returns {Duration} Durée. */
export function durationBetween(start: TimelineTime, end: TimelineTime): Duration {
	return ticks(Math.max(0, end - start)) as Duration;
}

/** @param {TimelineTime} time Position. @param {TimelineTime} origin Origine du clip. @returns {RelativeTime} Décalage signé. */
export function relativeTo(time: TimelineTime, origin: TimelineTime): RelativeTime {
	return ticks(time - origin) as RelativeTime;
}

/** @param {TimelineTime} origin Origine du clip. @param {RelativeTime} offset Position locale. @returns {TimelineTime} Position du montage. */
export function absoluteAt(origin: TimelineTime, offset: RelativeTime): TimelineTime {
	return ticks(origin + offset) as TimelineTime;
}

/** @param {SourceTime} origin Début dans le média. @param {RelativeTime} offset Décalage local. @returns {SourceTime} Position de lecture. */
export function sourceAt(origin: SourceTime, offset: RelativeTime): SourceTime {
	return ticks(origin + offset) as SourceTime;
}

/**
 * @param {SourceTime} time Position de la diction dans le fichier original.
 * @param {SourceTime} first Premier échantillon retenu après rognage.
 * @param {TimelineTime} start Début du clip dans le montage.
 * @returns {TimelineTime} Position du son dans le montage avant bornage au clip.
 */
export function timelineAtSource(
	time: SourceTime,
	first: SourceTime,
	start: TimelineTime
): TimelineTime {
	return ticks(start + (time - first)) as TimelineTime;
}

/** @param {number} seconds Repère local d'un mot. @param {RelativeTime} offset Décalage du clip. @returns {number} Secondes recalées. */
export function shiftWord(seconds: number, offset: RelativeTime): number {
	return ticks(relativeSeconds(seconds) + offset) / 1_000_000;
}

/** @param {number} ms Position dans le document. @returns {number} Millisecondes à la précision du montage. */
export function normalizeTimeMs(ms: number): number {
	return toMs(timelineMs(ms));
}

/** @param {Ticks<string>} time Instant ou durée. @returns {number} Millisecondes du document. */
export function toMs(time: Ticks<string>): number {
	return time / 1000;
}

/** @param {Ticks<string>} time Instant ou durée. @returns {number} Secondes média ou d'alignement. */
export function toSeconds(time: Ticks<string>): number {
	return time / 1_000_000;
}

/** @param {number} ms Position du montage. @returns {number} Position absolue en secondes. */
export function timelineMsToSeconds(ms: number): number {
	return toSeconds(timelineMs(ms));
}

/** @param {number} seconds Position absolue. @returns {number} Position du montage en millisecondes. */
export function timelineSecondsToMs(seconds: number): number {
	return toMs(timelineSeconds(seconds));
}

/** @param {number} startMs Début. @param {number} endMs Fin exclusive. @returns {number} Durée en millisecondes. */
export function durationBetweenMs(startMs: number, endMs: number): number {
	return toMs(durationBetween(timelineMs(startMs), timelineMs(endMs)));
}

/** @param {readonly {start:number,end:number}[]} ranges Coupes en millisecondes. @returns {Duration} Durée utile sans arrondi par coupe. */
export function rangesDuration(ranges: readonly { start: number; end: number }[]): Duration {
	let total = 0;
	for (const { start, end } of ranges) total += durationBetween(timelineMs(start), timelineMs(end));
	return ticks(total) as Duration;
}

/** @param {number} originS Début du segment. @param {number} offsetS Décalage du mot. @returns {number} Position absolue en millisecondes. */
export function wordTimeMs(originS: number, offsetS: number): number {
	return toMs(absoluteAt(timelineSeconds(originS), relativeSeconds(offsetS)));
}

// Fraction transmise telle quelle au moteur natif et à FFmpeg. Pour les cadences
// entières, le champ historique fps reste inchangé et le dénominateur vaut 1.
export type FrameRate = Readonly<{ fps: number; fpsDenominator: number }>;

/** @param {number} value Champ de cadence en cours de saisie. @returns {number} Cadence lisible pendant une saisie incomplète. */
export function playbackFps(value: number): number {
	return value >= 1 && value <= 120 ? value : 30;
}

/** @param {number} value Cadence saisie. @returns {FrameRate} Fraction exacte pour les cadences NTSC usuelles. */
export function frameRate(value: number): FrameRate {
	if (!Number.isFinite(value) || value < 1 || value > 120) throw new RangeError('Invalid fps');
	for (const fps of [24000, 30000, 48000, 60000, 120000]) {
		if (value === fps / 1001 || value === Number((fps / 1001).toFixed(3)))
			return { fps, fpsDenominator: 1001 };
	}
	const fpsDenominator = Number.isInteger(value) ? 1 : 1_000_000;
	return { fps: Math.round(value * fpsDenominator), fpsDenominator };
}

/**
 * Calcule chaque image depuis l'origine, sans additionner de durées arrondies.
 * @param {number} index Numéro d'image depuis zéro.
 * @param {FrameRate} rate Cadence du montage.
 * @returns {TimelineTime} Position arrondie à la microseconde la plus proche.
 */
export function frameTime(index: number, rate: FrameRate): TimelineTime {
	const denominator = BigInt(rate.fps);
	const scaled = BigInt(Math.abs(index)) * BigInt(rate.fpsDenominator) * 1_000_000n;
	return ticks(
		Math.sign(index) * Number((scaled + denominator / 2n) / denominator)
	) as TimelineTime;
}

/**
 * @param {TimelineTime} time Position de coupe.
 * @param {FrameRate} rate Cadence du montage.
 * @returns {number} Première image dont la position arrondie atteint cette borne.
 */
export function firstFrameAtOrAfter(time: TimelineTime, rate: FrameRate): number {
	const scale = 1_000_000n * BigInt(rate.fpsDenominator);
	const scaled = BigInt(time) * BigInt(rate.fps);
	const index = Number((time < 0 ? scaled - scale + 1n : scaled) / scale);
	return frameTime(index, rate) < time ? index + 1 : index;
}

export type TimedOverlayRange = {
	startTime: number;
	endTime: number;
};
