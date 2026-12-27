import type { TimedOverlayRange } from '$lib/services/styles/TimedOverlayRanges';
import type { Style } from './Style.svelte.js';
import type { StyleCategoryName, StyleName } from './styleNames.js';

export type * from './styleNames.js';

export type DimensionValue = {
	width: number;
	height: number;
};

export type StyleValueType =
	| 'animation'
	| 'color'
	| 'number'
	| 'select'
	| 'brackets-font'
	| 'boolean'
	| 'text'
	| 'dimension'
	| 'composite'
	| 'reciter'
	| 'file'
	| 'ayah-image'
	| 'time-ranges';

export type StyleOverrideValue = string | number | boolean | TimedOverlayRange[];

export type StyleKeyframe = import('$lib/core/keyframes').Keyframe<Style['value']>;

export type StyleEditorPanelMetadata = {
	id: string;
	icon: string;
	label: string;
	order: number;
	categoryOrder: number;
	categoryNavigation?: boolean;
};

export type StyleEditorGroupMetadata = {
	id: string;
	styleIds: string[];
	shared?: boolean;
};

export type StyleCategoryUiMetadata = {
	panel: StyleEditorPanelMetadata;
	groups?: StyleEditorGroupMetadata[];
	headerStyle?: string;
};

export type ClipStyleOverrides = {
	[clipId: number]: {
		[target: string]: {
			[categoryId in StyleCategoryName]?: {
				[styleId in StyleName]?: StyleOverrideValue;
			};
		};
	};
};

export const presetGroups = [
	'source',
	'translations',
	'effects',
	'animations',
	'words',
	'layout',
	'elements',
	'layers',
	'screen'
] as const;
export type PresetGroup = (typeof presetGroups)[number];

/** @param {string} target Cible. @param {string} category Catégorie du catalogue.
 * @param {string} id Propriété, dont les animations déclarées dans la catégorie de position.
 * @returns {PresetGroup} Groupe éditable. */
export function presetGroup(target: string, category: string, id: string): PresetGroup {
	if (id === 'animation-11') return 'words';
	if (id.startsWith('animation-')) return 'animations';
	if (target === 'global')
		return category === 'general'
			? 'layout'
			: ['overlay', 'video-frame'].includes(category)
				? 'effects'
				: 'elements';
	if (category === 'animation') return 'animations';
	if (category === 'word-by-word-highlight') return 'words';
	if (category === 'positioning') return 'layout';
	if (!['general', 'text'].includes(category)) return 'effects';
	return /^arabic(?:-quran|-citation)?$/.test(target) ? 'source' : 'translations';
}

export type PresetProduct = 'quran-caption-v4' | 'minbar-caption-v4';
export type PresetTranslation = { name: string; language: string; label: string; rtl: boolean };
export interface VideoStyleFileData {
	camera?: import('$lib/core/cameraMotion').CameraPreset;
	product: PresetProduct;
	key: string;
	duration: number;
	groups: PresetGroup[];
	translations: PresetTranslation[];
	resources: string[];
	sourceProjectId?: number;
	imageClips?: Array<Record<string, unknown>>;
	screenEffects?: Record<string, import('$lib/core/screenEffects').ScreenEffect>;
	overlayLayerOrder?: string[];
	textVisibility?: Record<string, boolean>;
	videoStyle: Record<string, unknown>;
	customClips: Array<Record<string, unknown>>;
}
