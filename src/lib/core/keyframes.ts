export const keyframeModes = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'instant'] as const;
export type KeyframeMode = (typeof keyframeModes)[number];
// La première clé porte le réglage de la courbe entière, absent pour le mode linéaire.
export type Keyframe<T> = { time: number; value: T; easing?: KeyframeMode };

/** @param {readonly Keyframe<T>[]} keys Clés triées. @param {number} time Temps dans le repère de la courbe.
 * @returns {number} Indice de la première clé strictement postérieure. */
export function upperBound<T>(keys: readonly Keyframe<T>[], time: number): number {
	let lo = 0,
		hi = keys.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (keys[mid].time <= time) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

/** @param {Keyframe<T>[]} keys Courbe éditée. @param {number} time Temps en ms.
 * @param {T} [value] Nouvelle valeur, absente pour retirer la clé. @returns {void} */
export function writeKey<T>(keys: Keyframe<T>[], time: number, value?: T): void {
	if (!Number.isFinite(time)) return;
	const easing = keys[0]?.easing;
	const i = upperBound(keys, time);
	if (keys[i - 1]?.time === time) {
		if (value === undefined) keys.splice(i - 1, 1);
		else keys[i - 1].value = value;
	} else if (value !== undefined) keys.splice(i, 0, { time, value });
	if (easing && keys.length && keys[0].easing !== easing) {
		if (i === 0) keys[1] = { time: keys[1].time, value: keys[1].value };
		keys[0] = { ...keys[0], easing };
	}
}

/** @param {readonly Keyframe<T>[]} keys Courbe triée. @param {number} time Temps en ms.
 * @param {T} base Valeur sans animation. @param {Function} [color] Interpolation des couleurs.
 * @returns {T} Valeur continue des nombres et couleurs, discrète sinon. */
export function sampleCurve<T>(
	keys: readonly Keyframe<T>[],
	time: number,
	base: T,
	color?: (from: string, to: string, t: number) => string
): T {
	if (!keys.length) return base;
	const next = upperBound(keys, time);
	if (!next) return keys[0].value;
	const a = keys[next - 1],
		b = keys[next];
	if (!b || a.time === time) return a.value;
	let t = (time - a.time) / (b.time - a.time);
	switch (keys[0].easing) {
		case 'instant':
			return a.value;
		case 'easeIn':
			t = t ** 3;
			break;
		case 'easeOut':
			t = 1 - (1 - t) ** 3;
			break;
		case 'easeInOut':
			t = t * t * (3 - 2 * t);
			break;
	}
	if (typeof a.value === 'number' && typeof b.value === 'number')
		return (a.value + (b.value - a.value) * t) as T;
	if (color && typeof a.value === 'string' && typeof b.value === 'string')
		return color(a.value, b.value, t) as T;
	return a.value;
}
