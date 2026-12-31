import {
	animationList,
	parseAnimation,
	subtitleEchoes
} from '$lib/classes/styles/definitions/animations';
import type { Layer } from './nativeCaptions';

/**
 * Génère les copies décoratives sans modifier le texte, les glyphes ou les temps de la source.
 * @param {Layer} row Sous-titre principal.
 * @returns {Layer[]} Calques placés sous le texte, dans l'ordre de peinture.
 */
export function subtitleEchoLayers(row: Layer): Layer[] {
	const s = row.styles;
	if (!row.runs.length || !s['animation-12']) return [];
	const size = Number(s['font-size'] ?? 50);
	return animationList(parseAnimation(s['animation-12'])).flatMap((effect) => {
		const design = subtitleEchoes[effect.variant];
		if (!design || effect.enabled === false) return [];
		const {
			echoColors,
			echoSize = design.echoSize,
			echoOpacity = design.echoOpacity,
			echoX = design.echoX,
			echoY = design.echoY,
			intensity = design.intensity,
			...motion
		} = effect;
		return design.layers.map(({ offset, color }, index) => {
			const custom = echoColors?.[index];
			const curves: NonNullable<Layer['curves']> = {};
			for (const [field, style, base, multiplier] of [
				['echoSize', 'scale', 0, Number(s.scale ?? 100)],
				['echoX', 'horizontal-position', Number(s['horizontal-position'] ?? 0), size * offset],
				['echoY', 'vertical-position', Number(s['vertical-position'] ?? 0), size * offset],
				['echoOpacity', 'group-opacity', 0, 1 / Math.abs(offset)]
			] as const) {
				const keys = effect.parameters?.[field];
				if (keys?.length)
					curves[style] = keys.map((k) => [
						k.time,
						base + multiplier * k.value,
						k.easing ?? 'linear'
					]);
			}
			const loop = {
				...motion,
				parameters: motion.parameters?.intensity
					? {
							...motion.parameters,
							intensity: motion.parameters.intensity.map((k) => ({
								...k,
								value: k.value * Math.abs(offset)
							}))
						}
					: motion.parameters,
				variant: design.loop,
				intensity: intensity * Math.abs(offset),
				reverse: offset < 0 ? !motion.reverse : motion.reverse
			};
			return {
				...row,
				id: row.id + '-echo-' + effect.variant + '-' + offset,
				subtitle: false,
				runs: custom ? row.runs.map((run) => ({ ...run, color: custom })) : row.runs,
				background: undefined,
				curves: Object.keys(curves).length ? curves : undefined,
				styles: {
					...s,
					'text-direction': (row.id === 'arabic' && !s.speech) || s['text-direction'],
					scale: Number(s.scale ?? 100) * echoSize,
					'horizontal-position': Number(s['horizontal-position'] ?? 0) + size * echoX * offset,
					'vertical-position': Number(s['vertical-position'] ?? 0) + size * echoY * offset,
					'group-opacity': echoOpacity / Math.abs(offset),
					'text-color': custom ?? color ?? s['text-color'],
					'animation-2': JSON.stringify(loop),
					'animation-12': undefined,
					'preview-motion': s['preview-motion'] === 12 ? 2 : s['preview-motion'],
					'background-enable': false,
					'border-enable': false,
					'line-background-enable': false,
					'wbw-enable': false,
					'text-neon-enable': false,
					'shadow-enable': false,
					'text-glow-enable': false,
					'outline-enable': false,
					'effects-enable': false
				}
			};
		});
	});
}
