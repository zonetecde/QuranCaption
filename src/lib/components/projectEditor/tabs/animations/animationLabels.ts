import type { Animation } from '$lib/classes/styles/definitions/animations';
import type { EffectScope } from '$lib/editor/styles/styleEffects';
import { derived } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import type controls from '$lib/i18n/en/style/animationControls';
import { studioLabels } from '../styleEditor/studioLabels';

type Labels = Record<keyof typeof controls.animationControls, () => string>;
export const animationLabels = derived(
	LL,
	({ style }) => (style as unknown as { animationControls: Labels }).animationControls
);
export const familyNames = derived([animationLabels, studioLabels], ([a, s]) => [
	a.enter(),
	a.out(),
	a.loop(),
	s['line-background'](),
	s['text-glow'](),
	s.background(),
	s.border(),
	s.outline(),
	s.shadow(),
	s['text-neon'](),
	s.filters(),
	s['word-by-word-highlight']()
]);

/** @param {EffectScope} scope Layer and project. @param {number} family Native slot.
 * @param {Animation} a Current settings. @returns {object} Fields shared by search and controls. */
export function animationFields(scope: EffectScope, family: number, a: Animation) {
	const edge = family < 2;
	const sync = a.sync ?? (edge ? 'fixed' : 'clip');
	const unit = a.unit ?? 'block';
	const strength = (() => {
		switch (family) {
			case 0:
			case 1:
				return !([0, 26, 31].includes(a.variant) || (a.variant >= 14 && a.variant <= 23));
			case 3:
				return false;
			case 5:
				return a.variant >= 3;
			case 6:
				return [4, 5].includes(a.variant);
			case 7:
				return [2, 3, 4, 6].includes(a.variant);
			case 11:
				return [4, 5, 7].includes(a.variant);
			default:
				return true;
		}
	})();
	const directional = [
		[2, 10],
		[3, 5],
		[4, 3],
		[5, 2, 4, 5],
		[7, 0, 2],
		[9, 4, 6],
		[10, 3]
	].some(([slot, ...variants]) => family === slot && variants.includes(a.variant));
	const reversible =
		!edge ||
		unit !== 'block' ||
		(a.variant >= 1 && a.variant <= 7) ||
		[11, 12, 16, 17, 21, 22, 27, 28, 29, 31].includes(a.variant);
	const pivot = edge
		? (a.variant >= 8 && a.variant <= 15) || a.variant === 28
		: family === 2 && ![1, 2, 3, 6, 8, 10].includes(a.variant);

	const units = family < 3 && scope.layer !== 'ayah-container';
	return {
		sync: true,
		duration: sync === 'fixed' || a.repeat === 0,
		delay: sync !== 'word',
		wholeAyah:
			edge &&
			!!scope.styles &&
			scope.project.kind === 'recitation' &&
			sync !== 'ayah' &&
			sync !== 'word',
		repeat: !edge && sync !== 'word' && a.repeat !== 0,
		continuous: !edge && sync !== 'word',
		intensity: strength,
		direction: directional,
		origin: pivot,
		unit: units,
		stagger: units && unit !== 'block' && !(edge && sync === 'word' && unit === 'word'),
		easing: sync !== 'word',
		reverse: sync !== 'word' && reversible && !directional,
		pingPong: !edge && sync !== 'word'
	};
}

/** @param {number} family Native slot. @param {Animation} a Settings. @param {string} key Control.
 * @returns {keyof Labels} Localized caption key. */
export function fieldLabel(
	family: number,
	a: Animation,
	key: keyof ReturnType<typeof animationFields>
): keyof Labels {
	if (key === 'delay' && family === 1) return 'endDelay';
	if (key === 'intensity' && family < 2 && a.variant < 8) return 'distance';
	return key;
}
