import type { ScreenEffect } from './screenEffects';
import { keyframeModes } from './keyframes';

export const movements = [
	'handheld',
	'shake',
	'earthquake',
	'impact',
	'breathing',
	'zoomIn',
	'zoomOut',
	'punch',
	'drift',
	'pan',
	'swing',
	'pendulum',
	'whipPan',
	'bounce',
	'roll',
	'wobble',
	'spin'
] as const;
export type CameraKind = (typeof movements)[number];
export type CameraMotion = Pick<
	ScreenEffect,
	| 'start'
	| 'end'
	| 'additionalRanges'
	| 'fadeIn'
	| 'fadeOut'
	| 'keys'
	| 'intensity'
	| 'speed'
	| 'seed'
> & {
	kind: CameraKind;
	target: 'background' | 'text' | 'composition';
	layer: string;
	enabled: boolean;
	locked: boolean;
	edge: number;
	edgeBlur: number;
	pivotX: number;
	pivotY: number;
	damping: number;
	direction: number;
	hold: number;
	x: number;
	y: number;
	rotation: number;
};

/** @param {CameraKind} kind Mouvement. @param {number} [time] Curseur en ms.
 * @returns {CameraMotion} Une instance indépendante par ajout. */
export function cameraDefaults(kind: CameraKind, time = 0): CameraMotion {
	const burst = ['impact', 'punch', 'whipPan', 'bounce'].includes(kind);
	return {
		kind,
		target: 'background',
		layer: 'arabic',
		enabled: true,
		locked: false,
		edge: 0,
		edgeBlur: 60,
		pivotX: 50,
		pivotY: kind === 'pendulum' ? 0 : 50,
		damping: 55,
		direction: kind === 'bounce' ? 25 : 0,
		hold: 30,
		start: burst ? time : 0,
		end: burst ? time + (kind === 'impact' ? 740 : 1200) : null,
		fadeIn: kind === 'impact' ? 12 : burst ? 60 : 500,
		fadeOut: burst ? 240 : 500,
		keys: [],
		intensity: kind === 'spin' ? 100 : kind === 'handheld' ? 45 : 70,
		speed: 100,
		seed: 123,
		x: 50,
		y: 50,
		rotation: kind === 'spin' ? 20 : 30
	};
}

/** @param {unknown} data Liste du projet ou du preset.
 * @returns {CameraMotion[]} Ignore les variantes inconnues et isole les valeurs corrompues. */
export function readCamera(data: unknown): CameraMotion[] {
	if (!Array.isArray(data)) return [];
	return data.flatMap((fx) => {
		if (!fx || !movements.includes(fx.kind)) return [];
		const motion = cameraDefaults(fx.kind);
		for (const [k, v] of Object.entries(motion)) {
			const n = fx[k];
			if (typeof v === 'number' && Number.isFinite(n))
				Object.assign(motion, {
					[k]: Math.min(
						k === 'seed'
							? 9999
							: k === 'speed'
								? 300
								: ['start', 'fadeIn', 'fadeOut'].includes(k)
									? 2147483647
									: 100,
						Math.max(0, n)
					)
				});
			if (typeof v === 'boolean' && typeof n === 'boolean') Object.assign(motion, { [k]: n });
		}
		motion.edge = Math.min(5, Math.round(motion.edge));
		if (['background', 'text', 'composition'].includes(fx.target)) motion.target = fx.target;
		if (typeof fx.layer === 'string' && !/[\\/]/.test(fx.layer)) motion.layer = fx.layer;
		else if (motion.target === 'text') motion.layer = '';
		if (fx.end === null) motion.end = null;
		else if (Number.isFinite(fx.end) && fx.end > motion.start) motion.end = fx.end;
		else if (motion.end !== null) motion.end += motion.start;
		if (Array.isArray(fx.additionalRanges))
			motion.additionalRanges = fx.additionalRanges.flatMap((r: Record<string, number>) =>
				r &&
				Number.isFinite(r.startTime) &&
				r.startTime >= 0 &&
				Number.isFinite(r.endTime) &&
				r.endTime > r.startTime
					? [{ startTime: r.startTime, endTime: r.endTime }]
					: []
			);
		if (Array.isArray(fx.keys))
			for (const key of fx.keys) {
				if (
					key &&
					Number.isFinite(key.time) &&
					key.time >= 0 &&
					key.time > (motion.keys.at(-1)?.time ?? -1) &&
					Number.isFinite(key.value)
				)
					motion.keys.push({
						time: key.time,
						value: Math.max(0, Math.min(100, key.value)),
						...(keyframeModes.includes(key.easing) ? { easing: key.easing } : {})
					});
			}
		return [motion];
	});
}

export const environments = [
	'staticScene',
	'goldenHall',
	'darkness',
	'spaceScene',
	'cloudScene',
	'crystalRoom',
	'underwater',
	'libraryScene',
	'desertNight',
	'courtyard',
	'studioScene'
] as const;
export type EnvironmentKind = (typeof environments)[number];

/** @param {EnvironmentKind} kind Mode de fond. @returns {Environment} Réglages en pourcentages. */
export function environmentDefaults(kind: EnvironmentKind) {
	return {
		kind,
		mode: 0,
		blend: 0,
		opacity: 85,
		parallax: 60,
		panX: 50,
		panY: 50,
		zoom: 100,
		brightness: kind === 'staticScene' ? 100 : 70,
		blur: 0,
		edge: 0,
		edgeBlur: 60,
		pilot: 'arabic',
		tint: [
			'#bce0ff',
			'#ffa342',
			'#9ed0ff',
			'#85baff',
			'#ffdbab',
			'#7cdfec',
			'#53ddee',
			'#ffc076',
			'#f2aa6d',
			'#57cfc1',
			'#abb9cf'
		][environments.indexOf(kind)],
		ambient: 1,
		ambientStrength: 35,
		ambientSpeed: 35,
		follow: 100,
		depth: 100,
		light: 100,
		floor: 50,
		fog: 44,
		dust:
			kind === 'studioScene'
				? 0
				: ['darkness', 'spaceScene', 'underwater'].includes(kind)
					? 32
					: 12,
		reflection: 54,
		seed: 123,
		start: 0,
		end: null as number | null
	};
}
export type Environment = ReturnType<typeof environmentDefaults>;

/** @param {unknown} value Décor importé. @returns {Environment} Les options inconnues restent locales au fichier. */
export function readEnvironment(value: unknown): Environment {
	const input = value as Environment;
	const e = environmentDefaults(environments.includes(input?.kind) ? input.kind : 'staticScene');
	if (!input) return e;
	for (const k of [
		'mode',
		'blend',
		'opacity',
		'parallax',
		'panX',
		'panY',
		'zoom',
		'brightness',
		'blur',
		'edge',
		'edgeBlur',
		'ambient',
		'ambientStrength',
		'ambientSpeed',
		'follow',
		'depth',
		'light',
		'floor',
		'fog',
		'dust',
		'reflection',
		'seed',
		'start'
	] as const)
		if (Number.isFinite(input[k]))
			e[k] = Math.max(
				k === 'depth' ? 25 : 0,
				Math.min(
					input[k],
					k === 'seed'
						? 9999
						: k === 'start'
							? 2147483647
							: ['follow', 'depth', 'light', 'brightness', 'zoom'].includes(k)
								? 200
								: 100
				)
			);
	e.ambient = Math.min(2, Math.round(e.ambient));
	e.mode = Math.min(2, Math.round(e.mode));
	e.blend = Math.min(1, Math.round(e.blend));
	e.edge = Math.min(5, Math.round(e.edge));
	e.zoom = Math.max(100, e.zoom);
	if (e.kind === 'staticScene' && e.mode === 1) e.mode = 0;
	if (typeof input.pilot === 'string' && !/[\\/]/.test(input.pilot)) e.pilot = input.pilot;
	if (typeof input.tint === 'string' && /^#[0-9a-f]{6}$/i.test(input.tint)) e.tint = input.tint;
	if (input.end !== null && Number.isFinite(input.end) && input.end > e.start) e.end = input.end;
	return e;
}

/** @param {Environment} e Décor validé. @returns {object} Uniformes et plage du moteur natif. */
export function nativeEnvironment(e: Environment) {
	return {
		...e,
		kind: e.kind === 'staticScene' ? 0 : environments.indexOf(e.kind) + 1,
		opacity: e.opacity / 100,
		parallax: e.parallax / 100,
		pan_x: (e.panX - 50) / 100,
		pan_y: (e.panY - 50) / 100,
		zoom: e.zoom / 100,
		brightness: e.brightness / 100,
		blur: e.blur / 100,
		edge_blur: e.edgeBlur / 100,
		end: e.end ?? 2147483647,
		tint: [1, 3, 5].map((i) => parseInt(e.tint.slice(i, i + 2), 16) / 255),
		ambient_strength: e.ambientStrength / 100,
		ambient_speed: e.ambientSpeed / 100,
		follow: e.follow / 100,
		depth: e.depth / 100,
		light: e.light / 100,
		floor: (e.floor - 50) / 70,
		fog: e.fog / 100,
		dust: e.dust / 100,
		reflection: e.reflection / 100
	};
}

export type CameraPreset = {
	cameraMotion?: CameraMotion[];
	environment?: Environment;
	append?: boolean;
};

/** @param {CameraPreset} value Données portables. @returns {CameraPreset} Copie sans références de médias ni réglages non reconnus. */
export function cameraPreset(value: CameraPreset): CameraPreset {
	const result: CameraPreset = {};
	if (value.cameraMotion?.length) {
		result.append = value.append === true;
		result.cameraMotion = readCamera(value.cameraMotion).map((m) => ({
			...m,
			locked: false
		}));
	}
	if (
		value.environment &&
		(value.environment.kind !== 'staticScene' || value.environment.mode === 2)
	)
		result.environment = readEnvironment(value.environment);
	return result;
}
