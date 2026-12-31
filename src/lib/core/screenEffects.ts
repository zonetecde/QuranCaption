import type { TimedOverlayRange } from './time';
import { keyframeModes, type EffectTracks, type Keyframe } from './keyframes';

// Un seul calque réservé aux compositions, sans remplacer les effets ajoutés à la main.
export const recitationScreenId = 'screen:recitation';

// Codes GPU stables. L'ordre des contrôles correspond aux vecteurs a puis b du shader.
export const screenCatalogue = {
	rain: {
		code: 0,
		category: 'weather',
		intensity: 55,
		tint: '#cee6ff',
		controls: { density: 62, size: 38, strokeLength: 54, direction: 39, depth: 65, blur: 18 }
	},
	glass: {
		code: 1,
		category: 'weather',
		intensity: 85,
		tint: '#ecf6ff',
		controls: {
			density: 55,
			size: 48,
			refraction: 55,
			trail: 65,
			blur: 22,
			distortion: 46,
			reflection: 66,
			condensation: 42
		}
	},
	snow: {
		code: 2,
		category: 'weather',
		intensity: 76,
		tint: '#f2faff',
		controls: { density: 59, size: 45, wind: 57, depth: 78, blur: 46, turbulence: 46 }
	},
	fog: {
		code: 3,
		category: 'air',
		intensity: 45,
		tint: '#c0d1db',
		controls: { density: 57, size: 58, height: 68, depth: 65, turbulence: 54, direction: 65 }
	},
	dust: {
		code: 4,
		category: 'air',
		intensity: 67,
		tint: '#ffdb96',
		controls: {
			density: 56,
			minSize: 20,
			size: 36,
			glow: 64,
			turbulence: 55,
			direction: 48,
			depth: 74,
			wind: 37
		}
	},
	stars: {
		code: 5,
		category: 'air',
		intensity: 83,
		tint: '#e2edff',
		controls: { density: 55, size: 48, twinkle: 61, glow: 44, height: 65, spikes: 43 }
	},
	rays: {
		code: 6,
		category: 'optics',
		intensity: 44,
		tint: '#ffe3a3',
		controls: { x: 22, y: 0, width: 57, strokeLength: 78, density: 47, drift: 34, softness: 45 }
	},
	bokeh: {
		code: 7,
		category: 'optics',
		intensity: 50,
		tint: '#ffcd82',
		controls: { density: 47, size: 62, blur: 43, rim: 53, depth: 73, wind: 63 }
	},
	grain: {
		code: 8,
		category: 'optics',
		intensity: 36,
		tint: '',
		controls: { size: 34, contrast: 48, specks: 26, scratches: 15 }
	},
	staticTv: {
		code: 9,
		category: 'analog',
		intensity: 38,
		tint: '',
		controls: { size: 42, contrast: 66, scan: 38, interference: 44 }
	},
	vhs: {
		code: 10,
		category: 'analog',
		intensity: 83,
		tint: '',
		controls: { scan: 36, distortion: 42, rgb: 47, noise: 48, tracking: 46, wear: 52 }
	},
	glitch: {
		code: 11,
		category: 'analog',
		intensity: 81,
		tint: '',
		controls: {
			frequency: 38,
			duration: 31,
			rgb: 48,
			shift: 48,
			block: 42,
			noise: 41,
			distortion: 38,
			randomness: 62
		}
	},
	fireflies: {
		code: 12,
		category: 'nature',
		intensity: 74,
		tint: '#fff27c',
		controls: { density: 38, size: 53, glow: 62, turbulence: 74, twinkle: 76, height: 54 }
	},
	meteors: {
		code: 13,
		category: 'sky',
		intensity: 78,
		tint: '#d8eaff',
		controls: { frequency: 36, strokeLength: 52, direction: 31, size: 53, glow: 52, height: 51 }
	},
	leaves: {
		code: 14,
		category: 'nature',
		intensity: 77,
		tint: '#e59847',
		controls: { density: 36, size: 55, wind: 64, spin: 55, depth: 58, turbulence: 55 }
	},
	leak: {
		code: 15,
		category: 'optics',
		intensity: 47,
		tint: '#ff924f',
		controls: { x: 9, y: 45, width: 49, drift: 53, softness: 58 }
	},
	aurora: {
		code: 16,
		category: 'sky',
		intensity: 49,
		tint: '#63f9bf',
		controls: { height: 42, width: 55, turbulence: 53, density: 42, drift: 57 }
	},
	embers: {
		code: 17,
		category: 'nature',
		intensity: 78,
		tint: '#ff9033',
		controls: { density: 40, size: 41, wind: 59, glow: 57, turbulence: 55, strokeLength: 44 }
	},
	heat: {
		code: 18,
		category: 'air',
		intensity: 80,
		tint: '',
		controls: { height: 70, distortion: 54, size: 40, turbulence: 45, wind: 56 }
	},
	archive: {
		code: 19,
		category: 'analog',
		intensity: 72,
		tint: '#ffdaae',
		controls: { wear: 62, scratches: 46, specks: 45, vignette: 58, jitter: 45, flicker: 25 }
	}
} as const;
export type ScreenKind = keyof typeof screenCatalogue;
export type ScreenControl = {
	[K in ScreenKind]: keyof (typeof screenCatalogue)[K]['controls'];
}[ScreenKind];
export type ScreenEffect = EffectTracks & {
	keys: Keyframe<number>[];
	kind: ScreenKind;
	intensity: number;
	opacity: number;
	speed: number;
	seed: number;
	tint: string;
	blend: number;
	protect: boolean;
	strength: number;
	margin: number;
	start: number;
	end: number | null;
	additionalRanges?: TimedOverlayRange[];
	fadeIn: number;
	fadeOut: number;
	controls: Partial<Record<ScreenControl, number>>;
};
export const screenKinds = Object.keys(screenCatalogue) as ScreenKind[];

/** @param {ScreenKind} kind Famille. @returns {ScreenEffect} Réglages en pourcentages, bornes en ms. */
export function screenDefaults(kind: ScreenKind): ScreenEffect {
	const { intensity, controls, tint } = screenCatalogue[kind];
	return {
		kind,
		intensity,
		opacity: 100,
		speed: 100,
		seed: 123,
		tint,
		blend: 1,
		protect: false,
		strength: 100,
		margin: 55,
		start: 0,
		end: null,
		additionalRanges: [],
		fadeIn: 0,
		fadeOut: 0,
		keys: [],
		parameters: {},
		controls: { ...controls }
	};
}

/** @param {ScreenEffect} fx Calque portable. @returns {boolean} Contrôle les données communautaires avant leur insertion. */
export function validScreen(fx: ScreenEffect): boolean {
	if (!fx || !screenKinds.includes(fx.kind) || !fx.controls || !Array.isArray(fx.keys))
		return false;
	const def = screenCatalogue[fx.kind];
	/** @param {number} n Valeur. @returns {boolean} Pourcentage borné. */
	const percent = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
	/** @param {Keyframe<number>[]} keys Courbe. @param {number} max Borne supérieure.
	 * @returns {boolean} Valeurs finies et temps strictement croissants. */
	const validKeys = (keys: Keyframe<number>[], max: number) =>
		Array.isArray(keys) &&
		keys.every(
			(key, i) =>
				key &&
				Number.isFinite(key.time) &&
				key.time >= 0 &&
				(!i || key.time > keys[i - 1].time) &&
				(key.easing === undefined || keyframeModes.includes(key.easing)) &&
				Number.isFinite(key.value) &&
				key.value >= 0 &&
				key.value <= max
		);
	return (
		[
			fx.opacity,
			fx.intensity,
			fx.strength,
			fx.margin,
			...Object.keys(def.controls).map((k) => fx.controls[k as ScreenControl]!)
		].every(percent) &&
		[fx.start, fx.fadeIn, fx.fadeOut, fx.seed, fx.speed, fx.blend].every(
			(n) => Number.isFinite(n) && n >= 0
		) &&
		Number.isInteger(fx.seed) &&
		Number.isInteger(fx.blend) &&
		fx.seed <= 9999 &&
		fx.speed <= 300 &&
		fx.blend <= 3 &&
		typeof fx.protect === 'boolean' &&
		(def.tint ? /^#[0-9a-f]{6}$/i.test(fx.tint) : fx.tint === '') &&
		(fx.end === null || (Number.isFinite(fx.end) && fx.end > fx.start)) &&
		(fx.additionalRanges === undefined ||
			(Array.isArray(fx.additionalRanges) &&
				fx.additionalRanges.every(
					(r) =>
						r &&
						Number.isFinite(r.startTime) &&
						r.startTime >= 0 &&
						Number.isFinite(r.endTime) &&
						r.endTime > r.startTime
				))) &&
		validKeys(fx.keys, 100) &&
		(fx.parameters === undefined ||
			(!!fx.parameters &&
				typeof fx.parameters === 'object' &&
				!Array.isArray(fx.parameters) &&
				Object.entries(fx.parameters).every(
					([field, keys]) =>
						(Object.hasOwn(def.controls, field) ||
							['speed', 'opacity', 'strength', 'margin'].includes(field)) &&
						validKeys(keys, field === 'speed' ? 300 : 100)
				)))
	);
}
