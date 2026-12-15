export default {
	styleDescription: {
		'video-dimension': 'Quality and orientation of the video',
		'media-fill': 'Crop background videos and images to fill the entire frame',
		'media-scale': 'Zoom the background media',
		'media-rotation': 'Rotate the background media in degrees',
		'media-position-x': 'Move the background media horizontally relative to the center',
		'media-position-y': 'Move the background media vertically relative to the center',
		'fade-duration': 'Duration of fade in/out effect in milliseconds',
		'video-and-audio-fade': 'Configure export fade in/out for video and audio.',
		'video-clip-transition': 'Transition between timeline video clips.',
		'video-clip-transition-duration':
			'Default duration of video clip transitions in milliseconds. In Crossfade mode, adjust each crossfade individually by moving the clips in the timeline. It may not display accurately in the video preview, but the exported video will be correct.',
		'anti-collision': 'Prevent subtitle overlap',
		spacing: 'Minimum spacing between subtitles (in pixels)',
		overlay: 'Add a color overlay on top of the video',
		'overlay-enable': 'Enable or disable the overlay',
		'overlay-color': 'Color of the overlay',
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
		'video-frame-enable': 'Enable or disable a global frame around the video',
		'video-frame-content-above':
			'Display subtitles and visual elements above the frame while keeping the overlay below it',
		'video-frame-color': 'Choose the color of the global video frame',
		'video-frame-vertical-size': 'Set the top and bottom frame thickness as a percentage',
		'video-frame-horizontal-size': 'Set the left and right frame thickness as a percentage',
		'video-frame-radius': 'Round the inner corners of the video frame as a percentage',
		'video-frame-softness': 'Soften the inner edge of the video frame as a percentage',
		'overlay-custom-css': 'Add custom CSS to the overlay (e.g., animations)',
		'surah-name': 'Control display of the Surah name',
		'show-surah-name': 'Show or hide the Surah name',
		'surah-name-always-show': 'Always show the Surah name (ignore timing)',
		'surah-name-time-appearance': 'Change the time where the Surah name appears',
		'surah-name-time-disappearance': 'Change the time where the Surah name disappears',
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
		'surah-latin-text-style':
			'Appearance shared by Arabic calligraphy and Latin text; font, font size and capitalization apply only to Latin text.',
		'reciter-name': 'Control display of the Reciter name',
		'show-reciter-name': 'Show or hide the Reciter name',
		'reciter-name-always-show': 'Always show the Reciter name (ignore timing)',
		'reciter-name-time-appearance': 'Change the time where the Reciter name appears',
		'reciter-name-time-disappearance': 'Change the time where the Reciter name disappears',
		'reciter-name-vertical-position':
			'Change the vertical position of the reciter name (pixels from center)',
		'reciter-name-horizontal-position':
			'Change the horizontal position of the reciter name (pixels from center)',
		'reciter-name-format':
			'Format of the Reciter name display. Supported tags: <number>, <transliteration>, <arabic>, <br>.',
		'reciter-show-arabic': 'Show the Reciter name in Arabic',
		'reciter-show-latin': 'Show additional Latin text (see Latin Text Format)',
		'reciter-size': 'Size of Reciter Arabic Calligraphy Name',
		'reciter-latin-spacing':
			'Adjust spacing between the Arabic Reciter name and its Latin equivalent',
		'reciter-opacity': 'Adjust the opacity of the Reciter name',
		'reciter-latin-text-style':
			'Appearance shared by Arabic calligraphy and Latin text; font, font size and capitalization apply only to Latin text.',
		'ayah-container': 'Add a decorative background image behind the ayah',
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
		'custom-text-composite': 'Customize the text styles',
		'custom-image': 'Add an image on the video',
		filepath: 'Path to the image file',
		'above-overlay': 'Make the image appear above/below the background overlay',
		'always-show': 'Always show (ignore timing)',
		'time-appearance': 'Change the time where it appears',
		'time-disappearance': 'Change the time where it disappears',
		'salawat-as-symbol':
			'Display complete Arabic prayers on the Prophet as ﷺ without changing the source text or word timings. Applies to normal text and quotations.',
		'text-orientation': 'Choose left-to-right (LTR) or right-to-left (RTL) subtitle text.',
		'speaker-name': 'Control display of the Speaker name',
		'show-speaker-name': 'Show or hide the Speaker name',
		'speaker-name-always-show': 'Always show the Speaker name (ignore timing)',
		'speaker-name-time-appearance': 'Change the time where the Speaker name appears',
		'speaker-name-time-disappearance': 'Change the time where the Speaker name disappears',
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
		'speaker-latin-text-style': 'Style for the Latin transliteration of the Speaker name',
		'time-ranges': 'Configure multiple appearance ranges'
	}
} as const;
