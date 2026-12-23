export type Keyframe<T> = { time: number; value: T };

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
	const i = upperBound(keys, time);
	if (keys[i - 1]?.time === time) {
		if (value === undefined) keys.splice(i - 1, 1);
		else keys[i - 1].value = value;
	} else if (value !== undefined) keys.splice(i, 0, { time, value });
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
	const t = (time - a.time) / (b.time - a.time);
	if (typeof a.value === 'number' && typeof b.value === 'number')
		return (a.value + (b.value - a.value) * t) as T;
	if (color && typeof a.value === 'string' && typeof b.value === 'string')
		return color(a.value, b.value, t) as T;
	return a.value;
}
