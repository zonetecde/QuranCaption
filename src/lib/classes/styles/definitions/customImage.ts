import type { CategoryDefinition } from './types';

export default {
	id: 'custom-image',
	name: 'Custom Image',
	description: 'Add an image on the video',
	icon: 'image',
	styles: [
		{
			id: 'filepath',
			name: 'File Path',
			description: 'Path to the image file',
			value: '',
			valueType: 'file',
			icon: 'text_fields'
		},
		{
			id: 'scale',
			name: 'Scale',
			description: 'Change the scale of the image',
			valueType: 'number',
			value: 1,
			valueMin: 0.05,
			valueMax: 4,
			step: 0.05,
			icon: 'zoom_in'
		},
		{
			id: 'vertical-position',
			name: 'Vertical Position',
			description: 'Change the vertical position of the image (pixels from center)',
			value: 300,
			valueType: 'number',
			valueMin: -540,
			valueMax: 540,
			icon: 'vertical_align_center'
		},
		{
			id: 'horizontal-position',
			name: 'Horizontal Position',
			description: 'Change the horizontal position of the image (pixels from center)',
			value: 0,
			valueType: 'number',
			valueMin: -960,
			valueMax: 960,
			icon: 'horizontal_rule'
		},
		{
			id: 'always-show',
			name: 'Always Show',
			description: 'Always show the text (ignore timing)',
			value: true,
			valueType: 'boolean',
			icon: 'visibility'
		},
		{
			id: 'time-ranges',
			name: 'Time Ranges',
			description: 'Configure multiple appearance ranges',
			value: [
				{
					startTime: 0,
					endTime: 10000
				}
			],
			valueType: 'time-ranges',
			icon: 'access_time'
		},
		{
			id: 'time-appearance',
			name: 'Time Appearance',
			description: 'Change the time where the text appears',
			value: 0,
			valueType: 'time',
			icon: 'access_time'
		},
		{
			id: 'time-disappearance',
			name: 'Time Disappearance',
			description: 'Change the time where the text disappears',
			value: 10000,
			valueType: 'time',
			icon: 'access_time'
		},
		{
			id: 'above-overlay',
			name: 'Above Overlay',
			description: 'Make the image appear above/below the background overlay',
			value: true,
			valueType: 'boolean',
			icon: 'layers'
		},
		{
			id: 'opacity',
			name: 'Opacity',
			description: 'Change the opacity of the image',
			valueType: 'number',
			value: 1,
			valueMin: 0,
			valueMax: 1,
			step: 0.05,
			icon: 'opacity'
		}
	]
} as const satisfies CategoryDefinition;
