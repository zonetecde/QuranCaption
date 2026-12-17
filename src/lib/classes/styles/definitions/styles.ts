import { animationProperties } from './animations';
import type { CategoryDefinition } from './types';
import { textDefaults } from '../textProperties';

export default [
	{
		id: 'general',
		name: 'General',
		description: 'General styling options for subtitles',
		icon: 'settings',
		ui: {
			panel: {
				id: 'essentials',
				icon: 'text_fields',
				label: 'text',
				order: 0,
				categoryOrder: 0
			},
			groups: [
				{
					id: 'basics',
					styleIds: [
						'show-subtitles',
						'riwayah',
						'mushaf-style',
						'basmala-style',
						'basmala-scale',
						'istiadha-style',
						'istiadha-scale',
						'text-direction',
						'salawat-as-symbol',
						'text-orientation'
					]
				},
				{
					id: 'verseNumber',
					styleIds: [
						'show-verse-number',
						'verse-number-color',
						'verse-number-new-line',
						'verse-number-format',
						'verse-number-position',
						'verse-number-numeral-system'
					]
				},
				{
					id: 'decorations',
					styleIds: ['show-decorative-brackets', 'decorative-brackets-font-family']
				}
			]
		},
		styles: [
			{
				id: 'show-subtitles',
				name: 'Show Subtitles',
				description: 'Toggle the visibility of subtitles',
				value: true,
				valueType: 'boolean',
				icon: 'visibility'
			},
			{
				id: 'show-verse-number',
				name: 'Show Verse Number',
				description: 'Toggle the visibility of verse numbers',
				value: true,
				valueType: 'boolean',
				icon: '123'
			},
			{
				id: 'verse-number-new-line',
				name: 'Verse Number on New Line',
				description: 'Always place the verse number on a new line',
				value: false,
				valueType: 'boolean',
				icon: 'keyboard_return'
			},
			{
				id: 'salawat-as-symbol',
				name: 'Display salawat as ﷺ',
				description:
					'Display complete Arabic prayers on the Prophet as ﷺ without changing the source text or word timings.',
				value: false,
				valueType: 'boolean',
				icon: 'text_format'
			},
			{
				id: 'text-orientation',
				name: 'Orientation',
				description: 'Choose left-to-right (LTR) or right-to-left (RTL) subtitle text.',
				value: 'rtl',
				valueType: 'select',
				options: ['ltr', 'rtl'],
				icon: 'format_textdirection_r_to_l'
			},
			{
				id: 'text-direction',
				name: 'Right-to-Left',
				description: 'Set the text direction to Right-to-Left',
				value: false,
				valueType: 'boolean',
				icon: 'format_align_right'
			},
			{
				id: 'show-decorative-brackets',
				name: 'Decorative Brackets',
				description: 'Wrap Arabic subtitle text with decorative brackets',
				value: false,
				valueType: 'boolean',
				icon: 'format_quote'
			},
			{
				id: 'decorative-brackets-font-family',
				name: 'Decorative Brackets Style',
				description:
					'Choose the glyph pair used for decorative brackets (opening first, closing second). Uses QPC2BSML font.',
				value: 'LM',
				valueType: 'brackets-font',
				options: ['LM', 'NO', 'PQ', 'RS', 'TU', 'VW', 'XY', 'Z:', '()'],
				icon: 'font_download'
			},
			{
				id: 'riwayah',
				name: 'Riwayah',
				description: 'Choose the Quran recitation used for Arabic subtitles.',
				value: 'Hafs',
				valueType: 'select',
				options: ['Hafs', 'Warsh', 'Qaloon', 'Shouba', 'Doori', 'Soosi', 'Bazzi', 'Qumbul'],
				icon: 'menu_book'
			},
			{
				id: 'mushaf-style',
				name: 'Mushaf',
				description: 'Choose the Arabic script source for Quran subtitles.',
				value: 'Uthmani',
				valueType: 'select',
				options: ['Uthmani', 'Indopak', 'Tajweed', 'Minimal Quran'],
				icon: 'menu_book'
			},
			{
				id: 'basmala-style',
				name: 'Basmala Style',
				description: 'Use the current Arabic font or choose one of 122 calligraphic basmalas.',
				value: 'current-font',
				valueType: 'select',
				options: [
					'current-font',
					'1',
					'2',
					'3',
					'4',
					'5',
					'6',
					'7',
					'8',
					'9',
					'10',
					'11',
					'12',
					'13',
					'14',
					'15',
					'16',
					'17',
					'18',
					'19',
					'20',
					'21',
					'22',
					'23',
					'24',
					'25',
					'26',
					'27',
					'28',
					'29',
					'30',
					'31',
					'32',
					'33',
					'34',
					'35',
					'36',
					'37',
					'38',
					'39',
					'40',
					'41',
					'42',
					'43',
					'44',
					'45',
					'46',
					'47',
					'48',
					'49',
					'50',
					'51',
					'52',
					'53',
					'54',
					'55',
					'56',
					'57',
					'58',
					'59',
					'60',
					'61',
					'62',
					'63',
					'64',
					'65',
					'66',
					'67',
					'68',
					'69',
					'70',
					'71',
					'72',
					'73',
					'74',
					'75',
					'76',
					'77',
					'78',
					'79',
					'80',
					'81',
					'82',
					'83',
					'84',
					'85',
					'86',
					'87',
					'88',
					'89',
					'90',
					'91',
					'92',
					'93',
					'94',
					'95',
					'96',
					'97',
					'98',
					'99',
					'100',
					'101',
					'102',
					'103',
					'104',
					'105',
					'106',
					'107',
					'108',
					'109',
					'110',
					'111',
					'112',
					'113',
					'114',
					'115',
					'116',
					'117',
					'118',
					'119',
					'120',
					'121',
					'122'
				],
				icon: 'auto_awesome'
			},
			{
				id: 'basmala-scale',
				name: 'Basmala Scale',
				description: 'Scale calligraphic predefined basmalas independently from other subtitles.',
				value: 100,
				valueType: 'number',
				valueMin: 75,
				valueMax: 400,
				step: 1,
				icon: 'zoom_in'
			},
			{
				id: 'istiadha-style',
				name: 'Istiadha Style',
				description: 'Use the current Arabic font or choose one of 16 calligraphic istiʿādhas.',
				value: 'current-font',
				valueType: 'select',
				options: [
					'current-font',
					'1',
					'2',
					'3',
					'4',
					'5',
					'6',
					'7',
					'8',
					'9',
					'10',
					'11',
					'12',
					'13',
					'14',
					'15',
					'16'
				],
				icon: 'auto_awesome'
			},
			{
				id: 'istiadha-scale',
				name: 'Istiadha Scale',
				description: 'Scale calligraphic predefined istiʿādhas independently from other subtitles.',
				value: 100,
				valueType: 'number',
				valueMin: 75,
				valueMax: 400,
				step: 1,
				icon: 'zoom_in'
			},
			{
				id: 'verse-number-format',
				name: 'Verse Number Format',
				description: 'Change the format of verse numbers. Supported tags: <number>, <br>.',
				value: '<number>. ',
				valueType: 'text',
				icon: 'text_format'
			},
			{
				id: 'verse-number-position',
				name: 'Verse Number Position',
				description: 'Set the position of verse numbers',
				value: 'before',
				valueType: 'select',
				options: ['before', 'after'],
				icon: '123'
			},
			{
				id: 'verse-number-numeral-system',
				name: 'Verse Number Numerals',
				description: 'Choose how verse number digits are written in translations.',
				value: 'Western Arabic',
				valueType: 'select',
				options: ['Western Arabic', 'Arabic-Indic', 'Persian', 'Urdu', 'Bengali', 'Hindi'],
				icon: 'pin'
			}
		]
	},
	{
		id: 'text',
		name: 'Text Styling',
		description: 'Control the appearance and formatting of subtitle text',
		icon: 'text_fields',
		ui: {
			layerControl: true,
			panel: {
				id: 'essentials',
				icon: 'text_fields',
				label: 'text',
				order: 0,
				categoryOrder: 1
			},
			groups: [
				{
					id: 'typography',
					styleIds: ['font-family', 'font-size', 'font-weight', 'enable-italic', 'text-transform']
				},
				{
					id: 'colors',
					styleIds: ['text-color', 'opacity']
				},
				{
					id: 'spacing',
					styleIds: [
						'letter-spacing',
						'word-spacing',
						'line-height',
						'max-height',
						'max-line',
						'vertical-text-alignment'
					],
					shared: true
				}
			]
		},
		styles: [
			{
				id: 'text-color',
				name: 'Text Color',
				description: 'Change the color of the text',
				value: '#ffffff',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'verse-number-color',
				name: 'Verse Number Color',
				description: 'Change the color of the verse number',
				value: '#ffffff',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'font-size',
				name: 'Font Size',
				description: 'Adjust the size of the text',
				value: 60,
				valueType: 'number',
				valueMin: 16,
				valueMax: 200,
				icon: 'format_size'
			},
			{
				id: 'font-family',
				name: 'Font Family',
				description: 'Select the font family for the text',
				value: 'Candara',
				valueType: 'select',
				options: [],
				icon: 'font_download'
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
				id: 'enable-italic',
				name: 'Enable Italic',
				description: 'Enable italic styling for the text',
				value: false,
				valueType: 'boolean',
				icon: 'format_italic'
			},
			{
				id: 'text-transform',
				name: 'Text Transform',
				description: 'Transform the case of the text',
				value: 'none',
				valueType: 'select',
				options: ['none', 'uppercase', 'lowercase', 'capitalize'],
				icon: 'text_format'
			},
			{
				id: 'letter-spacing',
				name: 'Letter Spacing',
				description: 'Adjust spacing between characters',
				value: 0,
				valueType: 'number',
				valueMin: -30,
				valueMax: 20,
				icon: 'horizontal_distribute'
			},
			{
				id: 'word-spacing',
				name: 'Word Spacing',
				description: 'Adjust spacing between words',
				value: 0,
				valueType: 'number',
				valueMin: -30,
				valueMax: 60,
				icon: 'horizontal_distribute'
			},
			{
				id: 'line-height',
				name: 'Line Height',
				description: 'Adjust spacing between lines',
				value: 1.2,
				valueType: 'number',
				valueMin: 0.8,
				valueMax: 3,
				step: 0.1,
				icon: 'format_line_spacing'
			},
			textDefaults['max-height'],
			textDefaults['max-line']
		]
	},
	{
		id: 'word-by-word-highlight',
		name: 'WBW Effect',
		description: 'Apply timed word-by-word effects when WBW timestamps are available',
		icon: 'lyrics',
		ui: {
			headerStyle: 'wbw-enable',
			panel: {
				id: 'word-by-word',
				icon: 'format_paint',
				label: 'word-by-word-highlight',
				order: 4,
				categoryOrder: 0
			},
			groups: [
				{
					id: 'basics',
					styleIds: [
						'wbw-show-current-word-only',
						'wbw-reveal-on-recitation',
						'wbw-always-show-verse-number',
						'wbw-reveal-specific-word-style',
						'wbw-keep-specific-word-style',
						'wbw-persist-color'
					]
				},
				{
					id: 'colors',
					styleIds: ['enable-wbw-highlight', 'wbw-color']
				},
				{
					id: 'decorations',
					styleIds: [
						'enable-wbw-underline',
						'wbw-underline-thickness',
						'enable-wbw-glow',
						'wbw-glow-color',
						'wbw-glow-blur',
						'enable-wbw-background',
						'wbw-bg-color',
						'enable-wbw-line-background',
						'wbw-line-background-color',
						'wbw-line-background-position',
						'wbw-line-background-height',
						'wbw-line-background-padding',
						'enable-wbw-current-word-opacity',
						'wbw-current-word-opacity'
					]
				},
				{
					id: 'advanced',
					styleIds: ['wbw-current-word-custom-css']
				}
			]
		},
		styles: [
			{
				id: 'wbw-enable',
				name: 'Word by Word',
				description: 'Enable Word by Word',
				value: false,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'wbw-show-current-word-only',
				name: 'Show current word only',
				description: 'Show only the word currently being recited',
				value: false,
				valueType: 'boolean',
				icon: 'filter_1'
			},
			{
				id: 'enable-wbw-highlight',
				name: 'Enable wbw highlight',
				description: 'Enable or disable timed word-by-word highlighting',
				value: false,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'wbw-color',
				name: 'Word-by-word color',
				description: 'Color applied to highlighted words',
				value: '#facc15',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'wbw-persist-color',
				name: 'Persist WBW effect',
				description: 'Keep the active WBW effect on previously recited words',
				value: false,
				valueType: 'boolean',
				icon: 'format_color_fill'
			},
			{
				id: 'enable-wbw-underline',
				name: 'Enable underline',
				description: 'Underline highlighted words',
				value: false,
				valueType: 'boolean',
				icon: 'format_underlined'
			},
			{
				id: 'wbw-underline-thickness',
				name: 'Underline thickness',
				description: 'Thickness of the wbw underline in pixels',
				value: 5,
				valueType: 'number',
				valueMin: 1,
				valueMax: 12,
				step: 1,
				icon: 'line_weight'
			},
			{
				id: 'enable-wbw-glow',
				name: 'Enable wbw glow',
				description: 'Add a glow around highlighted words',
				value: false,
				valueType: 'boolean',
				icon: 'flare'
			},
			{
				id: 'wbw-glow-color',
				name: 'Glow color',
				description: 'Glow color applied to highlighted words',
				value: '#facc15',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'wbw-glow-blur',
				name: 'Glow blur',
				description: 'Set the blur radius of the wbw glow',
				value: 10,
				valueType: 'number',
				valueMin: 0,
				valueMax: 50,
				step: 1,
				icon: 'blur_on'
			},
			{
				id: 'wbw-reveal-on-recitation',
				name: 'Reveal words on recitation',
				description:
					'Keep future words hidden until they are recited, then fade them up to the Arabic opacity',
				value: false,
				valueType: 'boolean',
				icon: 'visibility_off'
			},
			{
				id: 'wbw-always-show-verse-number',
				name: 'Always Show Verse Number',
				description:
					'Keep the verse number visible at all times during word-by-word highlighting. When disabled, the verse number fades in together with the last word of the verse.',
				value: false,
				valueType: 'boolean',
				icon: '123'
			},
			{
				id: 'enable-wbw-background',
				name: 'Enable wbw background',
				description: 'Enable a background color behind highlighted words',
				value: false,
				valueType: 'boolean',
				icon: 'highlight'
			},
			{
				id: 'wbw-bg-color',
				name: 'Background color',
				description: 'Background color applied to highlighted words',
				value: '#2d2a14',
				valueType: 'color',
				icon: 'highlight'
			},
			{
				id: 'enable-wbw-line-background',
				name: 'Enable WBW Line Background',
				description: 'Highlight recited words with the rounded line background style',
				value: false,
				valueType: 'boolean',
				icon: 'view_stream'
			},
			{
				id: 'wbw-line-background-color',
				name: 'WBW Bar Color',
				description: 'Color applied to the line background of highlighted words',
				value: '#facc15',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'wbw-line-background-position',
				name: 'WBW Bar Position',
				description: 'Adjust the WBW bar position when the subtitle line background is disabled',
				value: 15,
				valueType: 'number',
				valueMin: -100,
				valueMax: 100,
				step: 1,
				icon: 'height'
			},
			{
				id: 'wbw-line-background-height',
				name: 'WBW Bar Height',
				description: 'Adjust the WBW bar height when the subtitle line background is disabled',
				value: 50,
				valueType: 'number',
				valueMin: 1,
				valueMax: 200,
				step: 1,
				icon: 'line_weight'
			},
			{
				id: 'wbw-line-background-padding',
				name: 'WBW Bar Horizontal Padding',
				description: 'Add equal horizontal spacing to both ends of the WBW bar',
				value: 0,
				valueType: 'number',
				valueMin: 0,
				valueMax: 100,
				step: 1,
				icon: 'space_bar'
			},
			{
				id: 'enable-wbw-current-word-opacity',
				name: 'Enable current word opacity',
				description: 'Override the opacity of the current WBW word',
				value: false,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'wbw-current-word-opacity',
				name: 'Current word opacity',
				description: 'Opacity applied to the current WBW word',
				value: 1,
				valueType: 'number',
				valueMin: 0,
				valueMax: 1,
				step: 0.05,
				icon: 'opacity'
			},
			{
				id: 'wbw-reveal-specific-word-style',
				name: 'Reveal specific word style on recitation',
				description: 'Hide custom word styles until their linked word is recited',
				value: false,
				valueType: 'boolean',
				icon: 'format_paint'
			},
			{
				id: 'wbw-keep-specific-word-style',
				name: 'Keep specific word style after revelation',
				description: 'Keep custom word styles visible after their linked words are recited',
				value: true,
				valueType: 'boolean',
				icon: 'format_paint'
			},
			{
				id: 'wbw-current-word-custom-css',
				name: 'Custom CSS (current word)',
				description: 'Custom CSS applied to the current WBW word',
				value: '',
				valueType: 'text',
				icon: 'code'
			}
		]
	},
	{
		id: 'positioning',
		name: 'Position & Layout',
		description: 'Control the position and spacing of subtitles on screen',
		icon: 'open_with',
		ui: {
			panel: {
				id: 'layout',
				icon: 'open_with',
				label: 'positioning',
				order: 1,
				categoryOrder: 0
			}
		},
		styles: [
			textDefaults['vertical-position'],
			textDefaults['horizontal-position'],
			textDefaults['width'],
			textDefaults['horizontal-text-alignment'],
			textDefaults['vertical-text-alignment'],
			textDefaults['anchor-x'],
			textDefaults['anchor-y'],
			textDefaults['fit-text-to-box'],
			textDefaults['fade-in'],
			textDefaults['fade-out'],
			...animationProperties
		]
	},
	{
		id: 'background',
		name: 'Background & Container',
		description: 'Style the background and container of subtitles',
		icon: 'square',
		ui: {
			panel: {
				id: 'appearance',
				icon: 'format_color_fill',
				label: 'background',
				order: 2,
				categoryOrder: 0
			},
			headerStyle: 'background-enable',
			groups: [
				{
					id: 'layout',
					styleIds: ['max-height', 'width', 'vertical-text-alignment'],
					shared: true
				},
				{
					id: 'basics',
					styleIds: ['background-enable', 'background-color', 'background-opacity']
				},
				{
					id: 'spacing',
					styleIds: ['border-radius', 'background-horizontal-padding']
				},
				{
					id: 'timing',
					styleIds: ['always-show', 'time-ranges']
				},
				{
					id: 'advanced',
					styleIds: ['background-css']
				}
			]
		},
		styles: [
			{
				id: 'background-enable',
				name: 'Enable Background',
				description: 'Enable or disable background styling',
				value: false,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'always-show',
				name: 'Always Show',
				description: 'Always show the background (ignore timing)',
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
				id: 'background-color',
				name: 'Background Color',
				description: 'Add a background color behind the text',
				value: 'rgba(0,0,0,0.8)',
				valueType: 'color',
				icon: 'format_color_fill'
			},
			{
				id: 'background-opacity',
				name: 'Background Opacity',
				description: 'Control the transparency of the background',
				value: 80,
				valueType: 'number',
				valueMin: 0,
				valueMax: 1,
				step: 0.01,
				icon: 'opacity'
			},
			{
				id: 'border-radius',
				name: 'Border Radius',
				description: 'Round the corners of the background',
				value: 8,
				valueType: 'number',
				valueMin: 0,
				valueMax: 100,
				icon: 'rounded_corner'
			},
			{
				id: 'background-horizontal-padding',
				name: 'Horizontal Padding',
				description: 'Add left and right padding when using a background',
				value: 0,
				valueType: 'number',
				valueMin: 0,
				valueMax: 200,
				icon: 'padding'
			},
			{
				id: 'background-css',
				name: 'Custom CSS for Background',
				description:
					'Write any CSS for custom Background (gradient, pattern, ...). Use !important if needed. Exemple: background: linear-gradient(to right, #ff0000, #0000ff) !important;',
				value: '',
				valueType: 'text',
				icon: 'code'
			}
		]
	},
	{
		id: 'border',
		name: 'Container Border',
		description: 'Add borders around subtitle containers',
		icon: 'border_all',
		ui: {
			panel: {
				id: 'appearance',
				icon: 'format_color_fill',
				label: 'background',
				order: 2,
				categoryOrder: 1
			},
			headerStyle: 'border-enable'
		},
		styles: [
			{
				id: 'border-enable',
				name: 'Enable Border',
				description: 'Enable or disable container border',
				value: false,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'border-width',
				name: 'Border Width',
				description: 'Set the width of the border',
				value: 2,
				valueType: 'number',
				valueMin: 0,
				valueMax: 20,
				step: 0.5,
				icon: 'line_weight'
			},
			{
				id: 'border-color',
				name: 'Border Color',
				description: 'Set the color of the border',
				value: '#ffffff',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'border-style',
				name: 'Border Style',
				description: 'Choose the style of the border',
				value: 'solid',
				valueType: 'select',
				options: ['solid', 'dashed', 'dotted', 'double', 'groove', 'ridge'],
				icon: 'more_horiz'
			},
			{
				id: 'border-outside',
				name: 'Outside',
				description: 'Draw the border outside the container',
				value: true,
				valueType: 'boolean',
				icon: 'border_outer'
			}
		]
	},
	{
		id: 'shadow',
		name: 'Shadow Effects',
		description: 'Add shadow effects to text and containers',
		icon: 'filter_drama',
		ui: {
			panel: {
				id: 'effects',
				icon: 'auto_fix_high',
				label: 'effects',
				order: 3,
				categoryOrder: 3
			},
			headerStyle: 'shadow-enable'
		},
		styles: [
			{
				id: 'shadow-enable',
				name: 'Enable Shadows',
				description: 'Enable or disable shadow effects',
				value: false,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'text-shadow',
				name: 'Text Shadow',
				description: 'Add shadow effect to the text',
				value: 4,
				valueType: 'number',
				valueMin: 0,
				valueMax: 20,
				icon: 'text_fields'
			},
			{
				id: 'text-shadow-color',
				name: 'Text Shadow Color',
				description: 'Set the color of the text shadow',
				value: '#000000',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'box-shadow',
				name: 'Container Shadow',
				description: 'Add shadow to the subtitle container',
				value: 0,
				valueType: 'number',
				valueMin: 0,
				valueMax: 40,
				icon: 'square'
			},
			{
				id: 'box-shadow-color',
				name: 'Container Shadow Color',
				description: 'Set the color of the container shadow',
				value: '#000000',
				valueType: 'color',
				icon: 'palette'
			}
		]
	},
	{
		id: 'outline',
		name: 'Text Outline',
		description: 'Add outlines and strokes around text',
		icon: 'border_outer',
		ui: {
			panel: {
				id: 'appearance',
				icon: 'format_color_fill',
				label: 'background',
				order: 2,
				categoryOrder: 3
			},
			headerStyle: 'outline-enable'
		},
		styles: [
			{
				id: 'outline-enable',
				name: 'Enable Outline',
				description: 'Enable or disable text outline',
				value: false,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'text-outline',
				name: 'Outline Width',
				description: 'Set the width of the text outline',
				value: 0.25,
				valueType: 'number',
				valueMin: 0,
				valueMax: 20,
				step: 0.01,
				icon: 'line_weight'
			},
			{
				id: 'text-outline-color',
				name: 'Outline Color',
				description: 'Set the color of the text outline',
				value: '#000000',
				valueType: 'color',
				icon: 'palette'
			}
		]
	},
	{
		id: 'line-background',
		name: 'Line Background',
		description: 'Add a rounded background bar behind each subtitle line',
		icon: 'view_stream',
		ui: {
			panel: {
				id: 'effects',
				icon: 'auto_fix_high',
				label: 'effects',
				order: 3,
				categoryOrder: 2
			},
			headerStyle: 'line-background-enable'
		},
		styles: [
			{
				id: 'line-background-enable',
				name: 'Enable Line Background',
				description: 'Enable or disable the background bar behind each subtitle line',
				value: false,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'line-background-color',
				name: 'Bar Color',
				description: 'Set the color of the background bar',
				value: '#f5deb3',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'line-background-position',
				name: 'Bar Position',
				description: 'Adjust the vertical position of the background bar relative to the text',
				value: 15,
				valueType: 'number',
				valueMin: -100,
				valueMax: 100,
				step: 1,
				icon: 'height'
			},
			{
				id: 'line-background-height',
				name: 'Bar Height',
				description: 'Adjust the height of the background bar',
				value: 50,
				valueType: 'number',
				valueMin: 1,
				valueMax: 200,
				step: 1,
				icon: 'line_weight'
			},
			{
				id: 'line-background-roundness',
				name: 'Bar Roundness (%)',
				description: 'Adjust corner roundness: 0% for square corners, 100% for fully rounded ends',
				value: 100,
				valueType: 'number',
				valueMin: 0,
				valueMax: 100,
				step: 1,
				icon: 'rounded_corner'
			}
		]
	},
	{
		id: 'text-glow',
		name: 'Text Glow',
		description: 'Add a glow effect to the text',
		icon: 'wb_incandescent',
		ui: {
			panel: {
				id: 'effects',
				icon: 'auto_fix_high',
				label: 'effects',
				order: 3,
				categoryOrder: 0
			},
			headerStyle: 'text-glow-enable'
		},
		styles: [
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
			}
		]
	},
	{
		id: 'text-neon',
		name: 'Neon Effect',
		description: 'Add a neon light effect to the text',
		icon: 'light_mode',
		ui: {
			panel: {
				id: 'effects',
				icon: 'auto_fix_high',
				label: 'effects',
				order: 3,
				categoryOrder: 1
			},
			headerStyle: 'text-neon-enable'
		},
		styles: [
			{
				id: 'text-neon-enable',
				name: 'Enable Neon Effect',
				description: 'Enable or disable neon effect',
				value: false,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'text-neon-color',
				name: 'Neon Color',
				description: 'Set the color of the neon effect',
				value: '#00ff00',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'text-intensity',
				name: 'Neon Intensity',
				description: 'Set the intensity of the neon effect',
				value: 10,
				valueType: 'number',
				valueMin: 0,
				valueMax: 50,
				icon: 'blur_on'
			}
		]
	},
	{
		id: 'effects',
		name: 'Visual Effects',
		description: 'Add visual effects and filters to enhance subtitle appearance',
		icon: 'auto_fix_high',
		ui: {
			headerStyle: 'effects-enable',
			panel: {
				id: 'effects',
				icon: 'auto_fix_high',
				label: 'effects',
				order: 3,
				categoryOrder: 4
			}
		},
		styles: [
			textDefaults['opacity'],
			{
				id: 'effects-enable',
				name: 'Filters',
				description: 'Enable Filters',
				value: false,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'blur',
				name: 'Blur Effect',
				description: 'Apply blur effect to the text',
				value: 0,
				valueType: 'number',
				valueMin: 0,
				valueMax: 20,
				icon: 'blur_on'
			},
			{
				id: 'brightness',
				name: 'Brightness',
				description: 'Adjust the brightness of the text',
				value: 100,
				valueType: 'number',
				valueMin: 0,
				valueMax: 200,
				icon: 'brightness_6'
			},
			{
				id: 'contrast',
				name: 'Contrast',
				description: 'Adjust the contrast of the text',
				value: 100,
				valueType: 'number',
				valueMin: 0,
				valueMax: 200,
				icon: 'contrast'
			}
		]
	},
	{
		id: 'animation',
		name: 'Animation & Transitions',
		description: 'Add motion and transition effects to subtitles',
		icon: 'animation',
		ui: {
			panel: {
				id: 'effects',
				icon: 'auto_fix_high',
				label: 'effects',
				order: 3,
				categoryOrder: 5
			}
		},
		styles: [textDefaults['scale'], textDefaults['rotation']]
	},
	{
		id: 'custom-css',
		name: 'Custom CSS',
		description: 'Add your own custom CSS to fully customize subtitle appearance',
		icon: 'code',
		ui: {
			panel: {
				id: 'advanced',
				icon: 'code',
				label: 'custom-css',
				order: 5,
				categoryOrder: 0
			}
		},
		styles: [
			{
				id: 'custom-css',
				name: 'Custom CSS',
				description: 'Write any custom CSS for subtitles. Use !important if needed.',
				value: '',
				valueType: 'text',
				icon: 'code'
			}
		]
	}
] as const satisfies CategoryDefinition[];
