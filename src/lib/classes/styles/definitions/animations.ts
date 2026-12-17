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

export const animationVariantCounts = [32, 32, 16, 8, 8, 8, 8, 8, 8, 8, 8, 8] as const;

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
	enabled?: boolean;
	sync?: 'fixed' | 'clip' | 'ayah' | 'word';
	duration?: number;
	delay?: number;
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
		const { easing, origin, repeat, unit, sync } = a;
		return (
			(unit === undefined || ['block', 'line', 'word'].includes(unit)) &&
			(sync === undefined || ['fixed', 'clip', 'ayah', 'word'].includes(sync)) &&
			(repeat === undefined || (Number.isInteger(repeat) && repeat >= 0 && repeat <= 0xffffffff)) &&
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
