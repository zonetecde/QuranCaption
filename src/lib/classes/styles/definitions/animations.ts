import { validWordAppearance, type WordAppearance } from '$lib/core/wordAppearance';
/** Native slots are shared by the style catalogue, renderer and personal compositions. */
export const animationKeys = [
	'animation-0',
	'animation-1',
	'animation-2',
	'animation-3',
	'animation-4',
	'animation-5',
	'animation-6',
	'animation-7',
	'animation-8',
	'animation-9',
	'animation-10',
	'animation-11'
] as const;

export const animationVariantCounts = [32, 32, 16, 8, 8, 8, 8, 8, 8, 8, 8, 14] as const;

export const animationProperties = animationKeys.map((id) => ({
	id,
	valueType: 'animation' as const,
	value: '',
	name: 'Animation',
	description: 'Text animation settings',
	icon: 'animation'
}));

export type Animation = {
	variant: number;
	appearance?: WordAppearance;
	additional?: Animation[];
	enabled?: boolean;
	sync?: 'fixed' | 'clip' | 'ayah' | 'word';
	duration?: number;
	delay?: number;
	fadeIn?: number;
	fadeOut?: number;
	moveDuration?: number;
	repeat?: number;
	pingPong?: boolean;
	reverse?: boolean;
	intensity?: number;
	origin?: [number, number];
	stagger?: number;
	unit?: 'block' | 'line' | 'word';
	easing?: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | [number, number, number, number];
	wholeAyah?: boolean;
};

/** @param {Animation|null|undefined} animation Stored family. @returns {Animation[]} Individual settings in paint order. */
export function animationList(animation?: Animation | null): Animation[] {
	if (!animation) return [];
	if (!animation.additional) return [animation];
	const { additional, ...first } = animation;
	return [first, ...additional];
}

/** @param {Animation[]} items Individual settings. @returns {Animation|undefined} One style value for the whole family. */
export function animationStack(items: Animation[]): Animation | undefined {
	return items.length > 1 ? { ...items[0], additional: items.slice(1) } : items[0];
}

/** @param {unknown} value Serialized style value. @returns {Animation|undefined} Empty slots deliberately suppress an inherited animation. */
export function parseAnimation(value: unknown): Animation | undefined {
	if (typeof value !== 'string' || !value) return;
	const animation: Animation = JSON.parse(value);
	if (!Number.isInteger(animation?.variant) || animation.variant < 0)
		throw new TypeError('Invalid animation variant');
	return animation;
}

/** @param {string} key Native slot. @param {string} value Persisted definition.
 * @returns {boolean} Reject malformed settings at document load before publishing a scene. */
export function validAnimation(key: string, value: string): boolean {
	if (value === '') return true;
	const family = animationKeys.findIndex((id) => id === key);
	try {
		const a = parseAnimation(value);
		if (!a || !(a.variant < animationVariantCounts[family])) return false;
		if (a.additional !== undefined) {
			if (
				family < 2 ||
				!Array.isArray(a.additional) ||
				a.additional.length >= animationVariantCounts[family]
			)
				return false;
			const variants = new Set([a.variant]);
			for (const item of a.additional) {
				if (
					item.additional !== undefined ||
					variants.has(item.variant) ||
					!validAnimation(key, JSON.stringify(item))
				)
					return false;
				variants.add(item.variant);
			}
		}
		const { easing, origin, repeat, unit, sync } = a;
		return (
			validWordAppearance(a.appearance) &&
			(unit === undefined || ['block', 'line', 'word'].includes(unit)) &&
			(sync === undefined || ['fixed', 'clip', 'ayah', 'word'].includes(sync)) &&
			(repeat === undefined || (Number.isInteger(repeat) && repeat >= 0 && repeat <= 0xffffffff)) &&
			[a.fadeIn, a.fadeOut, a.moveDuration].every(
				(n) => n === undefined || (Number.isFinite(n) && n >= 0 && n <= 3600000)
			) &&
			[a.duration, a.delay, a.intensity, a.stagger].every(
				(n) => n === undefined || Number.isFinite(n)
			) &&
			[a.reverse, a.pingPong, a.wholeAyah, a.enabled].every(
				(b) => b === undefined || typeof b === 'boolean'
			) &&
			(origin === undefined ||
				(Array.isArray(origin) && origin.length === 2 && origin.every(Number.isFinite))) &&
			(easing === undefined ||
				(Array.isArray(easing)
					? easing.length === 4 && easing.every(Number.isFinite)
					: ['linear', 'easeIn', 'easeOut', 'easeInOut'].includes(easing)))
		);
	} catch {
		return false;
	}
}
