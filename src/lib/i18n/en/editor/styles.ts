export default {
	textTags: {
		verse: {
			label: 'Verse number',
			help: 'Number of the current verse. In a gap, it keeps the previous verse or uses the first one if none has started.'
		},
		surah: { label: 'Surah number', help: 'Number of the surah, from 1 to 114.' },
		'min-range': {
			label: 'First verse',
			help: 'Number of the first verse of this surah in the current export range.'
		},
		'max-range': {
			label: 'Last verse',
			help: 'Number of the last verse of this surah in the current export range.'
		},
		transliteration: {
			label: 'Surah name',
			help: 'Surah name in Latin letters, for example Al-Fatihah.'
		},
		translation: {
			label: 'Auto translation',
			help: 'Surah name translated according to the project’s translations. Defaults to English.'
		},
		arabic: { label: 'Reciter in Arabic', help: 'Name of the project’s reciter in Arabic.' },
		reciter: { label: 'Reciter name', help: 'Name of the project’s reciter in Latin letters.' },
		speaker: { label: 'Speaker name', help: 'Name of the speaker in Latin letters.' },
		speakerArabic: { label: 'Speaker in Arabic', help: 'Name of the speaker in Arabic.' },
		id: { label: 'Catalog ID', help: 'Number assigned to this person in the app’s catalog.' },
		number: { label: 'Verse number', help: 'Number of the verse associated with this subtitle.' },
		br: { label: 'Line break', help: 'Start a new line in the displayed text.' },
		language: {
			label: 'More languages',
			help: 'Translate the surah name into this language, regardless of the project’s translations.'
		}
	},
	saveStylesTooltip: 'Save styles and explore community presets',
	presetsLabel: 'Presets',
	chooseTarget: 'Choose a target',
	subtitlesSelected:
		'{count:number} {{count:subtitle|subtitles}} selected. Styles apply only to the selection.',
	clearSelection: 'Clear selection',
	visualMerge: 'Visual merge',
	visualMergeDescription: 'Merge only the on-screen rendering.',
	arabic: 'Arabic',
	translation: 'Translation',
	both: 'Both',
	unmergeGroup: 'Unmerge Group',
	videoClipsSelected:
		'{count:number} media {{count:clip|clips}} selected. Overlay and video frame styles apply only to the selection.',
	cannotEditGlobalWithSelection:
		'You cannot edit global styles when subtitle clips are selected. Clear the selection to edit global styles.',
	customText: 'Custom Text',
	customImage: 'Custom Image',
	resetOverrideSelection: 'Reset override for selection',
	loadingFonts: 'Loading fonts...',
	errorLoadingFonts: 'Error loading fonts: {error}',
	searchFonts: 'Search fonts...',
	noFontsFound: 'No fonts found',
	importFontFromFile: 'Import from file',
	fontFiles: 'Font files',
	fontImportError: 'This font file could not be imported.',
	usePreviewCursorTime: 'Use preview cursor time',
	arabicCalligraphyUnavailable: 'Standard Arabic text',
	presetNameLabel: 'Name',
	presetNamePlaceholder: 'Clean Quran style',
	authorLabel: 'Author',
	authorPlaceholder: 'Your name',
	tagsPlaceholder: 'clean, subtitle, bold',
	descriptionPlaceholder: 'Shortly describe where this style works best.',
	styleOverlaysToInclude: 'Style overlays to include',
	likePreset: 'Like preset',
	downloadAndApply: 'Download and apply',
	minimalQuran: 'Minimal Quran'
} as const;
