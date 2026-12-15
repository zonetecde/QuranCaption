import type { CategoryDefinition } from './types';
import { textDefaults } from '../textProperties';

export default [
	{
		id: 'general',
		name: 'General Settings',
		description: 'Configure general settings for the video',
		icon: 'animation',
		ui: {
			panel: {
				id: 'video',
				icon: 'movie',
				label: 'general',
				order: 0,
				categoryOrder: 0
			},
			groups: [
				{
					id: 'layout',
					styleIds: ['video-dimension']
				},
				{
					id: 'spacing',
					styleIds: ['anti-collision', 'spacing']
				},
				{
					id: 'timing',
					styleIds: ['fade-duration']
				}
			]
		},
		styles: [
			{
				id: 'video-dimension',
				name: 'Video Quality & Orientation',
				description: 'Quality and orientation of the video',
				value: {
					width: 1920,
					height: 1080
				},
				valueType: 'dimension',
				icon: 'screen_rotation'
			},
			{
				id: 'fade-duration',
				name: 'Subtitle Fade Duration',
				description: 'Duration of fade in/out effect in milliseconds',
				value: 500,
				valueType: 'number',
				valueMin: 0,
				valueMax: 4000,
				step: 50,
				icon: 'blur_on'
			},
			{
				id: 'anti-collision',
				name: 'Subtitles Anti-Collision',
				description: 'Prevent subtitle overlap',
				value: true,
				valueType: 'boolean',
				icon: 'block'
			},
			{
				id: 'spacing',
				name: 'Subtitle Spacing',
				description: 'Minimum spacing between subtitles (in pixels)',
				value: 10,
				valueType: 'number',
				valueMin: -25,
				valueMax: 200,
				step: 1,
				icon: 'space_bar'
			}
		]
	},
	{
		id: 'overlay',
		name: 'Overlay',
		description: 'Add a color overlay on top of the video',
		icon: 'layers',
		ui: {
			panel: {
				id: 'overlay',
				icon: 'layers',
				label: 'overlay',
				order: 1,
				categoryOrder: 0
			},
			headerStyle: 'overlay-enable',
			groups: [
				{
					id: 'basics',
					styleIds: ['overlay-enable', 'overlay-color', 'overlay-opacity', 'overlay-blur']
				},
				{
					id: 'fade',
					styleIds: [
						'background-overlay-mode',
						'background-overlay-fade-intensity',
						'background-overlay-fade-coverage',
						'background-overlay-fade-softness',
						'background-overlay-fade-curve',
						'background-overlay-fade-invert',
						'background-overlay-fade-position-x',
						'background-overlay-fade-position-y',
						'background-overlay-fade-width',
						'background-overlay-fade-height'
					]
				},
				{
					id: 'videoFrame',
					styleIds: [
						'video-frame-enable',
						'video-frame-content-above',
						'video-frame-color',
						'video-frame-vertical-size',
						'video-frame-horizontal-size',
						'video-frame-radius',
						'video-frame-softness'
					]
				},
				{
					id: 'advanced',
					styleIds: ['overlay-custom-css']
				}
			]
		},
		styles: [
			{
				id: 'overlay-enable',
				name: 'Enable Overlay',
				description: 'Enable or disable the overlay',
				value: true,
				valueType: 'boolean',
				icon: 'toggle_on'
			},
			{
				id: 'overlay-color',
				name: 'Overlay Color',
				description: 'Color of the overlay',
				value: '#000000',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'overlay-opacity',
				name: 'Overlay Opacity',
				description: 'Opacity of the overlay',
				value: 0.65,
				valueType: 'number',
				valueMin: 0,
				valueMax: 1,
				step: 0.01,
				icon: 'opacity'
			},
			{
				id: 'background-overlay-mode',
				name: 'Overlay Mode',
				description: 'Choose the direction or shape of the overlay fade',
				value: 'uniform',
				valueType: 'select',
				options: [
					'uniform',
					'fade-up',
					'fade-down',
					'fade-center',
					'fade-left',
					'fade-right',
					'fade-left-right',
					'fade-top-bottom',
					'fade-four-corners',
					'fade-four-sides',
					'fade-vignette',
					'fade-top-left',
					'fade-top-right',
					'fade-bottom-left',
					'fade-bottom-right'
				],
				icon: 'gradient'
			},
			{
				id: 'background-overlay-fade-intensity',
				name: 'Fade Intensity',
				description: 'Controls fade strength when overlay mode is not uniform',
				value: 1,
				valueType: 'number',
				valueMin: 0,
				valueMax: 1,
				step: 0.01,
				icon: 'tune'
			},
			{
				id: 'background-overlay-fade-coverage',
				name: 'Fade Coverage',
				description: 'Control how much of the overlay is occupied by the fade',
				value: 0.75,
				valueType: 'number',
				valueMin: 0,
				valueMax: 1,
				step: 0.01,
				icon: 'gradient'
			},
			{
				id: 'background-overlay-fade-softness',
				name: 'Fade Softness',
				description:
					'Control how gradually the fade transitions between its light and strong areas',
				value: 1,
				valueType: 'number',
				valueMin: 0,
				valueMax: 1,
				step: 0.01,
				icon: 'blur_linear'
			},
			{
				id: 'background-overlay-fade-curve',
				name: 'Fade Curve',
				description: 'Choose how the fade opacity progresses through its transition',
				value: 'linear',
				valueType: 'select',
				options: ['linear', 'ease-in', 'ease-out', 'smooth'],
				icon: 'ssid_chart'
			},
			{
				id: 'background-overlay-fade-invert',
				name: 'Invert Fade',
				description: 'Swap the strong and light areas of the fade',
				value: false,
				valueType: 'boolean',
				icon: 'invert_colors'
			},
			{
				id: 'background-overlay-fade-position-x',
				name: 'Fade Horizontal Position',
				description: 'Move the center of the fade horizontally',
				value: 0.5,
				valueType: 'number',
				valueMin: 0,
				valueMax: 1,
				step: 0.01,
				icon: 'swap_horiz'
			},
			{
				id: 'background-overlay-fade-position-y',
				name: 'Fade Vertical Position',
				description: 'Move the center of the fade vertically',
				value: 0.5,
				valueType: 'number',
				valueMin: 0,
				valueMax: 1,
				step: 0.01,
				icon: 'swap_vert'
			},
			{
				id: 'background-overlay-fade-width',
				name: 'Fade Width',
				description: 'Control the horizontal size of radial and corner fades',
				value: 1,
				valueType: 'number',
				valueMin: 0.1,
				valueMax: 2,
				step: 0.01,
				icon: 'width_normal'
			},
			{
				id: 'background-overlay-fade-height',
				name: 'Fade Height',
				description: 'Control the vertical size of radial and corner fades',
				value: 1,
				valueType: 'number',
				valueMin: 0.1,
				valueMax: 2,
				step: 0.01,
				icon: 'height'
			},
			{
				id: 'overlay-blur',
				name: 'Overlay Blur',
				description: 'Blur level of the overlay',
				value: 0,
				valueType: 'number',
				valueMin: 0,
				valueMax: 30,
				step: 0.1,
				icon: 'blur_on'
			},
			{
				id: 'video-frame-enable',
				name: 'Video Frame',
				description: 'Enable or disable a global frame around the video',
				value: false,
				valueType: 'boolean',
				icon: 'crop_16_9'
			},
			{
				id: 'video-frame-content-above',
				name: 'Content Above Frame',
				description:
					'Display subtitles and visual elements above the frame while keeping the overlay below it',
				value: false,
				valueType: 'boolean',
				icon: 'flip_to_front'
			},
			{
				id: 'video-frame-vertical-size',
				name: 'Top & Bottom Thickness',
				description: 'Set the top and bottom frame thickness as a percentage',
				value: 8,
				valueType: 'number',
				valueMin: 0,
				valueMax: 45,
				step: 1,
				icon: 'height'
			},
			{
				id: 'video-frame-color',
				name: 'Frame Color',
				description: 'Choose the color of the global video frame',
				value: '#000000',
				valueType: 'color',
				icon: 'palette'
			},
			{
				id: 'video-frame-horizontal-size',
				name: 'Left & Right Thickness',
				description: 'Set the left and right frame thickness as a percentage',
				value: 8,
				valueType: 'number',
				valueMin: 0,
				valueMax: 45,
				step: 1,
				icon: 'width_normal'
			},
			{
				id: 'video-frame-radius',
				name: 'Corner Roundness',
				description: 'Round the inner corners of the video frame as a percentage',
				value: 4,
				valueType: 'number',
				valueMin: 0,
				valueMax: 50,
				step: 1,
				icon: 'rounded_corner'
			},
			{
				id: 'video-frame-softness',
				name: 'Edge Softness',
				description: 'Soften the inner edge of the video frame as a percentage',
				value: 0,
				valueType: 'number',
				valueMin: 0,
				valueMax: 5,
				step: 0.1,
				icon: 'blur_on'
			},
			{
				id: 'overlay-custom-css',
				name: 'Custom CSS',
				description: 'Add custom CSS to the overlay (e.g., animations)',
				value: '',
				valueType: 'text',
				icon: 'code'
			}
		]
	},
	{
		id: 'surah-name',
		name: 'Surah Name',
		description: 'Control display of the Surah name',
		icon: 'title',
		ui: {
			layerControl: true,
			panel: {
				id: 'on-screen',
				icon: 'branding_watermark',
				label: 'onScreenElements',
				order: 2,
				categoryOrder: 0,
				categoryNavigation: true
			},
			headerStyle: 'show-surah-name',
			groups: [
				{
					id: 'basics',
					styleIds: ['show-surah-name']
				},
				{
					id: 'arabicCalligraphy',
					styleIds: ['surah-show-arabic', 'surah-calligraphy-style', 'surah-size']
				},
				{
					id: 'latinText',
					styleIds: ['surah-show-latin', 'surah-name-format', 'surah-latin-spacing']
				},
				{
					id: 'sharedAppearance',
					styleIds: ['surah-latin-text-style']
				},
				{
					id: 'layout',
					styleIds: [
						'surah-name-vertical-position',
						'surah-name-horizontal-position',
						'surah-opacity'
					]
				},
				{
					id: 'timing',
					styleIds: [
						'surah-name-always-show',
						'surah-name-time-ranges',
						'surah-name-time-appearance',
						'surah-name-time-disappearance'
					]
				}
			]
		},
		styles: [
			{
				id: 'show-surah-name',
				name: 'Show Surah Name',
				description: 'Show or hide the Surah name',
				value: true,
				valueType: 'boolean',
				icon: 'visibility'
			},
			{
				id: 'surah-name-always-show',
				name: 'Always Show',
				description: 'Always show the Surah name (ignore timing)',
				value: true,
				valueType: 'boolean',
				icon: 'visibility'
			},
			{
				id: 'surah-name-time-appearance',
				name: 'Time Appearance',
				description: 'Change the time where the Surah name appears',
				value: 0,
				valueType: 'time',
				icon: 'access_time'
			},
			{
				id: 'surah-name-time-ranges',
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
				id: 'surah-name-time-disappearance',
				name: 'Time Disappearance',
				description: 'Change the time where the Surah name disappears',
				value: 10000,
				valueType: 'time',
				icon: 'access_time'
			},
			{ ...textDefaults['vertical-position'], id: 'surah-name-vertical-position', value: -400 },
			{ ...textDefaults['horizontal-position'], id: 'surah-name-horizontal-position', value: 0 },
			{
				id: 'surah-name-format',
				name: 'Latin Text Format',
				description:
					'Format of the Surah name display. Supported tags: <number>, <surah>, <transliteration>, <translation>, <min-range>, <max-range>, <translation-[language-code]>, <br>.',
				value: 'Surah <transliteration>',
				valueType: 'text',
				icon: 'format_quote'
			},
			{
				id: 'surah-show-arabic',
				name: 'Show Arabic',
				description: 'Show the Surah name in Arabic',
				value: true,
				valueType: 'boolean',
				icon: 'translate'
			},
			{
				id: 'surah-show-latin',
				name: 'Show Latin',
				description: 'Show additional Latin text (see Latin Text Format)',
				value: true,
				valueType: 'boolean',
				icon: 'translate'
			},
			{
				id: 'surah-calligraphy-style',
				name: 'Calligraphy Style',
				description: 'Choose the Surah name calligraphy font',
				value: 'Calligraphy 1',
				valueType: 'select',
				options: ['Calligraphy 1', 'Calligraphy 2'],
				icon: 'draw'
			},
			{
				id: 'surah-size',
				name: 'Size',
				description: 'Scale size of Surah Calligraphy',
				value: 8.2,
				valueType: 'number',
				valueMin: 1,
				valueMax: 40,
				step: 0.1,
				icon: 'zoom_in'
			},
			{
				id: 'surah-latin-spacing',
				name: 'Spacing',
				description: 'Adjust spacing between the Arabic Surah name and its Latin equivalent',
				value: 3.5,
				valueType: 'number',
				valueMin: -10,
				valueMax: 25,
				step: 0.1,
				icon: 'format_line_spacing'
			},
			{ ...textDefaults.opacity, id: 'surah-opacity', value: 0.75 },
			{
				id: 'surah-latin-text-style',
				name: 'Text Styles',
				description: 'Style for the Latin transliteration of the Surah name',
				value: 'Click to expand',
				valueType: 'composite',
				icon: 'auto_fix_high'
			}
		]
	},
	{
		id: 'reciter-name',
		name: 'Reciter Name',
		description: 'Control display of the Reciter name',
		icon: 'person',
		ui: {
			layerControl: true,
			panel: {
				id: 'on-screen',
				icon: 'branding_watermark',
				label: 'onScreenElements',
				order: 2,
				categoryOrder: 1,
				categoryNavigation: true
			},
			headerStyle: 'show-reciter-name',
			groups: [
				{
					id: 'basics',
					styleIds: ['show-reciter-name', 'reciter-name']
				},
				{
					id: 'arabicCalligraphy',
					styleIds: ['reciter-show-arabic', 'reciter-size']
				},
				{
					id: 'latinText',
					styleIds: ['reciter-show-latin', 'reciter-name-format', 'reciter-latin-spacing']
				},
				{
					id: 'sharedAppearance',
					styleIds: ['reciter-latin-text-style']
				},
				{
					id: 'layout',
					styleIds: [
						'reciter-name-vertical-position',
						'reciter-name-horizontal-position',
						'reciter-opacity'
					]
				},
				{
					id: 'timing',
					styleIds: [
						'reciter-name-always-show',
						'reciter-name-time-ranges',
						'reciter-name-time-appearance',
						'reciter-name-time-disappearance'
					]
				}
			]
		},
		styles: [
			{
				id: 'show-reciter-name',
				name: 'Show Reciter Name',
				description: 'Show or hide the Reciter name',
				value: true,
				valueType: 'boolean',
				icon: 'visibility'
			},
			{
				id: 'reciter-name-always-show',
				name: 'Always Show',
				description: 'Always show the Reciter name (ignore timing)',
				value: true,
				valueType: 'boolean',
				icon: 'visibility'
			},
			{
				id: 'reciter-name-time-appearance',
				name: 'Time Appearance',
				description: 'Change the time where the Reciter name appears',
				value: 0,
				valueType: 'time',
				icon: 'access_time'
			},
			{
				id: 'reciter-name-time-ranges',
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
				id: 'reciter-name-time-disappearance',
				name: 'Time Disappearance',
				description: 'Change the time where the Reciter name disappears',
				value: 10000,
				valueType: 'time',
				icon: 'access_time'
			},
			{
				id: 'reciter-name',
				name: 'Reciter Name',
				description: 'Change the reciter of the project',
				value: '',
				valueType: 'reciter',
				icon: 'format_quote'
			},
			{ ...textDefaults['vertical-position'], id: 'reciter-name-vertical-position', value: 350 },
			{ ...textDefaults['horizontal-position'], id: 'reciter-name-horizontal-position', value: 0 },
			{
				id: 'reciter-name-format',
				name: 'Latin Text Format',
				description:
					'Format of the Reciter name display. Supported tags: <number>, <transliteration>, <arabic>, <br>.',
				value: '<transliteration>',
				valueType: 'text',
				icon: 'format_quote'
			},
			{
				id: 'reciter-show-arabic',
				name: 'Show Arabic',
				description: 'Show the Reciter name in Arabic',
				value: true,
				valueType: 'boolean',
				icon: 'translate'
			},
			{
				id: 'reciter-show-latin',
				name: 'Show Latin',
				description: 'Show additional Latin text (see Latin Text Format)',
				value: true,
				valueType: 'boolean',
				icon: 'translate'
			},
			{
				id: 'reciter-size',
				name: 'Size',
				description: 'Size of Reciter Arabic Calligraphy Name',
				value: 6.5,
				valueType: 'number',
				valueMin: 1,
				valueMax: 16,
				step: 0.05,
				icon: 'zoom_in'
			},
			{
				id: 'reciter-latin-spacing',
				name: 'Spacing',
				description: 'Adjust spacing between the Arabic Reciter name and its Latin equivalent',
				value: 11,
				valueType: 'number',
				valueMin: 0.2,
				valueMax: 25,
				step: 0.1,
				icon: 'format_line_spacing'
			},
			{ ...textDefaults.opacity, id: 'reciter-opacity', value: 0.75 },
			{
				id: 'reciter-latin-text-style',
				name: 'Text Styles',
				description: 'Style for the Latin transliteration of the Reciter name',
				value: 'Click to expand',
				valueType: 'composite',
				icon: 'auto_fix_high'
			}
		]
	},
	{
		id: 'ayah-container',
		name: 'Ayah Container',
		description: 'Add a decorative background image behind the ayah',
		icon: 'gradient',
		ui: {
			panel: {
				id: 'on-screen',
				icon: 'branding_watermark',
				label: 'onScreenElements',
				order: 2,
				categoryOrder: 3,
				categoryNavigation: true
			},
			groups: [
				{
					id: 'basics',
					styleIds: ['ayah-container-image', 'ayah-container-stretch']
				},
				{
					id: 'layout',
					styleIds: [
						'ayah-container-vertical-position',
						'ayah-container-horizontal-position',
						'ayah-container-width',
						'ayah-container-height'
					]
				},
				{
					id: 'timing',
					styleIds: [
						'always-show',
						'ayah-container-time-ranges',
						'time-appearance',
						'time-disappearance'
					]
				}
			]
		},
		styles: [
			{
				id: 'ayah-container-image',
				name: 'Container Image',
				description: 'Select a decorative container image for the ayah',
				value: '',
				valueType: 'ayah-image',
				options: [],
				icon: 'image'
			},
			{
				id: 'ayah-container-vertical-position',
				name: 'Vertical Position',
				description: 'Change the vertical position of the container (pixels from center)',
				value: 0,
				valueType: 'number',
				valueMin: -540,
				valueMax: 540,
				icon: 'vertical_align_center'
			},
			{
				id: 'ayah-container-horizontal-position',
				name: 'Horizontal Position',
				description: 'Change the horizontal position of the container (pixels from center)',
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
				id: 'ayah-container-time-ranges',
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
				id: 'ayah-container-width',
				name: 'Width',
				description:
					'Width of the container in percentage (stretches the image if ratio is not respected)',
				value: 80,
				valueType: 'number',
				valueMin: 1,
				valueMax: 100,
				step: 1,
				icon: 'fit_screen'
			},
			{
				id: 'ayah-container-height',
				name: 'Height',
				description:
					'Height of the container in percentage (stretches the image if ratio is not respected)',
				value: 50,
				valueType: 'number',
				valueMin: 1,
				valueMax: 100,
				step: 1,
				icon: 'height'
			},
			{
				id: 'ayah-container-stretch',
				name: 'Stretch',
				description:
					'Stretch the image to fill the container (otherwise it fits inside preserving ratio)',
				value: false,
				valueType: 'boolean',
				icon: 'fit_screen'
			}
		]
	},
	{
		id: 'verse-number',
		name: 'Verse Number (Separated From Text)',
		description: 'Control display of the Verse number',
		icon: 'format_list_numbered',
		ui: {
			layerControl: true,
			panel: {
				id: 'on-screen',
				icon: 'branding_watermark',
				label: 'onScreenElements',
				order: 2,
				categoryOrder: 2,
				categoryNavigation: true
			},
			headerStyle: 'show-verse-number',
			groups: [
				{
					id: 'basics',
					styleIds: ['show-verse-number']
				},
				{
					id: 'typography',
					styleIds: ['verse-number-format', 'verse-number-text-style']
				},
				{
					id: 'layout',
					styleIds: ['verse-number-vertical-position', 'verse-number-horizontal-position']
				}
			]
		},
		styles: [
			{
				id: 'show-verse-number',
				name: 'Show Verse Number',
				description: 'Show or hide the Verse number',
				value: false,
				valueType: 'boolean',
				icon: 'visibility'
			},
			{ ...textDefaults['vertical-position'], id: 'verse-number-vertical-position', value: -250 },
			{ ...textDefaults['horizontal-position'], id: 'verse-number-horizontal-position', value: 0 },
			{
				id: 'verse-number-format',
				name: 'Format',
				description:
					'Change the format of the Verse number display. Supported tags: <number>, <surah>, <verse>, <min-range>, <max-range>, <br>.',
				value: '<surah>:<verse>',
				valueType: 'text',
				icon: 'format_quote'
			},
			{
				id: 'verse-number-text-style',
				name: 'Text Styles',
				description: 'Change the style of the Verse number display',
				value: 'Click to expand',
				valueType: 'composite',
				icon: 'auto_fix_high'
			}
		]
	}
] as const satisfies CategoryDefinition[];
