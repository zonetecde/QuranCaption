/** Bornes et valeurs neutres des réglages animables, en pourcentage ou en degrés. */
export const clipParameters = {
	x: [0, -200, 200],
	y: [0, -200, 200],
	zoomX: [100, 1, 800],
	zoomY: [100, 1, 800],
	rotation: [0, -1080, 1080],
	anchorX: [50, 0, 100],
	anchorY: [50, 0, 100],
	opacity: [100, 0, 100],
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
export type ClipKey = { time: number; value: number };
export type Adjustments = Partial<Record<Exclude<ClipParameter, 'volumePercent'>, number>> & {
	fill?: boolean;
	flipX?: boolean;
	flipY?: boolean;
	unlinked?: boolean;
	chroma?: boolean;
	color?: string;
	fadeIn?: number;
	fadeOut?: number;
	fadeInCurve?: number;
	fadeOutCurve?: number;
};

export type Fade = 'fadeIn' | 'fadeOut';

/**
 * Resets the shape with the duration so a new fade starts linear.
 * @param {Adjustments} settings Clip parameters.
 * @param {Fade} edge Edited side.
 * @param {number} duration Milliseconds.
 * @returns {void}
 */
export function setFade(settings: Adjustments, edge: Fade, duration: number): void {
	if (duration > 0) settings[edge] = duration;
	else {
		delete settings[edge];
		delete settings[`${edge}Curve`];
	}
}

type MediaClip = {
	volumePercent: number;
	adjustments: Adjustments;
	curves: Partial<Record<ClipParameter, ClipKey[]>>;
};

/**
 * Lit une propriété au temps local du clip, avec interpolation linéaire entre les clés.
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
	const index = keys.findIndex((key) => key.time >= time);
	if (index < 0) return keys[keys.length - 1].value;
	if (!index) return keys[0].value;
	const a = keys[index - 1],
		b = keys[index];
	return a.value + (b.value - a.value) * ((time - a.time) / (b.time - a.time));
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
		const key = keys?.find((key) => key.time === time);
		if (!key) {
			clip.curves[id] = [...(keys ?? []), { time, value }].sort((a, b) => a.time - b.time);
			return;
		}
		if (action === 'edit') {
			key.value = value;
			return;
		}
		if (keys!.length > 1) {
			clip.curves[id] = keys!.filter((item) => item.time !== time);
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
		} else if (['fill', 'flipX', 'flipY', 'unlinked', 'chroma'].includes(id)) {
			if (typeof value !== 'boolean') return false;
		} else if (id === 'fadeInCurve' || id === 'fadeOutCurve') {
			if (!Number.isFinite(value) || Math.abs(value) > 100) return false;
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
