import type { EffectTracks } from '$lib/core/keyframes';
import type { ScreenEffect } from './screenEffects';
import { keyframeModes, writeKey, type Keyframe } from './keyframes';
import { clipParameters } from './clipParameters';

export const freeCameraFields = {
	x: clipParameters.x,
	y: clipParameters.y,
	z: [0, -1600, 320],
	zoom: clipParameters.zoomX,
	pitch: [0, -60, 60],
	yaw: [0, -60, 60],
	rotation: clipParameters.rotation,
	fov: [64, 20, 120],
	pivotX: clipParameters.anchorX,
	pivotY: clipParameters.anchorY
};
export type FreeField = keyof typeof freeCameraFields;
export const freeFields = Object.keys(freeCameraFields) as FreeField[];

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
// L'API ne propose que les mouvements prédéfinis, l'éditeur ajoute le cadrage manuel.
export const cameraKinds = ['freeCamera', ...movements] as const;
export type CameraKind = (typeof cameraKinds)[number];
export type CameraMotion = Pick<
	ScreenEffect,
	| 'start'
	| 'end'
	| 'additionalRanges'
	| 'fadeIn'
	| 'fadeOut'
	| 'keys'
	| 'parameters'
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
	keepZoom: boolean;
	x: number;
	y: number;
	z: number;
	pitch: number;
	yaw: number;
	fov: number;
	rotation: number;
	zoom: number;
	curves?: Partial<Record<FreeField, Keyframe<number>[]>>;
};

/** @param {CameraKind} kind Mouvement. @param {number} [time] Curseur en ms.
 * @returns {CameraMotion} Une instance indépendante par ajout. */
export function cameraDefaults(kind: CameraKind, time = 0): CameraMotion {
	const free = kind === 'freeCamera';
	const burst = ['impact', 'punch', 'whipPan', 'bounce'].includes(kind);
	return {
		kind,
		target: 'composition',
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
		keepZoom: kind === 'zoomIn' || kind === 'zoomOut',
		start: burst ? time : 0,
		end: burst ? time + (kind === 'impact' ? 740 : 1200) : null,
		fadeIn: free ? 0 : kind === 'impact' ? 12 : burst ? 60 : 500,
		fadeOut: free ? 0 : burst ? 240 : 500,
		keys: [],
		parameters: {},
		intensity: free || kind === 'spin' ? 100 : kind === 'handheld' ? 45 : 70,
		speed: 100,
		seed: 123,
		x: free ? 0 : 50,
		y: free ? 0 : 50,
		z: 0,
		pitch: 0,
		yaw: 0,
		fov: freeCameraFields.fov[0],
		zoom: 100,
		...(free ? { curves: {} } : {}),
		rotation: free ? 0 : kind === 'spin' ? 20 : 30
	};
}

/** @param {unknown} data Courbe enregistrée. @param {number} min Minimum. @param {number} max Maximum.
 * @returns {Keyframe<number>[]} Copie bornée en ordre strict. */
function readKeys(data: unknown, min: number, max: number): Keyframe<number>[] {
	const keys: Keyframe<number>[] = [];
	if (Array.isArray(data))
		for (const key of data) {
			if (
				key &&
				Number.isFinite(key.time) &&
				key.time >= 0 &&
				key.time > (keys.at(-1)?.time ?? -1) &&
				Number.isFinite(key.value)
			)
				keys.push({
					time: key.time,
					value: Math.max(min, Math.min(max, key.value)),
					...(keyframeModes.includes(key.easing) ? { easing: key.easing } : {})
				});
		}
	return keys;
}

/** @param {CameraMotion} motion Caméra libre. @param {FreeField} field Axe indépendant.
 * @param {number} time Temps local en ms. @param {number} [value] Valeur ou suppression.
 * @param {boolean} [insert] Activer la première clé. @returns {void} */
export function editFreeCamera(
	motion: CameraMotion,
	field: FreeField,
	time: number,
	value?: number,
	insert = false
): void {
	if (!motion.curves || motion.locked || (value !== undefined && !Number.isFinite(value))) return;
	const [, min, max] = freeCameraFields[field];
	const keys = motion.curves[field] ?? [];
	if (value !== undefined) value = Math.max(min, Math.min(max, value));
	if (!keys.length && !insert) {
		if (value !== undefined) motion[field] = value;
		return;
	}
	if (keys.length === 1 && keys[0].time === time && value === undefined)
		motion[field] = keys[0].value;
	writeKey(keys, time, value);
	if (keys.length) motion.curves[field] = keys;
	else delete motion.curves[field];
}

/** @param {unknown} data Liste du projet ou du preset.
 * @returns {CameraMotion[]} Ignore les variantes inconnues et isole les valeurs corrompues. */
export function readCamera(data: unknown): CameraMotion[] {
	if (!Array.isArray(data)) return [];
	return data.flatMap((fx) => {
		if (!fx || !cameraKinds.includes(fx.kind)) return [];
		const motion = cameraDefaults(fx.kind);
		for (const [k, v] of Object.entries(motion)) {
			const n = fx[k];
			if (motion.curves && Object.hasOwn(freeCameraFields, k)) continue;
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
		motion.keys = readKeys(fx.keys, 0, 100);
		if (fx.parameters) {
			for (const field of [
				'speed',
				'direction',
				'damping',
				'hold',
				'edgeBlur',
				'x',
				'y',
				'rotation',
				'pivotX',
				'pivotY'
			]) {
				const keys = readKeys(fx.parameters[field], 0, field === 'speed' ? 300 : 100);
				if (keys.length) (motion.parameters ??= {})[field] = keys;
			}
		}
		if (motion.curves) {
			for (const field of freeFields) {
				const [initial, min, max] = freeCameraFields[field];
				motion[field] = Number.isFinite(fx[field])
					? Math.min(max, Math.max(min, fx[field]))
					: initial;
				const keys = readKeys(fx.curves?.[field], min, max);
				if (keys.length) motion.curves[field] = keys;
			}
		}
		return [motion];
	});
}

const reflectiveFloor = { floor: true, reflection: true };

// Les identifiants du shader restent indépendants de l'ordre des cartes.
export const sceneCatalog = {
	staticScene: {
		id: 0,
		category: 'allScenes',
		tint: '#bce0ff',
		depth: false,
		seed: false,
		fog: 'off'
	},
	goldenHall: { id: 2, category: 'architectureScenes', tint: '#ffa342', ...reflectiveFloor },
	darkness: { id: 3, category: 'skyScenes', tint: '#9ed0ff' },
	spaceScene: { id: 4, category: 'skyScenes', tint: '#85baff' },
	cloudScene: { id: 5, category: 'skyScenes', tint: '#ffdbab', floor: true, fog: 'video' },
	crystalRoom: {
		id: 6,
		category: 'abstractScenes',
		tint: '#7cdfec',
		...reflectiveFloor,
		fog: 'video'
	},
	underwater: { id: 7, category: 'waterScenes', tint: '#53ddee', fog: 'video' },
	libraryScene: { id: 8, category: 'booksScenes', tint: '#ffc076', floor: true },
	desertNight: { id: 9, category: 'natureScenes', tint: '#f2aa6d', floor: true, fog: 'video' },
	courtyard: { id: 10, category: 'architectureScenes', tint: '#57cfc1', ...reflectiveFloor },
	studioScene: {
		id: 11,
		category: 'abstractScenes',
		tint: '#abb9cf',
		floor: true,
		seed: false,
		fog: 'off'
	},
	whiteMosque: { id: 12, category: 'architectureScenes', tint: '#ffe6b6', ...reflectiveFloor },
	andalusianPalace: { id: 13, category: 'architectureScenes', tint: '#e29858', ...reflectiveFloor },
	ottomanMosque: { id: 14, category: 'architectureScenes', tint: '#61b8f3', ...reflectiveFloor },
	lanternAlley: { id: 15, category: 'architectureScenes', tint: '#ffa348', ...reflectiveFloor },
	royalCourtyard: { id: 16, category: 'architectureScenes', tint: '#f8c98c', ...reflectiveFloor },
	emeraldPalace: { id: 17, category: 'architectureScenes', tint: '#33e5aa', ...reflectiveFloor },
	ancientMedina: {
		id: 18,
		category: 'architectureScenes',
		tint: '#d78952',
		...reflectiveFloor,
		fog: 'video'
	},
	moonlightMosque: { id: 19, category: 'architectureScenes', tint: '#89b7ff', ...reflectiveFloor },
	chandeliers: { id: 20, category: 'architectureScenes', tint: '#ffce77', ...reflectiveFloor },
	mashrabiya: { id: 21, category: 'architectureScenes', tint: '#ffa863', ...reflectiveFloor },
	enchantedForest: { id: 22, category: 'natureScenes', tint: '#55d996', floor: true },
	cherryBlossom: { id: 23, category: 'natureScenes', tint: '#ff9dbb', floor: true },
	bambooForest: { id: 24, category: 'natureScenes', tint: '#9ccc53', floor: true },
	mountainValley: { id: 25, category: 'natureScenes', tint: '#97bedb', floor: true },
	goldenWheat: { id: 26, category: 'natureScenes', tint: '#ffb841', floor: true },
	autumnWoods: { id: 27, category: 'natureScenes', tint: '#ff7221', floor: true },
	snowForest: { id: 28, category: 'natureScenes', tint: '#c9e8ff', floor: true },
	palmOasis: { id: 29, category: 'natureScenes', tint: '#61d3b1', ...reflectiveFloor },
	waterfall: { id: 30, category: 'natureScenes', tint: '#92eafa', floor: true },
	fireflyGarden: { id: 31, category: 'natureScenes', tint: '#ccff71', floor: true },
	aurora: { id: 32, category: 'skyScenes', tint: '#49ffb4' },
	nebula: { id: 33, category: 'skyScenes', tint: '#d180ff' },
	solarEclipse: { id: 34, category: 'skyScenes', tint: '#ffab59' },
	milkyWay: { id: 35, category: 'skyScenes', tint: '#bfd4ff' },
	meteorShower: { id: 36, category: 'skyScenes', tint: '#7acbff' },
	planetaryOrbit: { id: 37, category: 'skyScenes', tint: '#f7ad79' },
	sunsetClouds: { id: 38, category: 'skyScenes', tint: '#ff854d', fog: 'video' },
	stormClouds: { id: 39, category: 'skyScenes', tint: '#9cafff', fog: 'video' },
	celestialOcean: { id: 40, category: 'skyScenes', tint: '#79c6ff', ...reflectiveFloor },
	goldenDust: { id: 41, category: 'abstractScenes', tint: '#ffc25a' },
	lightTunnel: { id: 42, category: 'abstractScenes', tint: '#70dbff' },
	floatingGlass: { id: 43, category: 'abstractScenes', tint: '#99e9ff' },
	silkWaves: { id: 44, category: 'abstractScenes', tint: '#ef96bb' },
	liquidGold: { id: 45, category: 'abstractScenes', tint: '#ffc050' },
	whiteInfinity: { id: 46, category: 'abstractScenes', tint: '#eaf5ff' },
	blackMarble: { id: 47, category: 'abstractScenes', tint: '#d4b891' },
	geometricUniverse: { id: 48, category: 'abstractScenes', tint: '#71d3ca' },
	lightCurtains: { id: 49, category: 'abstractScenes', tint: '#ff9971' },
	floatingRings: { id: 50, category: 'abstractScenes', tint: '#e6abff' },
	inkInWater: { id: 51, category: 'abstractScenes', tint: '#607eff' },
	dreamscape: { id: 52, category: 'abstractScenes', tint: '#f4b3e4' },
	rainyWindow: { id: 53, category: 'waterScenes', tint: '#71a9e8', fog: 'video' },
	mirrorLake: {
		id: 54,
		category: 'waterScenes',
		tint: '#8dd6ef',
		...reflectiveFloor,
		fog: 'video'
	},
	oceanSunset: {
		id: 55,
		category: 'waterScenes',
		tint: '#ff7e43',
		...reflectiveFloor,
		fog: 'video'
	},
	frozenWorld: { id: 56, category: 'waterScenes', tint: '#81ddff', floor: true, fog: 'video' },
	mistyVoid: { id: 57, category: 'waterScenes', tint: '#bcb4dc' },
	deepCave: { id: 58, category: 'waterScenes', tint: '#68dcc6', floor: true },
	floatingIslands: { id: 59, category: 'waterScenes', tint: '#a1dc95', floor: true },
	floatingPages: { id: 60, category: 'booksScenes', tint: '#ffd9a4' },
	ancientManuscript: { id: 61, category: 'booksScenes', tint: '#c9a171', fog: 'video' },
	bookTunnel: { id: 62, category: 'booksScenes', tint: '#d88743' },
	goldenManuscript: { id: 63, category: 'booksScenes', tint: '#fabe56', fog: 'video' },
	paperWorld: { id: 64, category: 'booksScenes', tint: '#e1c596', floor: true }
} as const;
export type EnvironmentKind = keyof typeof sceneCatalog;
export const environments = Object.keys(sceneCatalog) as EnvironmentKind[];

/** @param {EnvironmentKind} kind Décor choisi.
 * @returns {object} Capacités du matériau, hors parallaxe vidéo et particules de premier plan. */
export function sceneCapabilities(kind: EnvironmentKind) {
	return {
		floor: false,
		reflection: false,
		fog: 'always',
		depth: true,
		seed: true,
		...sceneCatalog[kind]
	};
}

/** @param {EnvironmentKind} kind Mode de fond. @returns {Environment} Réglages en pourcentages. */
export function environmentDefaults(kind: EnvironmentKind) {
	return {
		kind,
		parameters: undefined as EffectTracks['parameters'],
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
		tint: sceneCatalog[kind].tint as string,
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
	] as const) {
		const min = k === 'depth' ? 25 : k === 'zoom' ? 100 : 0;
		const max =
			k === 'seed'
				? 9999
				: k === 'start'
					? 2147483647
					: ['follow', 'depth', 'light', 'brightness', 'zoom'].includes(k)
						? 200
						: 100;
		if (Number.isFinite(input[k])) e[k] = Math.max(min, Math.min(input[k], max));
		if (
			input.parameters?.[k] &&
			!['mode', 'blend', 'edge', 'ambient', 'seed', 'start'].includes(k)
		) {
			const keys = readKeys(input.parameters[k], min, max);
			if (keys.length) (e.parameters ??= {})[k] = keys;
		}
	}
	e.ambient = Math.min(2, Math.round(e.ambient));
	e.mode = Math.min(2, Math.round(e.mode));
	e.blend = Math.min(1, Math.round(e.blend));
	e.edge = Math.min(5, Math.round(e.edge));
	if (!environments.includes(input.kind)) e.mode = 0;
	if (typeof input.pilot === 'string' && !/[\\/]/.test(input.pilot)) e.pilot = input.pilot;
	if (typeof input.tint === 'string' && /^#[0-9a-f]{6}$/i.test(input.tint)) e.tint = input.tint;
	if (input.end !== null && Number.isFinite(input.end) && input.end > e.start) e.end = input.end;
	return e;
}

/** @param {Environment} e Décor validé. @returns {object} Uniformes et plage du moteur natif. */
export function nativeEnvironment(e: Environment) {
	return {
		...e,
		kind: sceneCatalog[e.kind].id,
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
