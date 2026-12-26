import { isMadd, type Animation } from '$lib/classes/styles/definitions/animations';
import type { animationFields } from '$lib/editor/styles/animations';
import { derived } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import type controls from '$lib/i18n/en/style/animationControls';
import { studioLabels } from '../styleEditor/studioLabels';

export const freeCameraLabels = {
	x: 'camPositionX',
	y: 'camPositionY',
	z: 'camPositionZ',
	zoom: 'camZoom',
	pitch: 'camPitch',
	yaw: 'camYaw',
	rotation: 'camRoll',
	fov: 'camFov',
	pivotX: 'camPivotX',
	pivotY: 'camPivotY',
	drag: 'camDrag'
} as const;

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
	s['word-by-word-highlight'](),
	a.wholeSubtitle(),
	a.cameraTab()
]);

/** @param {number} family Native slot. @param {Animation} a Settings. @param {string} key Control.
 * @returns {keyof Labels} Localized caption key. */
export function fieldLabel(
	family: number,
	a: Animation,
	key: keyof ReturnType<typeof animationFields>
): keyof Labels {
	if (isMadd(family, a.variant) && key === 'intensity') return 'maddRate';
	if (key === 'fadeOut' && a.variant === 7) return 'glowFadeOut';
	if (key === 'fadeOut' && [1, 6].includes(a.variant)) return 'clipFadeOut';
	if (key === 'delay' && family === 1) return 'endDelay';
	if (key === 'intensity' && family < 2 && a.variant < 8) return 'distance';
	return key;
}
