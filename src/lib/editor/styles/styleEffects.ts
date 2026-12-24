import { layerFlags } from '$lib/services/styles/OverlayLayerService';
import type { Project } from '$lib/classes/project/Project';
import type { Style, StyleName, StylesData } from '$lib/classes/styles';
import catalog from '$lib/classes/styles/definitions/styles';
import { normalizeTimeMs } from '$lib/core/time';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
import { getProjectSession } from '../session/projectSession';
import {
	isSubtitleLayer,
	selectedTextLayers,
	textClipIds,
	textStyle
} from '../selection/textSelection.svelte';

type Value = string | number | boolean;
type Values = Partial<Record<StyleName, Value>>;
export type SavedEffect = {
	thumbnail: { arabic: string; latin: string };
	id: string;
	category: string;
	name: string;
	values: Values;
};

/** @param {string} category Catalogue category. @param {StyleName[]} keys Properties owned by this effect.
 * @param {Record<string,Value[]>} looks Preset values in property order. @returns {object} Patches including the category switch. */
function group(
	category: (typeof catalog)[number]['id'],
	keys: StyleName[],
	looks: Record<string, Value[]>
) {
	const definition = catalog.find((c) => c.id === category)!;
	if (!('headerStyle' in definition.ui)) throw new Error(category);
	const toggle = definition.ui.headerStyle;
	const presets = Object.entries(looks).map(([name, values]) => ({
		name,
		values: {
			...(toggle ? { [toggle]: true } : {}),
			...Object.fromEntries(keys.map((key, i) => [key, values[i]]))
		} as Values
	}));
	return {
		category,
		icon: definition.icon,
		toggle,
		keys: toggle ? [toggle, ...keys] : keys,
		presets
	};
}

export const effectGroups = [
	group(
		'background',
		['background-color', 'background-opacity', 'border-radius', 'background-horizontal-padding'],
		{
			smoke: ['#0d1728', 0.66, 10, 26],
			capsule: ['#09111b', 0.88, 100, 54],
			midnight: ['#102b55', 0.94, 3, 32],
			emerald: ['#07584c', 0.86, 16, 34],
			clay: ['#9f4734', 0.88, 8, 36]
		}
	),
	group('border', ['border-width', 'border-color', 'border-style', 'border-outside'], {
		gold: [3, '#f1cb85', 'solid', true],
		porcelain: [6, '#f4fcff', 'solid', true],
		stitch: [2, '#83c8ff', 'solid', true]
	}),
	group('outline', ['text-outline', 'text-outline-color'], {
		ink: [1.5, '#08101d'],
		blue: [4, '#173568'],
		carbon: [6, '#14151a']
	}),
	group(
		'line-background',
		[
			'line-background-color',
			'line-background-position',
			'line-background-height',
			'line-background-roundness'
		],
		{
			ochre: ['#bc7520', 30, 24, 20],
			lagoon: ['#066c75', 10, 72, 100],
			plum: ['#623353', 0, 100, 10]
		}
	),
	group('shadow', ['text-shadow', 'text-shadow-color', 'box-shadow', 'box-shadow-color'], {
		soft: [6, '#121826', 0, '#000000'],
		deep: [14, '#030712', 16, '#0f172a'],
		sunset: [10, '#b33f25', 0, '#000000']
	}),
	group('text-glow', ['text-glow-color', 'text-glow-blur'], {
		moon: ['#def5ff', 12],
		honey: ['#ffbe55', 22],
		aurora: ['#49ffce', 32]
	}),
	group('text-neon', ['text-neon-color', 'text-intensity'], {
		cyan: ['#00dafb', 16],
		orchid: ['#c17bff', 26],
		rose: ['#ff357b', 20]
	}),
	group('effects', ['blur', 'brightness', 'contrast'], {
		mist: [2, 112, 86],
		crisp: [0, 115, 146],
		matte: [0, 82, 76]
	}),
	group('word-by-word-highlight', ['wbw-color'], {})
];
export type EffectGroup = (typeof effectGroups)[number];
export type EffectScope = {
	project: Project;
	layer: string;
	styles?: StylesData;
	clips: number[];
	peers?: EffectScope[];
};

/** @param {EffectScope} scope Inspector selection.
 * @returns {EffectScope[]} Independent scopes, each with its own local clip IDs. */
export function effectTargets(scope: EffectScope): EffectScope[] {
	if (!scope.peers?.length) return [scope];
	const { peers, ...primary } = scope;
	return [primary, ...peers];
}

/** @param {Project} project Owning document. @param {string} layer Inspector target. @returns {EffectScope} Target shared with inspector and gestures. */
export function effectScope(project: Project, layer: string): EffectScope {
	const target = project.projectEditorState.stylesEditor.getCurrentSelection();
	const subtitle = isSubtitleLayer(project, layer);
	const inline =
		project.kind === 'speech' && (target === layer + '-quran' || target === layer + '-citation');
	const clips = textClipIds(project, layer);
	const layers = subtitle && !inline ? selectedTextLayers(project, layer) : [layer];
	const scope: EffectScope = {
		project,
		layer,
		styles: subtitle
			? project.content.videoStyle.getStylesOfTarget(inline ? target : layer)
			: undefined,
		clips
	};
	if (layers.length > 1) {
		const targets =
			!clips.length && layers.includes('arabic')
				? [
						'arabic',
						...project.content.projectTranslation.addedTranslationEditions.map((e) => e.name)
					]
				: layers;
		scope.peers = [];
		for (const other of targets) {
			if (other === layer || layerFlags(project.content, other).locked) continue;
			const ids = textClipIds(project, other);
			if (clips.length && !ids.length) continue;
			scope.peers.push({
				project,
				layer: other,
				styles: project.content.videoStyle.getStylesOfTarget(other),
				clips: ids
			});
		}
	}
	return scope;
}

/** @param {Project} project Active project. @param {string} layer Inspector layer.
 * @param {Style} style Primary property. @returns {Array} Compatible properties on the other selected layers. */
export function stylePeers(project: Project, layer: string, style: Style) {
	const id = style.id as StyleName;
	if (!isSubtitleLayer(project, layer) || selectedTextLayers(project, layer).length < 2) return [];
	return (effectScope(project, layer).peers ?? []).flatMap(({ styles, clips }) => {
		const other = styles?.findStyle(id);
		return styles && other && other.valueType === style.valueType
			? [{ styles, clips, style: other }]
			: [];
	});
}

/** @param {EffectScope} scope Layer being edited. @param {StyleName} key Catalogue key. @returns {Style|undefined} Actual editable instance. */
export function property(scope: EffectScope, key: StyleName) {
	return scope.styles ? scope.styles.findStyle(key) : textStyle(scope.project, scope.layer, key);
}

/** @param {EffectScope} scope Edited layer. @param {EffectGroup} group Supported effect.
 * @returns {boolean} Whether all selected clips and keyframes disable the effect. */
export function effectDisabled(scope: EffectScope, group: EffectGroup): boolean {
	if (scope.peers?.length)
		return effectTargets(scope).every(
			(target) => !property(target, group.toggle) || effectDisabled(target, group)
		);
	const toggle = property(scope, group.toggle)!;
	return (scope.clips.length ? scope.clips : [undefined]).every((clip) => {
		const frames = scope.styles?.getEffectiveKeyframes(group.toggle, clip) ?? toggle.keyframes;
		return frames.length
			? frames.every((f) => !f.value)
			: !(scope.styles?.getEffectiveValue(group.toggle, clip) ?? toggle.value);
	});
}

/** @param {EffectScope} scope Current selection. @param {EffectGroup} group Category. @returns {Values|undefined} Uniform values, or undefined for a mixed selection. */
export function effectValues(scope: EffectScope, group: EffectGroup): Values | undefined {
	const { styles, clips } = scope;
	const values: Values = {};
	for (const key of group.keys) {
		const style = property(scope, key);
		if (!style) return;
		const value = styles
			? styles.getEffectiveValue(key, clips[0])
			: ((style.keyframes.length
					? style.getValueAt(scope.project.projectEditorState.timeline.cursorPosition)
					: style.value) as Value);
		if (styles && clips.length > 1) {
			const frames = styles.getEffectiveKeyframes(key, clips[0]);
			if (
				clips.slice(1).some((clip) => {
					const other = styles.getEffectiveKeyframes(key, clip);
					return frames.length || other.length
						? JSON.stringify(frames) !== JSON.stringify(other)
						: styles.getEffectiveValue(key, clip) !== value;
				})
			)
				return;
		}
		values[key] = value;
	}
	return values;
}

/** @param {EffectScope} scope Selection. @param {EffectGroup} group Category. @returns {Array} Per-clip preset origins and custom settings. */
export function origins(scope: EffectScope, group: EffectGroup) {
	const global = property(scope, group.keys[0])?.quickPreset;
	return scope.clips.length
		? scope.clips.map((id) => scope.styles?.quickPresets[id]?.[group.category] ?? global)
		: [global];
}
/** @param {EffectScope} scope Selection. @param {EffectGroup} group Family. @param {Values} values Preset. @returns {boolean} Compare whole curves independently of playback. */
export function matchesEffect(scope: EffectScope, group: EffectGroup, values: Values): boolean {
	if (scope.peers?.length)
		return effectTargets(scope).every(
			(target) => !availableEffects(target).includes(group) || matchesEffect(target, group, values)
		);
	return (scope.clips.length ? scope.clips : [undefined]).every((clip) =>
		group.keys.every((key) => {
			const expected = values[key];
			if (expected === undefined || key === group.toggle) return true;
			const style = property(scope, key)!;
			const keys = scope.styles?.getEffectiveKeyframes(key, clip) ?? style.keyframes;
			return keys.length
				? keys.every((frame) => frame.value === expected)
				: (clip === undefined ? style.value : scope.styles?.getEffectiveValue(key, clip)) ===
						expected;
		})
	);
}

/** @param {EffectScope} scope Current selection. @returns {EffectGroup[]} Effects supported by the native layer. */
export function availableEffects(scope: EffectScope) {
	return effectGroups.filter((g) =>
		scope.styles && scope.styles.target !== scope.layer
			? ['text-neon', 'text-glow', 'effects'].includes(g.category)
			: g.keys.every((k) => property(scope, k))
	);
}

/** @param {EffectScope} scope Active selection. @param {EffectGroup} group Owning category.
 * @param {Values} values Preset values. @returns {Map<Style,Value>} Resolved patch limited to owned properties. */
export function effectPatch(scope: EffectScope, group: EffectGroup, values: Values) {
	const patch = new Map<Style, Value>();
	for (const key of group.keys) {
		const style = property(scope, key);
		const value = values[key];
		if (style && value !== undefined) patch.set(style, value);
	}
	return patch;
}

/** @param {EffectScope} scope Active selection. @param {EffectGroup} group Owning category.
 * @param {Values} values Preset values. @param {string} id Preset identity. @param {boolean} restore Reset all existing keys. @param {{values:Values}[]} [presets] Check each clip before replacing its custom settings. @returns {void} One undo step for all clips and fields. */
export function applyEffect(
	scope: EffectScope,
	group: EffectGroup,
	values: Values,
	id: string,
	restore = false,
	presets?: { values: Values }[]
): void {
	if (layerFlags(scope.project.content, scope.layer).locked) return;
	if (scope.peers?.length) {
		getProjectSession(scope.project).history.track('apply style effect', () => {
			for (const target of effectTargets(scope))
				if (availableEffects(target).includes(group))
					applyEffect(target, group, values, id, restore, presets);
		});
		return;
	}
	const { project, styles, clips } = scope;
	const time = Math.max(0, normalizeTimeMs(project.projectEditorState.timeline.cursorPosition));
	getProjectSession(project).history.track('apply style effect', () => {
		const previous = origins(scope, group);
		for (const [index, clip] of (clips.length ? clips : [undefined]).entries()) {
			const one = clip === undefined ? scope : { ...scope, clips: [clip] };
			const old = previous[index];
			const returning = id === 'custom';
			if (returning && !old?.custom) continue;
			const custom =
				presets && !presets.some((item) => matchesEffect(one, group, item.values))
					? { id: old?.id ?? '', values: effectValues(one, group)! }
					: old?.custom;
			const selection = { id: returning ? custom!.id : id, custom };
			if (styles && clip !== undefined) {
				styles.quickPresets[clip] ??= {};
				styles.quickPresets[clip][group.category] = selection;
			} else property(scope, group.keys[0])!.quickPreset = selection;
			const next = returning ? { ...custom!.values, [group.toggle]: true } : values;
			for (const [style, value] of effectPatch(one, group, next)) {
				if (restore) {
					const key = style.id as StyleName;
					if (styles && clip !== undefined) {
						for (const frame of styles.overrideKeyframes[clip]?.[key] ?? []) frame.value = value;
					} else for (const frame of style.keyframes) frame.value = value;
				}
				applyStyleMutation({
					videoStyle: project.content.videoStyle,
					style,
					target: styles?.target,
					clipIds: one.clips,
					time: restore ? undefined : time,
					value,
					applyBaseValue: (next) => (style.value = next)
				});
			}
		}
	});
}
