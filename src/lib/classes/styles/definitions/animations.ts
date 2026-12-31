import { validParameters, type EffectTracks } from '$lib/core/keyframes';
import designs from './animationDesigns.json';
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
	'animation-12',
	'animation-13'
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

/** Layout controls in native variant order. Common values use logical frame percentages. */
export const cameraLayouts = [
	['radius', 'positions', 'angle', 'rise'],
	['depth', 'vanish', 'offset', 'rise'],
	['radius', 'angle', 'rise', 'axis'],
	['gap', 'spread', 'rise', 'depth', 'float', 'seed'],
	['columns', 'gap', 'rise', 'bend'],
	['rise', 'depth', 'gap', 'angle'],
	['gap', 'spread', 'depth', 'limit', 'seed'],
	['points', 'bend', 'gap', 'rise'],
	['gap', 'depth', 'angle'],
	['gap', 'angle'],
	['radius', 'angle'],
	['gap', 'rise', 'depth', 'bend'],
	['gap', 'rise', 'depth'],
	['radius', 'angle', 'rise', 'bend'],
	['gap', 'depth'],
	['rise'],
	['angle'],
	['gap'],
	['rise'],
	['gap', 'angle'],
	['radius', 'angle'],
	['rise', 'bend'],
	['spread', 'seed'],
	['spread', 'seed'],
	['angle', 'gap'],
	['rise', 'gap'],
	['float']
] as const;

/** Default, minimum, maximum and optional step for each camera setting. */
export const cameraControls = {
	rhythm: [0, 0, 3],
	count: [2, 2, 12],
	strength: [80, 0, 150],
	size: [100, 30, 240],
	fov: [64, 35, 105],
	distance: [0, -30, 180],
	zTravel: [0, 0, 200],
	entryDepth: [100, 0, 250],
	exitDepth: [100, 0, 250],
	spacingZ: [100, 0, 250],
	crossing: [1, 0, 1],
	depthFade: [65, 0, 100],
	focusBlur: [1.5, 0, 6, 0.1],
	backwards: [0, 0, 1],
	cameraX: [0, -50, 50],
	cameraY: [0, -40, 40],
	yaw: [0, -50, 50],
	tilt: [0, -45, 45],
	roll: [0, -45, 45],
	reverse: [0, 0, 1],
	travel: [640, 0, 3000],
	relative: [0, 0, 1],
	ratio: [25, 1, 50],
	transition: [0, 0, 2],
	anticipate: [50, 0, 100],
	persist: [50, 0, 100],
	fadeDuration: [100, 10, 100],
	fadeIntensity: [100, 25, 200],
	groupHighlight: [0, 0, 1],
	previous: [2, 0, 4],
	following: [2, 0, 4],
	ease: [90, 0, 100],
	hold: [10, 0, 95],
	drift: [3, 0, 20],
	radius: [100, 70, 200],
	positions: [14, 4, 30],
	angle: [26, 15, 65],
	rise: [8, -35, 35],
	depth: [38, 5, 85],
	gap: [42, 15, 100],
	spread: [25, 0, 70],
	offset: [24, -55, 55],
	vanish: [12, -50, 50],
	bend: [35, -50, 85],
	columns: [3, 2, 10],
	seed: [17, 0, 9999],
	points: [6, 3, 14],
	axis: [0, 0, 1],
	limit: [60, 10, 120],
	float: [4, 0, 20],
	neighbors: [2, 0, 4],
	past: [1, 0, 1],
	future: [1, 0, 1],
	margin: [7, 0, 30],
	fit: [1, 0, 1],
	x: [0, -50, 50],
	y: [0, -50, 50],
	opacity: [35, 0, 100],
	small: [65, 15, 110],
	blur: [1.3, 0, 6, 0.1],
	light: [100, 40, 180],
	warmth: [0, -50, 50],
	falloff: [100, 0, 200]
} as const;
export type CameraKey = keyof typeof cameraControls;
export type CameraSettings = Partial<Record<CameraKey, number>>;

/** @param {CameraSettings} settings Serialized scene parameters. @returns {boolean} Reject unsafe projection ranges. */
function validCamera(settings: CameraSettings): boolean {
	return (
		!!settings &&
		typeof settings === 'object' &&
		!Array.isArray(settings) &&
		Object.entries(settings).every(([key, v]) => {
			if (!Object.hasOwn(cameraControls, key)) return false;
			const [, min, max, step] = cameraControls[key as CameraKey];
			return (
				Number.isFinite(v) && v >= min && v <= max && (step !== undefined || Number.isInteger(v))
			);
		})
	);
}

export const maddStretch = {
	family: 11,
	variant: 20,
	layer: 'arabic',
	kind: 'recitation'
} as const;

/** @param {number} family Native slot. @param {number} variant Card index.
 * @returns {boolean} Whether the variant uses the phonetic timing track. */
export function isMadd(family: number, variant: number): boolean {
	return family === maddStretch.family && variant === maddStretch.variant;
}

/** @param {unknown} value Serialized word effects. @returns {Animation | undefined} Active stretch shared by the timeline and renderer. */
export function activeMadd(value: unknown): Animation | undefined {
	return animationList(parseAnimation(value)).find(
		(a) => a.variant === maddStretch.variant && a.enabled !== false
	);
}

export const progressiveReading = { variant: 21, unreadColor: '#808080', color: '#ffffff' };

/** @param {Animation} effect Word effect. @returns {boolean} Whether it overrides the text color. */
export function activeReading(effect: Animation): boolean {
	return effect.variant === progressiveReading.variant && effect.enabled !== false;
}

/** @param {unknown} value Serialized word effects. @returns {object | undefined} Temporary native colors for the caption or its thumbnail. */
export function readingStyles(value: unknown) {
	const items = animationList(parseAnimation(value));
	const reading = items.find(activeReading);
	if (!reading) return;
	const {
		unreadColor = progressiveReading.unreadColor,
		color = progressiveReading.color,
		...appearance
	} = reading.appearance ?? {};
	// Reuse the cumulative pass without overwriting the project's base color.
	reading.variant = 1;
	reading.appearance = { ...appearance, color };
	return { 'text-color': unreadColor, 'animation-11': JSON.stringify(animationStack(items)) };
}

export const animationVariantCounts = [
	32,
	32,
	16,
	14,
	14,
	14,
	14,
	14,
	14,
	14,
	14,
	22,
	subtitleEchoes.length,
	cameraLayouts.length
] as const;

export const animationProperties = animationKeys.map((id) => ({
	id,
	valueType: 'animation' as const,
	value: '',
	name: 'Animation',
	description: 'Text animation settings',
	icon: 'animation'
}));

// Distances are percentages of the effective font size. Durations use milliseconds.
export const designBounds = {
	weight: [0, 100],
	offset: [-200, 200],
	reach: [0, 150],
	radius: [0, 160],
	count: [1, 20],
	softness: [0, 80],
	travel: [0, 3000],
	padX: [0, 100],
	padY: [0, 100],
	stretch: [0, 100],
	opacity: [0, 100],
	borderWidth: [0, 30],
	borderOpacity: [0, 100]
} as const;
export type AnimationDesign = Partial<
	{ borderEnabled: boolean } & Record<keyof typeof designBounds, number> &
		Record<'color' | 'accent' | 'secondary' | 'borderColor', string>
>;

/** @param {number} family Native slot. @param {number} variant Stable variant index.
 * @returns {AnimationDesign|undefined} Editable fields shared with the native renderer. */
export function animationDesign(family: number, variant: number): AnimationDesign | undefined {
	return (designs as Record<string, AnimationDesign>)[family + '-' + variant];
}

/** @param {AnimationDesign} value Stored controls. @param {AnimationDesign|undefined} defaults Allowed fields.
 * @returns {boolean} Reject unknown fields and out-of-range values before rendering. */
function validDesign(value: AnimationDesign, defaults?: AnimationDesign): boolean {
	return (
		!!defaults &&
		!!value &&
		typeof value === 'object' &&
		!Array.isArray(value) &&
		Object.keys(value).length === Object.keys(defaults).length &&
		Object.entries(value).every(([key, v]) => {
			if (!Object.hasOwn(defaults, key)) return false;
			if (key === 'borderEnabled') return typeof v === 'boolean';
			if (typeof defaults[key as keyof AnimationDesign] === 'string')
				return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
			const [lo, hi] = designBounds[key as keyof typeof designBounds];
			return (
				typeof v === 'number' &&
				Number.isFinite(v) &&
				v >= lo &&
				v <= hi &&
				(key !== 'count' || Number.isInteger(v))
			);
		})
	);
}

export type Animation = {
	parameters?: EffectTracks['parameters'];
	maddMin?: number;
	maddMax?: number;
	maddReveal?: number;
	maddFixed?: boolean;
	maddVisible?: boolean;
	maddEnd?: 'keep' | 'shrink' | 'next';
	maddReturn?: number;
	design?: AnimationDesign;
	variant: number;
	camera?: CameraSettings;
	views?: Record<number, CameraSettings>;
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
		if (!a || !validParameters(a.parameters) || !(a.variant < animationVariantCounts[family]))
			return false;
		if (a.design !== undefined && !validDesign(a.design, animationDesign(family, a.variant)))
			return false;
		if (family === 13)
			return (
				a.additional === undefined &&
				(a.enabled === undefined || typeof a.enabled === 'boolean') &&
				(a.camera === undefined || validCamera(a.camera)) &&
				(a.views === undefined ||
					(!!a.views &&
						typeof a.views === 'object' &&
						!Array.isArray(a.views) &&
						Object.entries(a.views).every(
							([key, v]) => Object.hasOwn(cameraLayouts, key) && validCamera(v)
						)))
			);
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
			[a.maddMin, a.maddMax, a.maddReveal].every(
				(n) => n === undefined || (Number.isFinite(n) && n >= 0 && n <= 10000)
			) &&
			(a.maddEnd === undefined || ['keep', 'shrink', 'next'].includes(a.maddEnd)) &&
			(a.maddReturn === undefined ||
				(Number.isFinite(a.maddReturn) && a.maddReturn >= 20 && a.maddReturn <= 3000)) &&
			(a.maddFixed === undefined || typeof a.maddFixed === 'boolean') &&
			(a.maddVisible === undefined || typeof a.maddVisible === 'boolean') &&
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
