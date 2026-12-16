import type { Style, StyleName } from '$lib/classes/styles';
import {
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
	const patch = effectPatch(scope, group, values);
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
