import type { CategoryDefinition } from './types';
import { textDefaults } from '../textProperties';

export default {
	id: 'custom-text',
	name: 'Custom Text',
	description: 'Add a text on the video',
	icon: 'text_fields',
	styles: [
		{
			id: 'text',
			name: 'Text',
			description:
				'Text displayed on the video. Supported tags: <number>, <surah>, <verse>, <min-range>, <max-range>, <transliteration>, <translation>, <arabic>, <translation-[language-code]>, <br>.',
			value: 'Insert Text',
			valueType: 'text',
			icon: 'text_fields'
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
			id: 'custom-text-composite',
			name: 'Text Styles',
			description: 'Customize the text styles',
			valueType: 'composite',
			value: 'Click to expand',
			icon: 'auto_fix_high'
		},
		textDefaults['max-height'],
		textDefaults['max-line'],
		{ ...textDefaults['vertical-position'], value: 300 },
		textDefaults['horizontal-position'],
		{ ...textDefaults['width'], value: 100 },
		textDefaults['horizontal-text-alignment'],
		textDefaults['vertical-text-alignment'],
		{ ...textDefaults['fade-in'], value: 500 },
		{ ...textDefaults['fade-out'], value: 500 },
		textDefaults['fit-text-to-box']
	]
} as const satisfies CategoryDefinition;
