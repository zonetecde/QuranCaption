import type { Animation } from '$lib/classes/styles/definitions/animations';

export type AnimationClock = {
	range: number[];
	ayah?: number[];
	times?: number[][];
	clipId?: number;
};
export type Interval = { left: number; right: number; start: number; length: number };

/** @param {Animation} a Settings. @returns {boolean} Whether the native clock uses verse bounds. */
export function usesAyah(a: Animation): boolean {
	return a.sync === 'ayah' || (a.sync !== 'word' && !!a.wholeAyah);
}

/** @param {AnimationClock} clock Visible clip and verse. @param {Animation} a Settings.
 * @param {number} family Native slot. @returns {object} Requested bounds before edge compression. */
function requested(clock: AnimationClock, a: Animation, family: number) {
	const [start, end] = usesAyah(a) && clock.ayah ? clock.ayah : clock.range;
	const length = end - start;
	const delay = a.sync === 'word' ? 0 : Math.max(0, a.delay ?? 0);
	const fixed = a.sync === 'fixed' || (!a.sync && family < 2);
	const span =
		(family >= 2 && a.repeat === 0) || !fixed
			? Math.max(0, length - delay)
			: (a.duration ?? (family < 2 ? 1000 : 500));
	return { start, length, delay, span };
}

/** @param {AnimationClock} clock Visible clip and verse. @param {Animation} a Settings.
 * @param {number} family Native slot. @param {Animation} [other] Opposite transition.
 * @returns {number} Only active time-based edges with identical bounds share the available time. */
function oppositeSpan(
	clock: AnimationClock,
	a: Animation,
	family: number,
	other?: Animation
): number {
	if (
		family >= 2 ||
		a.sync === 'word' ||
		!other ||
		other.enabled === false ||
		other.sync === 'word' ||
		(other.variant === 0 && other.duration === 0)
	)
		return 0;
	const { start, length } = requested(clock, a, family);
	const pair = requested(clock, other, 1 - family);
	return pair.start === start && pair.length === length ? pair.delay + pair.span : 0;
}

/** @param {AnimationClock} clock Visible clip and verse. @param {Animation} a Settings.
 * @param {number} family Native slot. @param {Animation} [other] Opposite transition.
 * @returns {Interval} Effective bar, matching motion_interval in timing.rs. */
export function animationInterval(
	clock: AnimationClock,
	a: Animation,
	family: number,
	other?: Animation
): Interval {
	const { start, length, delay, span } = requested(clock, a, family);
	if (a.sync === 'word' && clock.times) {
		const left = Math.min(length, Math.max(0, (clock.times[0]?.[0] ?? start) - start));
		const right = Math.max(left, Math.min(length, (clock.times.at(-1)?.[1] ?? start) - start));
		return { left, right, start, length };
	}
	const total = delay + span + oppositeSpan(clock, a, family, other);
	const scale = family < 2 && total > length ? length / total : 1;
	const offset = Math.min(length, delay * scale);
	const width = Math.min(length - offset, span * scale);
	const left = family === 1 ? length - offset - width : offset;
	return { left, right: left + width, start, length };
}

/** @param {AnimationClock} clock Visible clip and verse. @param {Animation} a Original settings.
 * @param {number} family Native slot. @param {Interval} bar Desired effective interval.
 * @param {Animation} [other] Opposite transition. @returns {Animation} Fixed settings for the dragged edge only. */
export function resizeAnimation(
	clock: AnimationClock,
	a: Animation,
	family: number,
	bar: Interval,
	other?: Animation
): Animation {
	const { left, right, length } = bar;
	const delay = family === 1 ? length - right : left;
	if (length <= 0 || a.sync === 'word') return a;
	const otherSpan = oppositeSpan(clock, a, family, other);
	// Bound the inverse of proportional compression. An existing longer setting
	// can shrink on a short clip, but dragging here must never inflate it.
	const current = requested(clock, a, family);
	const limit = Math.max(length, current.delay + current.span);
	const maxExtent = (length * limit) / (limit + otherSpan);
	const extent = Math.min(maxExtent, family === 1 ? length - left : right);
	const factor = otherSpan ? Math.max(1, otherSpan / (length - extent)) : 1;
	const total = Math.min(limit, Math.round(extent * factor));
	const offset = Math.max(0, Math.min(total - 1, Math.round(delay * factor)));
	return {
		...a,
		sync: 'fixed',
		wholeAyah: usesAyah(a),
		duration: Math.min(3600000, Math.max(1, total - offset)),
		delay: Math.min(3600000, offset),
		repeat: a.repeat === 0 ? 1 : a.repeat
	};
}
