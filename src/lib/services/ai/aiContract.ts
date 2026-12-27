// Contrat pur partagé par QC et le service IA. Les autorisations restent locales.
export const contract = 2;
export type Change = {
	target: string;
	key: string;
	value: unknown;
	scope?: 'selection' | 'project' | `clip:${number}`;
	time?: number;
};
export type Definition = {
	valueType?: string;
	valueMin?: number;
	valueMax?: number;
	options?: readonly string[];
};
export const visualTypes = [
	'number',
	'boolean',
	'color',
	'select',
	'animation',
	'dimension',
	'text',
	'time-ranges'
];
export const excluded = ['font-family', 'custom-css', 'background-css'];
/** @param {unknown} v Paramètre. @param {number} min Minimum. @param {number} max Maximum. @returns {boolean} Valeur finie et bornée. */
export function bounded(v: unknown, min: number, max: number): v is number {
	return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}
/** @param {unknown} v Valeur. @returns {boolean} Objet sans clé réservée. */
export function record(v: unknown): v is Record<string, unknown> {
	return (
		!!v &&
		typeof v === 'object' &&
		!Array.isArray(v) &&
		Object.keys(v).every((k) => !['__proto__', 'constructor', 'prototype'].includes(k))
	);
}
/** @param {unknown} v Nouvelle valeur. @param {Definition} d Contrôle de l’éditeur. @returns {boolean} Domaine autorisé. */
export function scalar(v: unknown, d: Definition): boolean {
	switch (d.valueType) {
		case 'text':
			return (
				typeof v === 'string' &&
				v.length <= 2000 &&
				!/[<>]/.test(
					v.replace(
						/<(?:number|surah|verse|min-range|max-range|transliteration|translation(?:-[a-z-]+)?|arabic|br)>/g,
						''
					)
				)
			);
		case 'time-ranges':
			return (
				Array.isArray(v) &&
				v.length <= 500 &&
				v.every(
					(span, i) =>
						record(span) &&
						Object.keys(span).length === 2 &&
						bounded(span.startTime, 0, 86400000) &&
						bounded(span.endTime, span.startTime + 100, 86400000) &&
						(!i || span.startTime >= v[i - 1].endTime)
				)
			);
		case 'number':
			return bounded(v, d.valueMin ?? -540, d.valueMax ?? 540);
		case 'boolean':
			return typeof v === 'boolean';
		case 'color':
			return typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v);
		case 'select':
			return typeof v === 'string' && !!d.options?.includes(v);
		case 'dimension':
			return (
				record(v) &&
				Object.keys(v).length === 2 &&
				[v.width, v.height].every((n) => bounded(n, 128, 7680) && n % 2 === 0)
			);
		default:
			return false;
	}
}
/** @param {unknown} value Réglages du texte 3D.
 * @param {Record<string, readonly number[]>} controls Défaut, minimum, maximum et pas.
 * @returns {boolean} Seuls les contrôles déclarés sont modifiables. */
export function readingPatch(value: unknown, controls: Record<string, readonly number[]>): boolean {
	if (!record(value) || !Object.keys(value).length) return false;
	return Object.entries(value).every(([key, n]) => {
		if (!Object.hasOwn(controls, key)) return false;
		const [, min, max, step] = controls[key];
		return bounded(n, min, max) && (step !== undefined || Number.isInteger(n));
	});
}

/** @param {unknown} keys Courbe d'intensité de caméra ou d'écran.
 * @returns {boolean} Temps croissants, interpolation connue et pourcentages bornés. */
function intensityKeys(keys: unknown): boolean {
	return (
		Array.isArray(keys) &&
		keys.length <= 500 &&
		keys.every(
			(k, i) =>
				record(k) &&
				Object.keys(k).every((id) => ['time', 'value', 'easing'].includes(id)) &&
				bounded(k.time, 0, 86400000) &&
				(!i || k.time > keys[i - 1].time) &&
				bounded(k.value, 0, 100) &&
				(k.easing === undefined ||
					(typeof k.easing === 'string' &&
						['linear', 'easeIn', 'easeOut', 'easeInOut', 'instant'].includes(k.easing)))
		)
	);
}

export const sceneFields = {
	camera: {
		target: ['background', 'composition', 'text'],
		layer: 'track',
		enabled: 'boolean',
		edge: 5,
		edgeBlur: 100,
		pivotX: 100,
		pivotY: 100,
		damping: 100,
		direction: 100,
		hold: 100,
		keepZoom: 'boolean',
		fadeIn: 86400000,
		fadeOut: 86400000,
		intensity: 100,
		speed: 300,
		seed: 9999,
		x: 100,
		y: 100,
		rotation: 100,
		start: 86400000,
		end: 86400000
	},
	environment: {
		kind: 'environment',
		pilot: 'track',
		tint: 'color',
		mode: 2,
		blend: 1,
		opacity: 100,
		parallax: 100,
		panX: 100,
		panY: 100,
		zoom: 200,
		brightness: 200,
		blur: 100,
		edge: 5,
		edgeBlur: 100,
		ambient: 2,
		ambientStrength: 100,
		ambientSpeed: 100,
		follow: 200,
		depth: 200,
		light: 200,
		floor: 100,
		fog: 100,
		dust: 100,
		reflection: 100,
		seed: 9999,
		start: 86400000,
		end: 86400000
	}
} as const;

/** @param {unknown} value Modification partielle.
 * @param {'camera'|'environment'} family Groupe de contrôles.
 * @param {readonly string[]} environments Décors du moteur.
 * @param {string[]} tracks Pistes disponibles.
 * @returns {boolean} Contrôle les clés sans autoriser la modification des verrous. */
export function scenePatch(
	value: unknown,
	family: keyof typeof sceneFields,
	environments: readonly string[],
	tracks: string[]
): value is Record<string, unknown> {
	const fields: Record<string, number | string | readonly string[]> = sceneFields[family];
	return (
		record(value) &&
		Object.entries(value).every(([key, n]) => {
			if (family === 'camera' && key === 'keys') return intensityKeys(n);
			if (family === 'camera' && key === 'additionalRanges')
				return scalar(n, { valueType: 'time-ranges' });
			if (!Object.hasOwn(fields, key)) return false;
			const rule = fields[key];
			if (rule === 'boolean') return typeof n === 'boolean';
			if (rule === 'color') return scalar(n, { valueType: 'color' });
			if (rule === 'track') return typeof n === 'string' && tracks.includes(n);
			if (rule === 'environment') return typeof n === 'string' && environments.includes(n);
			if (typeof rule !== 'number') return Array.isArray(rule) && rule.includes(n);
			if (key === 'end' && n === null) return true;
			return (
				bounded(n, key === 'zoom' ? 100 : key === 'depth' ? 25 : 0, rule) &&
				(rule > 5 || Number.isInteger(n))
			);
		}) &&
		(typeof value.end !== 'number' ||
			value.end > (typeof value.start === 'number' ? value.start : 0))
	);
}

/** @param {unknown} v Champs demandés uniquement. @param {number} count Nombre de variantes. @param {Record<string, readonly number[]>} [controls] Texte 3D. @returns {boolean} Modification ou suppression explicite. */
export function motion(
	v: unknown,
	count: number,
	controls?: Record<string, readonly number[]>
): boolean {
	if (controls && v !== null)
		return (
			record(v) &&
			Object.keys(v).length > 0 &&
			Object.keys(v).every((k) => ['variant', 'enabled', 'camera'].includes(k)) &&
			(!('camera' in v) || readingPatch(v.camera, controls)) &&
			(!('enabled' in v) || typeof v.enabled === 'boolean') &&
			(!('variant' in v) || (bounded(v.variant, 0, count - 1) && Number.isInteger(v.variant)))
		);
	if (v === null) return true;
	return (
		record(v) &&
		Object.keys(v).length > 0 &&
		Object.entries(v).every(([k, n]) => {
			switch (k) {
				case 'variant':
					return bounded(n, 0, count - 1) && Number.isInteger(n);
				case 'enabled':
				case 'wholeAyah':
				case 'reverse':
				case 'pingPong':
					return typeof n === 'boolean';
				case 'duration':
				case 'delay':
				case 'fadeIn':
				case 'fadeOut':
				case 'moveDuration':
				case 'stagger':
					return bounded(n, 0, 3600000);
				case 'repeat':
					return bounded(n, 0, 10000) && Number.isInteger(n);
				case 'intensity':
					return bounded(n, 0, 200);
				case 'sync':
					return typeof n === 'string' && ['fixed', 'clip', 'word', 'ayah'].includes(n);
				case 'unit':
					return typeof n === 'string' && ['block', 'word', 'line'].includes(n);
				case 'origin':
					return Array.isArray(n) && n.length === 2 && n.every((x) => bounded(x, 0, 100));
				case 'easing':
					return (
						(typeof n === 'string' && ['linear', 'easeIn', 'easeOut', 'easeInOut'].includes(n)) ||
						(Array.isArray(n) && n.length === 4 && n.every((x) => bounded(x, 0, 1)))
					);
				default:
					return false;
			}
		})
	);
}
/** @param {unknown} v Paramètres partiels. @param {object} controls Paramètres GPU de la famille. @returns {boolean} Paramètres sans champ libre. */
export function screenPatch(v: unknown, controls: object): boolean {
	return (
		record(v) &&
		Object.entries(v).every(([k, n]) => {
			switch (k) {
				case 'keys':
					return intensityKeys(n);
				case 'additionalRanges':
					return scalar(n, { valueType: 'time-ranges' });
				case 'controls':
					return (
						record(n) &&
						Object.entries(n).every(([id, x]) => Object.hasOwn(controls, id) && bounded(x, 0, 100))
					);
				case 'behind':
				case 'protect':
					return typeof n === 'boolean';
				case 'intensity':
				case 'opacity':
				case 'strength':
				case 'margin':
					return bounded(n, 0, 100);
				case 'speed':
					return bounded(n, 0, 300);
				case 'seed':
				case 'blend':
					return bounded(n, 0, k === 'blend' ? 3 : 9999) && Number.isInteger(n);
				case 'tint':
					return scalar(n, { valueType: 'color' });
				case 'start':
				case 'end':
				case 'fadeIn':
				case 'fadeOut':
					return (k === 'end' && n === null) || bounded(n, 0, 86400000);
				default:
					return false;
			}
		}) &&
		(!bounded(v.end, 0, 86400000) || v.end > (typeof v.start === 'number' ? v.start : 0))
	);
}
/** @param {Change[]} changes Commandes. @param {number} size Nombre de clips choisis. @returns {boolean} Une seule écriture par adresse et budget de travail. */
export function admissible(changes: Change[], size: number): boolean {
	const seen = new Set<string>();
	let cost = 0;
	return (
		Array.isArray(changes) &&
		changes.length > 0 &&
		JSON.stringify(changes).length <=
			(changes.every((c) => c?.key === 'patch') ? 1_000_000 : 120000) &&
		changes.every((c) => {
			if (
				!c ||
				typeof c.target !== 'string' ||
				typeof c.key !== 'string' ||
				(c.scope !== undefined &&
					!['selection', 'project'].includes(c.scope) &&
					!/^clip:\d+$/.test(c.scope)) ||
				(c.time !== undefined && !bounded(c.time, 0, 86400000))
			)
				return false;
			if (c.key === 'riwayah' || c.key === 'mushaf-style') {
				if (
					!['arabic', 'arabic-quran'].includes(c.target) ||
					c.time !== undefined ||
					(c.key === 'mushaf-style' && c.scope && c.scope !== 'project')
				)
					return false;
			}
			if (c.key === 'overlay-custom-css') {
				// Seules les déclarations locales prises en charge par le rendu natif sont acceptées.
				if (
					c.target !== 'global' ||
					c.time !== undefined ||
					typeof c.value !== 'string' ||
					c.value.length > 2000 ||
					!c.value
						.split(';')
						.every(
							(rule) =>
								!rule.trim() ||
								/^(?:background(?:-color)?\s*:\s*#[a-f\d]{6}(?:[a-f\d]{2})?|opacity\s*:\s*(?:0|1|0?\.\d+)|(?:-webkit-)?mask-image\s*:\s*none)$/i.test(
									rule.trim()
								)
						)
				)
					return false;
			}
			const id = JSON.stringify([
				c.target,
				c.key === 'fade' ? 'animation-0' : c.key,
				c.time,
				c.scope?.startsWith('clip:') ? c.scope : null
			]);
			if (seen.has(id)) return false;
			seen.add(id);
			cost += c.scope === 'selection' ? size : 1;
			return cost <= 20000 && (c.scope !== 'selection' || size > 0);
		})
	);
}

/** @param {unknown} v Réglages sans destination ni action externe. @param {boolean} speech Mode discours. @param {number} duration Durée en ms. @returns {boolean} Champs préparables dans l’écran Export. */
export function exportSettings(v: unknown, speech: boolean, duration: number): boolean {
	if (!record(v) || !Object.keys(v).length) return false;
	const start = v.videoStartTime,
		end = v.videoEndTime;
	if (
		(start !== undefined || end !== undefined) &&
		(!bounded(start, 0, duration) || !bounded(end, start + 1, duration))
	)
		return false;
	return Object.entries(v).every(([key, n]) => {
		switch (key) {
			case 'videoStartTime':
			case 'videoEndTime':
				return Number.isInteger(n);
			case 'skipRanges':
				return (
					scalar(n, { valueType: 'time-ranges' }) &&
					Array.isArray(n) &&
					n.every((r) => r.endTime <= duration)
				);
			case 'exportOnlyRecitation':
				return !speech && typeof n === 'boolean';
			case 'fps':
				return bounded(n, 1, 120);
			case 'bitrate':
				return n === 0 || bounded(n, 0.1, 200);
			case 'audioKbps':
				return typeof n === 'number' && [96, 128, 192, 256, 320].includes(n);
			case 'keyframes':
				return bounded(n, 0, 60) && Number.isInteger(n);
			case 'videoCodec':
				return n === 'h264' || n === 'h265';
			case 'subtitleFormat':
				return n === 'SRT' || n === 'VTT';
			case 'selectedChoice':
				return (
					typeof n === 'string' &&
					['video', 'subtitles', 'images', ...(speech ? [] : ['thumbnail', 'chapters'])].includes(n)
				);
			default:
				return false;
		}
	});
}
