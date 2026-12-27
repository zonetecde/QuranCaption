import { keyframeModes, sampleCurve, writeKey, type Keyframe } from './keyframes';
/** Bornes et valeurs neutres des réglages animables du clip. */
export const clipParameters = {
	x: [0, -200, 200],
	y: [0, -200, 200],
	zoomX: [100, 1, 800],
	zoomY: [100, 1, 800],
	rotation: [0, -1080, 1080],
	anchorX: [50, 0, 100],
	anchorY: [50, 0, 100],
	opacity: [100, 0, 100],
	blur: [0, 0, 30],
	exposure: [0, -3, 3],
	contrast: [0, -100, 100],
	shadows: [0, -100, 100],
	highlights: [0, -100, 100],
	saturation: [0, -100, 100],
	temperature: [0, -100, 100],
	tint: [0, -100, 100],
	hue: [0, -180, 180],
	left: [0, 0, 100],
	right: [0, 0, 100],
	top: [0, 0, 100],
	bottom: [0, 0, 100],
	tolerance: [28, 0, 100],
	softness: [12, 0, 100],
	spill: [60, 0, 100],
	volumePercent: [100, 0, 200],
	balance: [0, -100, 100]
} as const;

export type ClipParameter = keyof typeof clipParameters;
export type ClipKey = Keyframe<number>;
export const fadeEdges = ['fadeIn', 'fadeOut'] as const;
export type Fade = (typeof fadeEdges)[number];
export type ClipFades = Partial<Record<Fade | `${Fade}Curve`, number>>;
export type Adjustments = ClipFades &
	Partial<Record<Exclude<ClipParameter, 'volumePercent'>, number>> & {
		fill?: boolean;
		naturalSize?: boolean;
		flipX?: boolean;
		flipY?: boolean;
		unlinked?: boolean;
		chroma?: boolean;
		color?: string;
	};

/** @param {ClipFades} settings Stored parameters. @param {number} [duration] Visible length in ms.
 * @returns {Required<ClipFades>} Effective envelope without discarding values beyond a trim. */
export function clipFades(settings: ClipFades, duration = Infinity): Required<ClipFades> {
	return {
		fadeIn: Math.min(duration, settings.fadeIn ?? 0),
		fadeOut: Math.min(duration, settings.fadeOut ?? 0),
		fadeInCurve: settings.fadeInCurve ?? 0,
		fadeOutCurve: settings.fadeOutCurve ?? 0
	};
}

/**
 * @param {Required<ClipFades>} fades Effective ramps.
 * @param {number} duration Clip length in milliseconds.
 * @returns {number | undefined} Crossing time of overlapping ramps, matching Rust ClipFades.at.
 */
export function fadeCrossing(fades: Required<ClipFades>, duration: number): number | undefined {
	const { fadeIn, fadeOut, fadeInCurve, fadeOutCurve } = fades;
	if (!fadeIn || !fadeOut || fadeIn + fadeOut <= duration) return;
	if (fadeInCurve === fadeOutCurve) return duration * (fadeIn / (fadeIn + fadeOut));
	let left = duration - fadeOut;
	let right = fadeIn;
	// Both quadratics are monotone, so there is exactly one crossing.
	for (let i = 0; i < 24; i++) {
		const mid = (left + right) / 2;
		const a = mid / fadeIn;
		const b = (duration - mid) / fadeOut;
		if (a + fadeInCurve * 0.01 * a * (1 - a) < b + fadeOutCurve * 0.01 * b * (1 - b)) left = mid;
		else right = mid;
	}
	return (left + right) / 2;
}

/** @param {ClipFades} settings Fixed parameters. @param {Fade} edge Edited side.
 * @param {number} value Bend in percent. @returns {number} Applied bend. */
export function setFadeCurve(settings: ClipFades, edge: Fade, value: number): number {
	const bend = Math.max(-100, Math.min(100, Math.round(value)));
	if (bend && settings[edge]) settings[`${edge}Curve`] = bend;
	else delete settings[`${edge}Curve`];
	return settings[`${edge}Curve`] ?? 0;
}

/** @param {ClipFades} settings Fixed parameters. @param {Fade} edge Edited side.
 * @param {number} value Requested milliseconds. @param {number} duration Clip length.
 * @returns {number} Applied duration. Disabling a fade also clears its shape. */
export function setFade(settings: ClipFades, edge: Fade, value: number, duration: number): number {
	const length = value >= duration ? duration : Math.min(duration, Math.round(value));
	if (length > 0) settings[edge] = length;
	else {
		delete settings[edge];
		setFadeCurve(settings, edge, 0);
	}
	return settings[edge] ?? 0;
}

/** @param {ClipFades} settings Fixed parameters. @returns {void} Clear both sides. */
export function resetFades(settings: ClipFades): void {
	for (const edge of fadeEdges) setFade(settings, edge, 0, 0);
}

type MediaClip = {
	volumePercent: number;
	adjustments: Adjustments;
	curves: Partial<Record<ClipParameter, ClipKey[]>>;
};

/**
 * Lit une propriété au temps local du clip selon sa courbe d’interpolation.
 * @param {MediaClip} clip Occurrence à échantillonner.
 * @param {ClipParameter} id Réglage.
 * @param {number} time Temps relatif en millisecondes.
 * @returns {number} Valeur affichée.
 */
export function clipValue(clip: MediaClip, id: ClipParameter, time: number): number {
	const keys = clip.curves[id];
	if (!keys?.length)
		return id === 'volumePercent'
			? clip.volumePercent
			: (clip.adjustments[id] ?? clipParameters[id][0]);
	return sampleCurve(keys, time, keys[0].value);
}

/**
 * Écrit dans la transaction du contrôle. Une courbe existante active la saisie automatique.
 * @param {MediaClip} clip Occurrence visée.
 * @param {ClipParameter} id Réglage.
 * @param {number} time Temps relatif en millisecondes.
 * @param {number} value Nouvelle valeur.
 * @param {'edit'|'toggle'|'reset'} action Opération du contrôle.
 * @returns {void}
 */
export function setClipValue(
	clip: MediaClip,
	id: ClipParameter,
	time: number,
	value: number,
	action: 'edit' | 'toggle' | 'reset' = 'edit'
): void {
	const [initial, min, max] = clipParameters[id];
	if (!Number.isFinite(value)) return;
	value = Math.max(min, Math.min(max, value));
	const keys = clip.curves[id];
	if (action === 'reset') {
		delete clip.curves[id];
		value = initial;
	} else if (keys?.length || action === 'toggle') {
		const curve = keys ? [...keys] : [];
		const remove = action === 'toggle' && curve.some((k) => k.time === time);
		writeKey(curve, time, remove ? undefined : value);
		if (curve.length) {
			clip.curves[id] = curve;
			return;
		}
		delete clip.curves[id];
	}
	if (id === 'volumePercent') clip.volumePercent = value;
	else if (value === initial) delete clip.adjustments[id];
	else clip.adjustments[id] = value;
}

/**
 * Contrôle les valeurs et l'ordre strict des clés avant enregistrement ou ouverture.
 * @param {unknown} settings Réglages fixes du clip.
 * @param {unknown} curves Courbes locales en millisecondes, y compris les clés hors coupe.
 * @returns {boolean} Données exploitables par le moteur natif.
 */
export function validClipParameters(settings: unknown = {}, curves: unknown = {}): boolean {
	if (
		!settings ||
		typeof settings !== 'object' ||
		Array.isArray(settings) ||
		!curves ||
		typeof curves !== 'object' ||
		Array.isArray(curves)
	)
		return false;
	for (const [id, value] of Object.entries(settings)) {
		if (id === 'color') {
			if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return false;
		} else if (['fill', 'naturalSize', 'flipX', 'flipY', 'unlinked', 'chroma'].includes(id)) {
			if (typeof value !== 'boolean') return false;
		} else if (id === 'fadeInCurve' || id === 'fadeOutCurve') {
			if (
				!Number.isFinite(value) ||
				Math.abs(value) > 100 ||
				!(settings as ClipFades)[id === 'fadeInCurve' ? 'fadeIn' : 'fadeOut']
			)
				return false;
		} else if (id === 'fadeIn' || id === 'fadeOut') {
			if (!Number.isFinite(value) || value < 0) return false;
		} else {
			if (!Object.hasOwn(clipParameters, id) || id === 'volumePercent') return false;
			const [, min, max] = clipParameters[id as ClipParameter];
			if (!Number.isFinite(value) || value < min || value > max) return false;
		}
	}
	for (const [id, keys] of Object.entries(curves)) {
		if (!Object.hasOwn(clipParameters, id) || !Array.isArray(keys) || !keys.length) return false;
		const [, min, max] = clipParameters[id as ClipParameter];
		let last = -Infinity;
		for (const key of keys) {
			if (
				!Number.isFinite(key?.time) ||
				(key.easing !== undefined && !keyframeModes.includes(key.easing)) ||
				key.time <= last ||
				!Number.isFinite(key.value) ||
				key.value < min ||
				key.value > max
			)
				return false;
			last = key.time;
		}
	}
	return true;
}

/** @param {unknown} value Free text adjustments. @returns {boolean} Only fixed fade parameters are allowed. */
export function validTextFades(value: unknown): value is ClipFades {
	return (
		!!value &&
		validClipParameters(value) &&
		Object.keys(value).every((key) =>
			fadeEdges.some((edge) => key === edge || key === edge + 'Curve')
		)
	);
}
