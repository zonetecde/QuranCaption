import type { Project } from '$lib/classes/project/Project';
import { fromStore } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import {
	animationKeys,
	animationVariantCounts,
	parseAnimation,
	type Animation
} from '$lib/classes/styles/definitions/animations';
import type { StyleName } from '$lib/classes/styles';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
import { getProjectSession } from '../session/projectSession';
import {
	effectScope,
	effectGroups,
	effectValues,
	property,
	type EffectScope,
	type SavedEffect
} from './styleEffects';

/** @param {Project} project Owning document. @param {string} layer Native text layer.
 * @returns {EffectScope} Inline speech styles belong to the same animated paragraph. */
export function animationScope(project: Project, layer: string): EffectScope {
	const scope = effectScope(project, layer);
	if (scope.styles && scope.styles.target !== layer)
		scope.styles = project.content.videoStyle.getStylesOfTarget(layer);
	return scope;
}

export const animationCategories = [
	'',
	'',
	'',
	'line-background',
	'text-glow',
	'background',
	'border',
	'outline',
	'shadow',
	'text-neon',
	'effects',
	'word-by-word-highlight'
] as const;
export const animationGroups = animationCategories.map((category) =>
	effectGroups.find((g) => g.category === category)
);
type Values = SavedEffect['values'];
export type Combination = { animations: Partial<Record<number, Animation>>; look: Values };
export type SavedCombination = Combination & {
	id: string;
	name: string;
	thumbnail?: SavedEffect['thumbnail'];
};

/** @param {number} family Native slot. @returns {number} Number of variants in this slot. */
export function variantCount(family: number): number {
	return animationVariantCounts[family];
}

const messages = fromStore(LL);

/** @param {string} key Catalogue key shared by the four locales. @returns {string} Localized title. */
function title(key: string): string {
	const labels = messages.current.style as unknown as {
		animationNames: Record<string, () => string>;
	};
	return labels.animationNames[key]();
}

/** @param {number} family Native slot. @param {Animation} animation Stored settings.
 * @returns {number|'cut'} Distinguish an instant cut from a configurable fade. */
export function animationVariant(family: number, animation: Animation): number | 'cut' {
	return family < 2 && animation.variant === 0 && animation.duration === 0
		? 'cut'
		: animation.variant;
}

/** @param {number} family Native slot. @param {number|'cut'} variant Effect index. @returns {string} Title shared between entry and exit. */
export function animationName(family: number, variant: number | 'cut'): string {
	if (variant === 'cut') return title('cut');
	return title('f' + (family === 1 ? 0 : family) + 'v' + variant);
}

/** @param {number} index Built-in preset index. @returns {string} Localized composition title. */
export function combinationName(index: number): string {
	return title('mix' + index);
}

/** @param {number} family Native slot. @param {number|'cut'} variant Selected variant.
 * @returns {Animation} Store only parameters that differ from the renderer defaults. */
export function defaultAnimation(family: number, variant: number | 'cut'): Animation {
	if (variant === 'cut') return { variant: 0, duration: 0 };
	const animation: Animation = { variant };
	if (family < 2) animation.duration = 1000;
	if ((family < 2 && variant >= 26) || (family === 2 && [8, 9, 10, 14].includes(variant)))
		animation.unit = 'word';
	if (
		family === 11 ||
		(family === 3 && [4, 7].includes(variant)) ||
		([4, 7, 8].includes(family) && variant === 7) ||
		(family === 9 && variant === 3) ||
		(family === 10 && variant === 2)
	)
		animation.sync = 'word';
	if (family === 2 && variant !== 6 && variant !== 7) animation.repeat = 2;
	return animation;
}

/** @param {Record<number, number | Animation>} slots Variants or customized animations by family. @param {Values} look Optional visual changes.
 * @returns {Combination} Complete patch without modifying unrelated properties. */
function mix(slots: Record<number, number | Animation>, look: Values): Combination {
	const animations = Object.fromEntries(
		Object.entries(slots).map(([family, variant]) => [
			family,
			typeof variant === 'number' ? defaultAnimation(Number(family), variant) : variant
		])
	);
	return { animations, look };
}

export const combinations: Combination[] = [
	mix(
		{ 0: 1, 1: 2, 3: 0, 4: 0 },
		{
			'line-background-color': '#156e78',
			'line-background-height': 28,
			'text-glow-color': '#66e5e0',
			'text-glow-blur': 14
		}
	),
	mix(
		{ 0: 0, 1: 0, 7: 0, 11: 0 },
		{ 'text-outline': 1.5, 'text-outline-color': '#be872b', 'wbw-color': '#ffd17a' }
	),
	mix(
		{ 0: 3, 1: 0, 3: 4, 11: 2 },
		{ 'line-background-color': '#0a5255', 'line-background-height': 40, 'wbw-color': '#66e5e0' }
	),
	mix({ 0: 24, 1: 0, 2: 0, 4: 1 }, { 'text-glow-color': '#bedaff', 'text-glow-blur': 18 }),
	mix(
		{
			0: 18,
			1: 18,
			5: { variant: 0, sync: 'fixed', duration: 900 },
			6: { variant: 1, sync: 'fixed', duration: 1300 }
		},
		{
			'background-color': '#0b2031',
			'background-opacity': 0.84,
			'border-color': '#f1cb85',
			'border-width': 3,
			'border-radius': 14
		}
	),
	mix(
		{ 0: 26, 1: 0, 4: 3, 8: 2 },
		{
			'text-glow-color': '#ffd17a',
			'text-glow-blur': 22,
			'text-shadow-color': '#140d25',
			'text-shadow': 8
		}
	),
	mix(
		{ 1: 0, 11: 6, 4: 7 },
		{ 'text-glow-color': '#80efd4', 'text-glow-blur': 20, 'wbw-color': '#fff0d9' }
	),
	mix(
		{ 0: 0, 1: 24, 5: { variant: 5, intensity: 0.3 }, 6: 2 },
		{
			'background-color': '#102449',
			'background-opacity': 0.7,
			'border-color': '#94bcff',
			'border-radius': 20
		}
	),
	mix(
		{ 0: 15, 1: 15, 6: 6, 4: 5 },
		{
			'border-color': '#e3b470',
			'border-width': 4,
			'text-glow-color': '#ffecc3',
			'text-glow-blur': 14
		}
	),
	mix({ 0: 9, 1: 3, 2: 7, 8: 1 }, { 'text-shadow-color': '#0a1021', 'text-shadow': 14 }),
	mix(
		{ 0: 0, 1: 0, 11: 4, 3: 7 },
		{
			'line-background-color': '#126659',
			'line-background-height': 80,
			'line-background-roundness': 100
		}
	),
	mix(
		{ 0: 6, 1: 6, 7: 2, 2: 1, 5: 3 },
		{
			'text-outline-color': '#baccea',
			'text-outline': 1.5,
			'background-color': '#152540',
			'background-opacity': 0.6
		}
	),
	mix(
		{ 0: 17, 1: 0, 3: 1, 8: 3 },
		{
			'line-background-position': 32,
			'line-background-height': 10,
			'line-background-color': '#f6bc64',
			'text-shadow-color': '#081829'
		}
	),
	mix({ 0: 26, 2: 5, 1: 0, 4: 0 }, { 'text-glow-color': '#b0dec7', 'text-glow-blur': 8 })
];

/** @param {Combination} combo Built-in preset. @param {boolean} rtl Reading direction.
 * @returns {Combination} Match paired draws and wipes without changing explicit user choices. */
export function orientCombination(combo: Combination, rtl: boolean): Combination {
	const animations = { ...combo.animations };
	for (const family of [0, 1, 3]) {
		const a = animations[family];
		const start = family === 3 ? 0 : 16;
		if (a && (a.variant === start || a.variant === start + 1))
			animations[family] = { ...a, variant: rtl ? start : start + 1 };
	}
	return { ...combo, animations };
}

/** @param {EffectScope} scope Inspector target. @param {number} family Native slot.
 * @returns {boolean} Composite text supports only effects present in its own catalogue. */
export function supportsAnimation(scope: EffectScope, family: number): boolean {
	const group = animationGroups[family];
	return !!property(scope, animationKeys[family]) && (!group || !!property(scope, group.toggle));
}

/** @param {EffectScope} scope Selected clips or base style. @param {number} family Native slot.
 * @returns {Animation|null|undefined} Null for mixed settings, undefined for an empty slot. */
export function getAnimation(scope: EffectScope, family: number): Animation | null | undefined {
	const key = animationKeys[family];
	const { styles, clips } = scope;
	const value = styles?.getEffectiveValue(key, clips[0]) ?? property(scope, key)?.value;
	if (styles && clips.some((clip) => styles.getEffectiveValue(key, clip) !== value)) return null;
	return parseAnimation(value);
}

/** @param {EffectScope} scope Target. @param {Combination} combo Selected composition.
 * @param {boolean} full Include authored colors and appearance. @returns {Values} Exact patch for preview and application. */
export function combinationPatch(scope: EffectScope, combo: Combination, full: boolean): Values {
	const patch: Values = {};
	for (const [slot, animation] of Object.entries(combo.animations)) {
		const family = Number(slot);
		if (
			!animation ||
			!supportsAnimation(scope, family) ||
			(!scope.styles && animation.sync === 'word') ||
			(scope.layer === 'ayah-container' && (animation.unit ?? 'block') !== 'block')
		)
			continue;
		patch[animationKeys[family]] = JSON.stringify(animation);
		const group = animationGroups[family];
		if (!group || animation.enabled === false) continue;
		patch[group.toggle] = true;
		if (family === 11 && scope.layer === 'arabic') patch['wbw-show-current-word-only'] = false;
		if (full) {
			for (const key of group.keys) {
				if (key !== group.toggle && combo.look[key] !== undefined && property(scope, key))
					patch[key] = combo.look[key];
			}
		}
	}
	return patch;
}

/** @param {EffectScope} scope Target. @param {Values} patch Resolved settings. @returns {void} One history step, including style switches. */
function applyPatch(scope: EffectScope, patch: Values): void {
	const { project, styles, clips } = scope;
	getProjectSession(project).history.track('apply text animation', () => {
		for (const [key, value] of Object.entries(patch)) {
			const style = property(scope, key as StyleName);
			if (!style) continue;
			applyStyleMutation({
				videoStyle: project.content.videoStyle,
				style,
				target: styles?.target,
				clipIds: clips,
				time:
					style.valueType === 'animation'
						? undefined
						: project.projectEditorState.timeline.cursorPosition,
				value,
				applyBaseValue: (next) => (style.value = next)
			});
		}
	});
}

/** @param {EffectScope} scope Target. @param {Combination} combo Active slots and look.
 * @param {boolean} full Include authored appearance. @returns {void} Apply exactly the previewed changes. */
export function applyCombination(scope: EffectScope, combo: Combination, full: boolean): void {
	applyPatch(scope, combinationPatch(scope, combo, full));
}

/** @param {EffectScope} scope Target. @param {number} family Native slot.
 * @param {Animation|undefined} animation Clear the slot if omitted. @returns {void} Apply one effect or text motion. */
export function applyAnimation(scope: EffectScope, family: number, animation?: Animation): void {
	if (!animation) applyPatch(scope, { [animationKeys[family]]: '' });
	else applyCombination(scope, { animations: { [family]: animation }, look: {} }, false);
}

/** @param {EffectScope} scope Selected clips. @param {number} family Native slot. @returns {void} Drop only this local override. */
export function inheritAnimation(scope: EffectScope, family: number): void {
	scope.styles?.clearStyleForClips(scope.clips, animationKeys[family]);
}

/** @param {EffectScope} scope Selected clips or base style. @param {string} name User title.
 * @returns {SavedCombination|undefined} Snapshot without clip identities or unrelated settings. */
export function saveCombination(scope: EffectScope, name: string): SavedCombination | undefined {
	const animations: Combination['animations'] = {};
	const look: Values = {};
	for (const family of animationKeys.keys()) {
		const animation = getAnimation(scope, family);
		if (animation === null) return;
		if (!animation) continue;
		animations[family] = animation;
		const group = animationGroups[family];
		if (!group) continue;
		const values = effectValues(scope, group);
		if (!values) continue;
		for (const key of group.keys) {
			if (key !== group.toggle && (family !== 11 || key.endsWith('-color')))
				look[key] = values[key];
		}
	}
	if (!Object.keys(animations).length) return;
	return { id: crypto.randomUUID(), name, animations, look };
}
