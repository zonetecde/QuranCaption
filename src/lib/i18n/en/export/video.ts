export default {
	customDimensions: 'Custom dimensions',
	videoQualityOrientation: 'Video Quality & Orientation',
	setResolutionOrientation:
		'Set the resolution and orientation for the exported video. The resolution is locked to the current project dimensions.',
	quranCaptionPromotion: 'Promote Quran Caption',
	addQuranCaptionPromotion: 'Add a Quran Caption promotion card',
	quranCaptionPromotionDescription:
		'Adds a 3-second card with the Quran Caption logo and website before or after the video.',
	quranCaptionPromotionPosition: 'Promotion position',
	quranCaptionPromotionAtStart: 'At the beginning',
	quranCaptionPromotionAtEnd: 'At the end',
	performanceSettings: 'Performance Settings',
	setFpsDescription:
		'Set the frames per second for the exported video. Higher values result in smoother playback but larger file sizes.',
	videoFileName: 'Video File Name & Export Location',
	enterFileName:
		'Enter a name for your video file. The name will be used as the file name for the exported video.',
	extensionAddedAutomatically: 'Extension (.mp4/.webm/.mov) will be added automatically.',
	exportFileName: 'File Name',
	enterExportFileName: 'Enter a file name for this export. Leave empty to use the default name.',
	fileExtensionAddedAutomatically: 'The file extension will be added automatically.',
	chooseExportLocation: 'Choose where your exported videos will be saved.',
	exportButton: 'Export Video',
	startExportDescription: 'Start the video export process with your selected time range',
	exportLowConfidenceReviewWarning:
		'Warning: your project contains {count:number} low-confidence {{count:subtitle|subtitles}}.',
	exportMissingWordsReviewWarning:
		'Warning: your project contains {count:number} {{count:subtitle|subtitles}} with missing words.',
	exportTranslationReviewWarning:
		'Warning: your project contains {count:number} {{count:translation that needs|translations that need}} review.',
	exportReviewAcknowledgement:
		'I understand that my video may contain errors if I do not review these issues.',
	advancedSettings: 'Advanced Settings',
	controlExportPerformance: 'Configure recitation filtering, background, codec, and performance.',
	exportOnlyRecitation: 'Export only recitation',
	exportOnlyRecitationDescription:
		"Exports the recitation while keeping the basmala, isti'adha, and Amin, and skips takbirs, taslim, other non-Quran passages, and long silences.",
	recitationContent: 'Recitation content',
	recitationCutMargin: 'Cut margin (ms)',
	recitationCutMarginDescription:
		'Keeps this amount of audio before and after each recitation cut.',
	recitationMinimumSilence: 'Minimum silence for a cut (ms)',
	recitationMinimumSilenceDescription: 'Shorter natural pauses stay in the export.',
	noRecitationInExportRange: 'No Quran recitation was found in the selected export range.',
	noContentAfterSkips: 'The skip ranges cover the entire export. Keep at least one section.',
	background: 'Background',
	addRandomBackground: 'Add random background to the video',
	addRandomBackgroundDescription:
		'Only works when the video track is empty. A random image or video will be used for the export.',
	selectRandomBackgroundFolder: 'Select background pool folder',
	randomBackgroundFolderDescription:
		'Images and videos directly inside this folder can be selected randomly for each export.',
	exportWithoutBackground: 'Export without background',
	rendersOnlyOverlay: 'Renders only the overlay with transparency (alpha).',
	transparentExportFormat: 'Transparent export format',
	movQtrleRecommended: 'MOV (QTRLE alpha) — Recommended',
	webmVp9: 'WEBM (VP9 alpha)',
	movQtrleCompatibility: 'MOV (QTRLE alpha) improves compatibility with editing tools.'
} as const;
