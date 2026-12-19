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
	const currentWordCustomCss = String(getStyleValue('wbw-current-word-custom-css') ?? '').trim();
	return (
		Boolean(getStyleValue('wbw-show-current-word-only')) ||
		Boolean(getStyleValue('enable-wbw-highlight')) ||
		Boolean(getStyleValue('enable-wbw-underline')) ||
		Boolean(getStyleValue('enable-wbw-glow')) ||
		Boolean(getStyleValue('wbw-reveal-specific-word-style')) ||
		Boolean(getStyleValue('wbw-reveal-on-recitation')) ||
		Boolean(getStyleValue('enable-wbw-background')) ||
		Boolean(getStyleValue('enable-wbw-line-background')) ||
		currentWordCustomCss.length > 0 ||
		animationKeys.some((key) => {
			const animation = parseAnimation(getStyleValue(key));
			return animationList(animation).some(
				(item) => item.enabled !== false && item.sync === 'word'
			);
		}) ||
		Boolean(getStyleValue('enable-wbw-current-word-opacity'))
	);
}
