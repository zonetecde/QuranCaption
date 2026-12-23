import {
	animationKeys,
	animationList,
	parseAnimation
} from '$lib/classes/styles/definitions/animations';

export type ResolveStyleValue = (styleId: string) => string | number | boolean;

/**
 * Indique si au moins un effet WBW nécessite le rendu mot à mot.
 * @param {ResolveStyleValue} getStyleValue Lecteur de styles effectifs.
 * @returns {boolean} `true` si un effet WBW est actif.
 */
export function isWordByWordVisualEnabled(getStyleValue: ResolveStyleValue): boolean {
	return animationKeys.some((key) => {
		const animation = parseAnimation(getStyleValue(key));
		return animationList(animation).some((item) => item.enabled !== false && item.sync === 'word');
	});
}
