import type { ScreenEffect } from './screenEffects';
import { keyframeModes } from './keyframes';

export const movements = ['handheld'] as const;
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
	crop: boolean;
	x: number;
	y: number;
	rotation: number;
};

/** @param {CameraKind} kind Mouvement. @param {number} [time] Curseur en ms.
 * @returns {CameraMotion} Une instance indépendante par ajout. */
export function cameraDefaults(kind: CameraKind, time = 0): CameraMotion {
	return {
		kind,
		target: 'background',
		layer: 'arabic',
		enabled: true,
		locked: false,
		crop: true,
		start: 0,
		end: null,
		fadeIn: 0,
		fadeOut: 0,
		keys: [],
		intensity: 45,
		speed: 100,
		seed: 123,
		x: 50,
		y: 50,
		rotation: 30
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
		if (['background', 'text', 'composition'].includes(fx.target)) motion.target = fx.target;
		if (typeof fx.layer === 'string' && !/[\\/]/.test(fx.layer)) motion.layer = fx.layer;
		if (Number.isFinite(fx.end) && fx.end > motion.start) motion.end = fx.end;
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
