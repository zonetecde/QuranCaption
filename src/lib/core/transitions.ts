import type { Interval } from './tracks';

export const transitionCatalog = {
	'cross-dissolve': { kind: 'video', group: 'dissolve' },
	'additive-dissolve': { kind: 'video', group: 'dissolve' },
	'non-additive-dissolve': { kind: 'video', group: 'dissolve' },
	'blur-dissolve': { kind: 'video', group: 'dissolve' },
	'dip-to-color': { kind: 'video', group: 'dissolve' },
	push: { kind: 'video', group: 'motion' },
	slide: { kind: 'video', group: 'motion' },
	'zoom-in': { kind: 'video', group: 'motion' },
	'zoom-out': { kind: 'video', group: 'motion' },
	'edge-wipe': { kind: 'video', group: 'wipe' },
	'clock-wipe': { kind: 'video', group: 'wipe' },
	'barn-door': { kind: 'video', group: 'wipe' },
	'circle-iris': { kind: 'video', group: 'iris' },
	'diamond-iris': { kind: 'video', group: 'iris' },
	'rectangle-iris': { kind: 'video', group: 'iris' },
	'cross-fade-0db': { kind: 'audio', group: 'audio' },
	'cross-fade-plus-3db': { kind: 'audio', group: 'audio' },
	'cross-fade-minus-3db': { kind: 'audio', group: 'audio' }
} as const;

export type TransitionEffect = keyof typeof transitionCatalog;
export type TransitionAlignment = 'start' | 'center' | 'end';
export type TransitionLook = {
	effect: TransitionEffect;
	curve: [number, number];
	settings: { angle?: number; softness?: number; strength?: number; color?: string };
};
export type TrackTransition = TransitionLook & {
	outgoingId: number;
	incomingId: number;
	duration: number;
	alignment: TransitionAlignment;
};

/**
 * Finds the boundary between two nonempty, abutting clips, including legacy 1 ms spacing.
 * @param {Interval} outgoing Earlier clip.
 * @param {Interval} incoming Later clip.
 * @returns {number | undefined} Cut time in milliseconds.
 */
export function transitionCutTime(outgoing: Interval, incoming: Interval): number | undefined {
	const gap = incoming.startTime - outgoing.endTime;
	if (
		gap >= 0 &&
		gap <= 1 &&
		outgoing.endTime > outgoing.startTime &&
		incoming.endTime > incoming.startTime
	)
		return incoming.startTime;
}

/**
 * Positions the transition without moving either clip.
 * @param {number} cutTime Cut time in milliseconds.
 * @param {number} duration Requested length in milliseconds.
 * @param {TransitionAlignment} alignment Placement relative to the cut.
 * @returns {{start:number;end:number}} Absolute bounds in milliseconds.
 */
export function transitionRange(cutTime: number, duration: number, alignment: TransitionAlignment) {
	const before = alignment === 'center' ? duration / 2 : alignment === 'end' ? duration : 0;
	return { start: cutTime - before, end: cutTime + (duration - before) };
}

/** @param {unknown} value Control ordinate or effect strength. @returns {boolean} Within [0, 1]. */
function unitValue(value: unknown): boolean {
	return typeof value === 'number' && value >= 0 && value <= 1;
}

/**
 * Validates a stored transition's fields without reference to an editor or renderer.
 * @param {unknown} value Transition decoded from project data.
 * @returns {boolean} Whether the value matches the V4 transition shape.
 */
export function validTrackTransition(value: unknown): value is TrackTransition {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	const { outgoingId, incomingId, duration, alignment, effect, curve, settings } =
		value as TrackTransition;
	return (
		Number.isSafeInteger(outgoingId) &&
		Number.isSafeInteger(incomingId) &&
		outgoingId !== incomingId &&
		typeof duration === 'number' &&
		Number.isFinite(duration) &&
		duration > 0 &&
		['start', 'center', 'end'].includes(alignment) &&
		typeof effect === 'string' &&
		Object.hasOwn(transitionCatalog, effect) &&
		Array.isArray(curve) &&
		curve.length === 2 &&
		curve.every(unitValue) &&
		settings != null &&
		typeof settings === 'object' &&
		!Array.isArray(settings) &&
		(settings.angle === undefined || Number.isFinite(settings.angle)) &&
		(settings.softness === undefined || unitValue(settings.softness)) &&
		(settings.strength === undefined || unitValue(settings.strength)) &&
		(settings.color === undefined ||
			(typeof settings.color === 'string' && /^#[\da-f]{6}$/i.test(settings.color)))
	);
}
