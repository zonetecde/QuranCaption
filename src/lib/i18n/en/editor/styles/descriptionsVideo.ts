export default {
	styleDescription: {
		'video-dimension': 'Quality and orientation of the video',
		'fade-duration': 'Duration of fade in/out effect in milliseconds',
		'anti-collision': 'Prevent subtitle overlap',
		spacing: 'Minimum spacing between subtitles (in pixels)',
		overlay: 'Add a color overlay on top of the video',
		'overlay-enable': 'Enable or disable the overlay',
		'overlay-color': 'Color of the overlay',
		'overlay-zones': 'Add independent fades to the video',
		'overlay-opacity': 'Opacity of the overlay',
		'background-overlay-mode': 'Choose the direction or shape of the overlay fade',
		'background-overlay-fade-intensity': 'Controls fade strength when overlay mode is not uniform',
		'background-overlay-fade-coverage': 'Controls how much of the overlay is occupied by the fade',
		'background-overlay-fade-softness':
			'Controls how gradually the fade transitions between its light and strong areas',
		'background-overlay-fade-curve':
			'Choose how the fade opacity progresses through its transition',
		'background-overlay-fade-invert': 'Swap the strong and light areas of the fade',
		'background-overlay-fade-position-x': 'Move the center of the fade horizontally',
		'background-overlay-fade-position-y': 'Move the center of the fade vertically',
		'background-overlay-fade-width': 'Control the horizontal size of radial and corner fades',
		'background-overlay-fade-height': 'Control the vertical size of radial and corner fades',
		'overlay-blur': 'Blur level of the overlay',
		'audio-visualizer-enable': 'Animate bars with the project audio',
		'audio-visualizer-color': 'Color of the first bar',
		'audio-visualizer-end-color': 'Use the same two colors for a solid fill',
		'audio-visualizer-opacity': 'Adjust the visibility of the bars',
		'audio-visualizer-x': 'Horizontal center from the left edge',
		'audio-visualizer-y': 'Vertical center from the top edge',
		'audio-visualizer-width': 'Width relative to the video, or ring diameter',
		'audio-visualizer-height': 'Maximum bar height relative to the video',
		'audio-visualizer-rotation': 'Rotate around the center',
		'audio-visualizer-circle': 'Arrange bars around a circle',
		'audio-visualizer-mirror': 'Extend bars on both sides of the axis',
		'audio-visualizer-count': 'Set the number of bars',
		'audio-visualizer-gap': 'Space between consecutive bars',
		'audio-visualizer-roundness': 'Round the ends of each bar',
		'audio-visualizer-floor': 'Set to zero to hide bars during silence',
		'audio-visualizer-gain': 'Amplify the motion without changing the sound',
		'audio-visualizer-smoothing': 'Smooth rapid changes in volume',
		'audio-visualizer-window': 'Audio duration centered on the playhead',
		'audio-visualizer-reverse': 'Reverse the scrolling direction',
		'video-frame-enable': 'Enable or disable a global frame around the video',
		'video-frame-color': 'Choose the color of the global video frame',
		'video-frame-vertical-size': 'Set the top and bottom frame thickness as a percentage',
		'video-frame-horizontal-size': 'Set the left and right frame thickness as a percentage',
		'video-frame-radius': 'Round the inner corners of the video frame as a percentage',
		'video-frame-softness': 'Soften the inner edge of the video frame as a percentage',
		'overlay-custom-css': 'Add custom CSS to the overlay (e.g., animations)',
		'surah-name': 'Control display of the Surah name',
		'show-surah-name': 'Show or hide the Surah name',
		'surah-name-always-show': 'Always show the Surah name (ignore timing)',
		'surah-name-vertical-position':
			'Change the vertical position of the surah name (pixels from center)',
		'surah-name-horizontal-position':
			'Change the horizontal position of the surah name (pixels from center)',
		'surah-name-format':
			'Format of the Surah name display. Supported tags: <number>, <surah>, <transliteration>, <translation>, <min-range>, <max-range>, <translation-[language-code]>, <br>.',
		'surah-show-arabic': 'Show the Surah name in Arabic',
		'surah-show-latin': 'Show additional Latin text (see Latin Text Format)',
		'surah-calligraphy-style': 'Choose the Surah name calligraphy font',
		'surah-size': 'Scale size of Surah Calligraphy',
		'surah-latin-spacing': 'Adjust spacing between the Arabic Surah name and its Latin equivalent',
		'surah-opacity': 'Adjust the opacity of the Surah name',
		'surah-latin-text-style': 'Font, color and opacity of the Latin text.',
		'reciter-name': 'Control display of the Reciter name',
		'show-reciter-name': 'Show or hide the Reciter name',
		'reciter-name-always-show': 'Always show the Reciter name (ignore timing)',
		'reciter-name-vertical-position':
			'Change the vertical position of the reciter name (pixels from center)',
		'reciter-name-horizontal-position':
			'Change the horizontal position of the reciter name (pixels from center)',
		'reciter-name-format':
			'Format of the Reciter name display. Supported tags: <number>, <transliteration>, <arabic>, <br>.',
		'reciter-show-arabic': 'Show the Reciter name in Arabic',
		'show-microphone': 'Show a microphone to the left of the name',
		'reciter-show-latin': 'Show additional Latin text (see Latin Text Format)',
		'reciter-size': 'Size of Reciter Arabic Calligraphy Name',
		'reciter-latin-spacing':
			'Adjust spacing between the Arabic Reciter name and its Latin equivalent',
		'reciter-opacity': 'Adjust the opacity of the Reciter name',
		'reciter-latin-text-style': 'Font, color and opacity of the Latin text.',
		'ayah-container': 'Add a decorative background image behind the ayah',
		'show-ayah-container': 'Show the decorative frame behind the verse',
		'ayah-container-image': 'Select a decorative container image for the ayah',
		'ayah-container-vertical-position':
			'Change the vertical position of the container (pixels from center)',
		'ayah-container-horizontal-position':
			'Change the horizontal position of the container (pixels from center)',
		'ayah-container-width':
			'Width of the container in percentage (stretches the image if ratio is not respected)',
		'ayah-container-height':
			'Height of the container in percentage (stretches the image if ratio is not respected)',
		'ayah-container-stretch':
			'Stretch the image to fill the container (otherwise it fits inside preserving ratio)',
		'verse-number-text-style': 'Change the style of the Verse number display',
		'custom-text':
			'Add a text on the video. Supported tags: <number>, <surah>, <verse>, <min-range>, <max-range>, <transliteration>, <translation>, <arabic>, <translation-[language-code]>, <br>.',
		'custom-text-direction': 'Detect the reading direction from the text or choose it manually.',
		'custom-text-composite': 'Customize the text styles',
		'custom-image': 'Add an image on the video',
		filepath: 'Path to the image file',
		'always-show': 'Always show (ignore timing)',
		'salawat-as-symbol':
			'Display complete Arabic prayers on the Prophet as ﷺ without changing the source text or word timings. Applies to normal text and quotations.',
		'text-orientation': 'Choose left-to-right (LTR) or right-to-left (RTL) subtitle text.',
		'speaker-name': 'Control display of the Speaker name',
		'show-speaker-name': 'Show or hide the Speaker name',
		'speaker-name-always-show': 'Always show the Speaker name (ignore timing)',
		'speaker-name-vertical-position':
			'Change the vertical position of the speaker name (pixels from center)',
		'speaker-name-horizontal-position':
			'Change the horizontal position of the speaker name (pixels from center)',
		'speaker-name-format':
			'Format of the Speaker name display. Use <arabic> and <transliteration> tags to customize.',
		'speaker-show-arabic': 'Show the Speaker name in Arabic',
		'speaker-show-latin': 'Show additional Latin text (see Latin Text Format)',
		'speaker-size': 'Size of Speaker Arabic Calligraphy Name',
		'speaker-latin-spacing':
			'Adjust spacing between the Arabic Speaker name and its Latin equivalent',
		'speaker-opacity': 'Adjust the opacity of the Speaker name',
		'speaker-latin-text-style': 'Font, color and opacity of the Latin text.',
		'time-ranges': 'Configure multiple appearance ranges'
	}
} as const;
