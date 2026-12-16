import type { CategoryDefinition } from './types';
import { textDefaults } from '../textProperties';

export default {
	id: 'custom-text',
	name: 'Custom Text',
	description: 'Add a text on the video',
	icon: 'text_fields',
	ui: {
		panel: { id: 'essentials', icon: 'text_fields', label: 'text', order: 0, categoryOrder: 0 }
	},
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
		textDefaults['fit-text-to-box']
	]
} as const satisfies CategoryDefinition;
