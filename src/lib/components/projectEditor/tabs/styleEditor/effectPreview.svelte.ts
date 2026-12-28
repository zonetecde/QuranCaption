import { arabicFontSettings } from '$lib/services/styles/StyleMutationService';
import { cameraConflicts, cameraPatch } from '$lib/services/styles/OverlayLayerService';
import { animationKeys, type Animation } from '$lib/classes/styles/definitions/animations';
import {
	combinationPatch,
	combinationTargets,
	combinationScreen,
	defaultAnimation,
	type Combination
} from '$lib/editor/styles/animations';
import type { Style, StyleName } from '$lib/classes/styles';
import {
	property,
	effectTargets,
	availableEffects,
	origins,
	effectPatch,
	type EffectScope,
	type EffectGroup,
	type SavedEffect
} from '$lib/editor/styles/styleEffects';

export const effectPreview = $state<{
	value?: ((style: Style, clip?: number) => string | number | boolean | undefined) & {
		screen?: Combination['screen'];
		camera?: Combination['camera'];
	};
}>(import.meta.hot?.data.effectPreview ?? {});

// A hot-reloaded card must still update the mounted video preview.
if (import.meta.hot) import.meta.hot.data.effectPreview = effectPreview;

/** @param {EffectScope} scope Inspector selection. @param {EffectGroup} group Style category.
 * @param {boolean} recall Whether the custom card restores saved values for each clip.
 * @returns {void} Preview the custom appearance without changing the saved preset. */
export function previewCustom(scope: EffectScope, group: EffectGroup, recall: boolean): void {
	if (scope.peers?.length) {
		const previews = effectTargets(scope)
			.filter((target) => availableEffects(target).includes(group))
			.map((target) => {
				previewCustom(target, group, recall);
				return effectPreview.value!;
			});
		effectPreview.value = combinePreviews(previews);
		return;
	}
	const patches = origins(scope, group).map((source) =>
		effectPatch(scope, group, {
			...(recall && source?.custom?.values),
			[group.toggle]: true
		})
	);
	if (patches.length === 1) {
		effectPreview.value = previewPatch(scope, patches[0]);
		return;
	}
	effectPreview.value = (style, clip) =>
		clip === undefined ? undefined : patches[scope.clips.indexOf(clip)]?.get(style);
}

/** @param {EffectScope} scope Inspector selection. @param {EffectGroup} group Hovered family.
 * @param {SavedEffect['values']} values Temporary values. @returns {void} Overrides only the properties that applying the preset would change. */
export function previewEffect(
	scope: EffectScope,
	group: EffectGroup,
	values: SavedEffect['values']
): void {
	effectPreview.value = combinePreviews(
		effectTargets(scope).flatMap((target) => {
			if (group.category !== 'line-background' || target.clips.length < 2)
				return previewPatch(target, effectPatch(target, group, values));
			return target.clips.map((clip) => {
				const one = { ...target, clips: [clip] };
				return previewPatch(one, effectPatch(one, group, values));
			});
		})
	);
}

/** @param {EffectScope} scope Target. @param {number} family Native slot. @param {Animation} [animation] Candidate, omitted to preview removal.
 * @returns {void} Preview on the native scene without modifying the project. */
export function previewAnimation(scope: EffectScope, family: number, animation?: Animation): void {
	if (!animation) {
		effectPreview.value = combinePreviews(
			effectTargets(scope).flatMap((target) => {
				const slot = property(target, animationKeys[family]);
				return slot ? [previewPatch(target, new Map([[slot, '']]))] : [];
			})
		);
		return;
	}
	previewCombination(scope, { animations: { [family]: animation }, look: {} }, true);
	if (family < 2 || family === 13) return;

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

/** @param {Function[]} previews Patches bound to independent layers.
 * @returns {Function} First patch owning the requested style and occurrence. */
export function combinePreviews(
	previews: NonNullable<typeof effectPreview.value>[]
): NonNullable<typeof effectPreview.value> {
	return (style, clip) => {
		for (const preview of previews) {
			const value = preview(style, clip);
			if (value !== undefined) return value;
		}
	};
}

/** @param {EffectScope} scope Target. @param {Combination} combo Candidate. @param {boolean} full Include appearance.
 * @returns {void} Resolve the same style switch and animation changes as the editor command. */
export function previewCombination(scope: EffectScope, combo: Combination, full: boolean): void {
	const content = scope.project.content;
	const motions = combo.camera?.cameraMotion;
	const existing =
		combo.camera?.append && motions?.length === 1 && content.cameraMotion.includes(motions[0]);
	if (!existing && combo.camera && cameraConflicts(content, combo.camera).length) {
		effectPreview.value = undefined;
		return;
	}
	const previews = combinationTargets(scope, combo).map(({ scope: target, combo: motion }) =>
		previewMotion(target, motion, full)
	);
	effectPreview.value = Object.assign(combinePreviews(previews), {
		screen: combinationScreen(scope, combo, full),
		// Only the selected copy gets a preview clock. Its original slot stays in the same order.
		camera: existing
			? { cameraMotion: content.cameraMotion.map((m) => (m === motions[0] ? { ...m } : m)) }
			: combo.camera && cameraPatch(content, combo.camera)
	});
}

/** @param {EffectScope} scope Layer being previewed. @param {Combination} combo Layer motion.
 * @param {boolean} full Include appearance. @returns {NonNullable<typeof effectPreview.value>} Temporary style lookup. */
function previewMotion(
	scope: EffectScope,
	combo: Combination,
	full: boolean
): NonNullable<typeof effectPreview.value> {
	const patch = new Map<Style, string | number | boolean>();
	for (const [key, value] of Object.entries(combinationPatch(scope, combo, full))) {
		const style = property(scope, key as StyleName);
		if (style) patch.set(style, value);
	}
	const preview = previewPatch(scope, patch);
	if (!full && combo.animations[11] && scope.clips.length > 1) {
		const slot = property(scope, animationKeys[11]);
		const values = new Map(
			scope.clips.map((clip) => [
				clip,
				combinationPatch({ ...scope, clips: [clip] }, combo, false)['animation-11']
			])
		);
		return (style, clip) =>
			style === slot && clip !== undefined ? values.get(clip) : preview(style, clip);
	}
	return preview;
}

type PreviewScope = Pick<EffectScope, 'styles' | 'clips'>;

/** @param {PreviewScope & {style: Style}} scope Font control and affected clips.
 * @param {string} font Hovered family.
 * @returns {NonNullable<typeof effectPreview.value>} Font and matching script for the same clips. */
export function previewFontFamily(scope: PreviewScope & { style: Style }, font: string) {
	const { style, styles, clips } = scope;
	const patch = new Map([[style, font]]);
	if (styles?.target === 'arabic' || styles?.target === 'arabic-quran') {
		const { mushaf, riwayah } = arabicFontSettings(styles, font);
		const script = styles.findStyle('mushaf-style');
		const reading = styles.findStyle('riwayah');
		// Local font choices only switch scripts between Lifta and QPC.
		if (script && mushaf && (!clips.length || ['Lifta Black', 'QPC1', 'QPC2'].includes(font)))
			patch.set(script, mushaf);
		if (reading && riwayah && !clips.length) patch.set(reading, riwayah);
	}
	const preview = previewPatch(scope, patch);
	if (patch.size === 1) return preview;
	return (item: Style, clip?: number) =>
		patch.has(item) && preview(style, clip) !== undefined ? preview(item, clip) : undefined;
}

/** @param {PreviewScope} scope Target. @param {Map<Style,string|number|boolean>} patch Temporary settings.
 * @returns {NonNullable<typeof effectPreview.value>} Respect local overrides and selected clips. */
function previewPatch(
	scope: PreviewScope,
	patch: Map<Style, string | number | boolean>
): NonNullable<typeof effectPreview.value> {
	const { clips, styles } = scope;
	return (style, clip) => {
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
