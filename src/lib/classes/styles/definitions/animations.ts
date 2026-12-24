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
	'animation-11',
	'animation-12'
] as const;

/** Offsets use the font size as a unit so the design follows the subtitle on every canvas. */
export const subtitleEchoes = [
	// Oversized echo
	{
		loop: 13,
		intensity: 0.11,
		echoSize: 1.75,
		echoOpacity: 0.16,
		echoX: 0,
		echoY: -0.58,
		layers: [{ offset: 1, color: undefined }]
	},
	// Split tones
	{
		loop: 2,
		intensity: 0.32,
		echoSize: 1,
		echoOpacity: 0.72,
		echoX: 0.09,
		echoY: 0,
		layers: [
			{ offset: -1, color: '#00eaff' },
			{ offset: 1, color: '#ff4076' }
		]
	},
	// Gilded steps
	{
		loop: 1,
		intensity: 0.46,
		echoSize: 1,
		echoOpacity: 0.54,
		echoX: 0.07,
		echoY: 0.12,
		layers: [
			{ offset: 3, color: '#b65329' },
			{ offset: 2, color: '#ec9038' },
			{ offset: 1, color: '#ffce69' }
		]
	},
	// Counterflow
	{
		loop: 6,
		intensity: 1.2,
		echoSize: 0.86,
		echoOpacity: 0.29,
		echoX: 0,
		echoY: 1.28,
		layers: [
			{ offset: -1, color: '#93cfef' },
			{ offset: 1, color: '#b3a5fc' }
		]
	},
	// Twin orbit
	{
		loop: 3,
		intensity: 0.67,
		echoSize: 1.04,
		echoOpacity: 0.43,
		echoX: 0,
		echoY: 0.16,
		layers: [
			{ offset: -1, color: '#78ffd9' },
			{ offset: 1, color: '#5ba5ff' }
		]
	},
	// Heartbeat
	{
		loop: 12,
		intensity: 1.6,
		echoSize: 1.12,
		echoOpacity: 0.41,
		echoX: 0,
		echoY: 0,
		layers: [{ offset: 1, color: '#ff77a5' }]
	},
	// Ink tide
	{
		loop: 15,
		intensity: 2.3,
		echoSize: 1.14,
		echoOpacity: 0.28,
		echoX: 0,
		echoY: 0.33,
		layers: [
			{ offset: 1, color: '#6bb6ff' },
			{ offset: -1, color: '#76e3f5' }
		]
	},
	// Pendulum
	{
		loop: 11,
		intensity: 0.85,
		echoSize: 1.32,
		echoOpacity: 0.22,
		echoX: 0,
		echoY: -0.72,
		layers: [{ offset: 1, color: '#ffe8ab' }]
	},
	// Prism fan
	{
		loop: 5,
		intensity: 1.65,
		echoSize: 1.08,
		echoOpacity: 0.35,
		echoX: 0,
		echoY: 0.26,
		layers: [
			{ offset: -1, color: '#c58bff' },
			{ offset: 1, color: '#f48cc9' }
		]
	}
];

export const animationVariantCounts = [
	32,
	32,
	16,
	8,
	8,
	8,
	8,
	8,
	8,
	8,
	8,
	14,
	subtitleEchoes.length
] as const;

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
	echoColors?: string[];
	echoSize?: number;
	echoOpacity?: number;
	echoX?: number;
	echoY?: number;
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
			(a.echoColors === undefined ||
				(family === 12 &&
					Array.isArray(a.echoColors) &&
					a.echoColors.length === subtitleEchoes[a.variant].layers.length &&
					a.echoColors.every(
						(color) => typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color)
					))) &&
			(a.echoSize === undefined ||
				(a.echoSize >= 0.25 && a.echoSize <= 4 && Number.isFinite(a.echoSize))) &&
			(a.echoOpacity === undefined ||
				(a.echoOpacity >= 0 && a.echoOpacity <= 1 && Number.isFinite(a.echoOpacity))) &&
			[a.echoX, a.echoY].every(
				(value) => value === undefined || (Number.isFinite(value) && Math.abs(value) <= 4)
			) &&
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
