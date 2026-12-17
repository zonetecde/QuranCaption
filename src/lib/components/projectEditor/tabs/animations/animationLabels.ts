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
