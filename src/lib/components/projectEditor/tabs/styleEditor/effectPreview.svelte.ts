import { animationKeys, type Animation } from '$lib/classes/styles/definitions/animations';
import {
	combinationPatch,
	defaultAnimation,
	type Combination
} from '$lib/editor/styles/animations';
import type { Style, StyleName } from '$lib/classes/styles';
import {
	property,
	effectPatch,
	type EffectScope,
	type EffectGroup,
	type SavedEffect
} from '$lib/editor/styles/styleEffects';

export const effectPreview = $state<{
	value?: (style: Style, clip?: number) => string | number | boolean | undefined;
}>({});

/** @param {EffectScope} scope Inspector selection. @param {EffectGroup} group Hovered family.
 * @param {SavedEffect['values']} values Temporary values. @returns {void} Overrides only the properties that applying the preset would change. */
export function previewEffect(
	scope: EffectScope,
	group: EffectGroup,
	values: SavedEffect['values']
): void {
	previewPatch(scope, effectPatch(scope, group, values));
}

/** @param {EffectScope} scope Target. @param {number} family Native slot. @param {Animation} [animation] Candidate, omitted to preview removal.
 * @returns {void} Preview on the native scene without modifying the project. */
export function previewAnimation(scope: EffectScope, family: number, animation?: Animation): void {
	if (!animation) {
		const slot = property(scope, animationKeys[family]);
		if (slot) previewPatch(scope, new Map([[slot, '']]));
		return;
	}
	previewCombination(scope, { animations: { [family]: animation }, look: {} }, false);
	if (family < 2) return;

	// Suppress both transitions only on clips receiving the hovered loop or effect.
	const preview = effectPreview.value!;
	const hovered = property(scope, animationKeys[family]);
	const enter = property(scope, animationKeys[0]);
	const exit = property(scope, animationKeys[1]);
	const cut = JSON.stringify(defaultAnimation(0, 'cut'));
	effectPreview.value = (style, clip) =>
		(style === enter || style === exit) && hovered && preview(hovered, clip) !== undefined
			? cut
			: preview(style, clip);
}

/** @param {EffectScope} scope Target. @param {Combination} combo Candidate. @param {boolean} full Include appearance.
 * @returns {void} Resolve the same style switch and animation changes as the editor command. */
export function previewCombination(scope: EffectScope, combo: Combination, full: boolean): void {
	const patch = new Map<Style, string | number | boolean>();
	for (const [key, value] of Object.entries(combinationPatch(scope, combo, full))) {
		const style = property(scope, key as StyleName);
		if (style) patch.set(style, value);
	}
	previewPatch(scope, patch);
}

/** @param {EffectScope} scope Target. @param {Map<Style,string|number|boolean>} patch Temporary settings.
 * @returns {void} Respect local overrides and selected clips. */
function previewPatch(scope: EffectScope, patch: Map<Style, string | number | boolean>): void {
	const { clips, styles } = scope;
	effectPreview.value = (style, clip) => {
		if (!patch.has(style)) return;
		const key = style.id as StyleName;
		if (clips.length) {
			if (clip === undefined || !clips.includes(clip)) return;
		} else if (
			clip !== undefined &&
			(styles?.overrides[clip]?.[key] !== undefined ||
				styles?.overrideKeyframes[clip]?.[key]?.length)
		)
			return;
		return patch.get(style);
	};
}
