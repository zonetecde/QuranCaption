import type { PropertyDefinition } from './definitions/types';

const fadeCurve = {
	value: 0,
	valueType: 'number',
	valueMin: -100,
	valueMax: 100,
	step: 1,
	icon: 'animation'
} as const;

/** Propriétés du bloc composé, communes aux sous-titres et aux textes personnalisés. */
export const textDefaults = {
	'max-height': {
		id: 'max-height',
		name: 'Height',
		description: 'Height of the text frame in logical pixels',
		value: 0,
		valueType: 'number',
		valueMin: 0,
		valueMax: 1080,
		icon: 'height'
	},
	'max-line': {
		id: 'max-line',
		name: 'Max Line',
		description: 'Limit text to a maximum number of rendered lines. Infinite = no limit.',
		value: 'Infinite',
		valueType: 'select',
		options: ['1', '2', '3', '4', 'Infinite'],
		icon: 'format_line_spacing'
	},
	'vertical-position': {
		id: 'vertical-position',
		name: 'Vertical Position',
		description: 'Change the vertical position of the text (pixels from center)',
		value: 0,
		valueType: 'number',
		valueMin: -540,
		valueMax: 540,
		icon: 'vertical_align_center'
	},
	'horizontal-position': {
		id: 'horizontal-position',
		name: 'Horizontal Position',
		description: 'Change the horizontal position of the text (pixels from center)',
		value: 0,
		valueType: 'number',
		valueMin: -960,
		valueMax: 960,
		icon: 'horizontal_rule'
	},
	width: {
		id: 'width',
		name: 'Width',
		description: 'Set width of subtitle container',
		value: 80,
		valueType: 'number',
		valueMin: 10,
		valueMax: 100,
		icon: 'width_full'
	},
	'horizontal-text-alignment': {
		id: 'horizontal-text-alignment',
		name: 'Horizontal Text Alignment',
		description: 'Set the alignment of the text',
		value: 'center',
		valueType: 'select',
		options: ['left', 'center', 'right', 'justify'],
		icon: 'format_align_center'
	},
	'vertical-text-alignment': {
		id: 'vertical-text-alignment',
		name: 'Vertical Text Alignment',
		description: 'Align text vertically when paragraph height is large',
		value: 'center',
		valueType: 'select',
		options: ['top', 'center', 'bottom'],
		icon: 'vertical_align_center'
	},
	opacity: {
		id: 'opacity',
		name: 'Text Opacity',
		description: 'Control the transparency of the text',
		value: 1,
		valueType: 'number',
		valueMin: 0,
		valueMax: 1,
		step: 0.01,
		icon: 'opacity'
	},
	scale: {
		id: 'scale',
		name: 'Scale',
		description: 'Scale the size of the subtitle',
		value: 100,
		valueType: 'number',
		valueMin: 25,
		valueMax: 300,
		icon: 'zoom_in'
	},
	rotation: {
		id: 'rotation',
		name: 'Rotation',
		description: 'Rotate the subtitle in degrees',
		value: 0,
		valueType: 'number',
		valueMin: -180,
		valueMax: 180,
		icon: 'rotate_right'
	},
	'anchor-x': {
		id: 'anchor-x',
		value: 50,
		valueType: 'number',
		valueMin: 0,
		valueMax: 100,
		step: 1,
		icon: 'animation',
		name: 'Anchor X',
		description: 'Anchor X'
	},
	'anchor-y': {
		id: 'anchor-y',
		value: 50,
		valueType: 'number',
		valueMin: 0,
		valueMax: 100,
		step: 1,
		icon: 'animation',
		name: 'Anchor Y',
		description: 'Anchor Y'
	},
	'fade-in': {
		id: 'fade-in',
		value: 250,
		valueType: 'number',
		valueMin: 0,
		valueMax: 10000,
		step: 1,
		icon: 'animation',
		name: 'Fade In',
		description: 'Fade In'
	},
	'fade-out': {
		id: 'fade-out',
		value: 250,
		valueType: 'number',
		valueMin: 0,
		valueMax: 10000,
		step: 1,
		icon: 'animation',
		name: 'Fade Out',
		description: 'Fade Out'
	},
	'fade-in-curve': {
		...fadeCurve,
		id: 'fade-in-curve',
		name: 'Fade-in curve',
		description: 'Shape of the entrance fade'
	},
	'fade-out-curve': {
		...fadeCurve,
		id: 'fade-out-curve',
		name: 'Fade-out curve',
		description: 'Shape of the exit fade'
	},
	'fit-text-to-box': {
		id: 'fit-text-to-box',
		value: false,
		valueType: 'boolean',
		icon: 'fit_screen',
		name: 'Fit text to box',
		description: 'Reduce the font size to fit the frame'
	}
} as const satisfies Record<string, PropertyDefinition>;
export type TextProperty = keyof typeof textDefaults;

/** @param {string} id Identifiant persistant. @returns {boolean} Propriété gérée par l'inspecteur. */
export function isTextProperty(id: string): id is TextProperty {
	return Object.hasOwn(textDefaults, id);
}
