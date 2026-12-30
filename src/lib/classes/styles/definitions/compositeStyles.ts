import { animationProperties } from './animations';
import type { PropertyDefinition } from './types';
import { textDefaults } from '../textProperties';

export const verseNumberNumerals = {
	id: 'verse-number-numeral-system',
	name: 'Verse Number Numerals',
	description: 'Choose the digits used for verse numbers.',
	value: 'Western Arabic',
	valueType: 'select',
	options: ['Western Arabic', 'Arabic-Indic', 'Persian', 'Urdu', 'Bengali', 'Hindi'],
	icon: 'pin'
} as const satisfies PropertyDefinition;

export const textColor = {
	id: 'text-color',
	name: 'Color',
	description: 'Change the color of the text',
	value: '#ffffff',
	valueType: 'color',
	icon: 'palette'
} as const;

export const customTextStyles = [
	textDefaults['opacity'],
	{
		id: 'font-family',
		name: 'Font',
		description: 'Select the font family for the text',
		value: 'Candara',
		valueType: 'select',
		options: [],
		icon: 'font_download'
	},
	{
		id: 'font-size',
		name: 'Font Size',
		description: 'Adjust the size of the text',
		value: 60,
		valueType: 'number',
		valueMin: 4,
		valueMax: 200,
		icon: 'format_size'
	},
	textDefaults['rotation'],
	textColor,
	{
		id: 'text-transform',
		name: 'Text Transform',
		description: 'Control the capitalization of the text',
		value: 'none',
		valueType: 'select',
		options: ['none', 'capitalize', 'uppercase', 'lowercase'],
		icon: 'text_fields'
	},
	{
		id: 'font-weight',
		name: 'Font Weight',
		description: 'Set the thickness of the font',
		value: 'normal',
		valueType: 'select',
		options: ['normal', 'bold', 'lighter', 'bolder'],
		icon: 'format_bold'
	},
	{
		id: 'custom-text-direction',
		name: 'Text Direction',
		description: 'Detect the reading direction from the text or choose it manually.',
		value: 'auto',
		valueType: 'select',
		options: ['auto', 'ltr', 'rtl'],
		icon: 'format_textdirection_r_to_l'
	},
	{
		id: 'enable-italic',
		name: 'Enable Italic',
		description: 'Enable italic styling for the text',
		value: false,
		valueType: 'boolean',
		icon: 'format_italic'
	},
	{
		id: 'custom-css',
		name: 'Custom CSS',
		description: 'Write any custom CSS for custom text. Use !important if needed.',
		value: '',
		valueType: 'text',
		icon: 'code'
	},
	{
		id: 'outline-enable',
		name: 'Outline',
		description: 'Enable or disable text outline',
		value: false,
		valueType: 'boolean',
		icon: 'toggle_on'
	},
	{
		id: 'text-outline',
		name: 'Outline Thickness',
		description: 'Set the width of the text outline',
		value: 4,
		valueType: 'number',
		valueMin: 0,
		valueMax: 20,
		step: 0.01,
		icon: 'line_weight'
	},
	{
		id: 'text-outline-color',
		name: 'Outline Colour',
		description: 'Set the color of the text outline',
		value: '#000000',
		valueType: 'color',
		icon: 'palette'
	},
	{
		id: 'text-glow-enable',
		name: 'Enable Glow',
		description: 'Enable or disable text glow',
		value: false,
		valueType: 'boolean',
		icon: 'toggle_on'
	},
	{
		id: 'text-glow-color',
		name: 'Glow Color',
		description: 'Set the color of the text glow',
		value: '#ffffff',
		valueType: 'color',
		icon: 'palette'
	},
	{
		id: 'text-glow-blur',
		name: 'Glow Blur',
		description: 'Set the blur radius of the text glow',
		value: 10,
		valueType: 'number',
		valueMin: 0,
		valueMax: 50,
		icon: 'blur_on'
	},
	textDefaults['scale'],
	textDefaults['anchor-x'],
	textDefaults['anchor-y'],
	...animationProperties
] as const satisfies PropertyDefinition[];

export default customTextStyles.filter((style) => style.id !== 'custom-text-direction');
