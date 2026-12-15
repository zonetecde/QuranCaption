export default {
	translationAdded:
		'The translation {author} is already added. Do you want to reset it? Your current translations for this author will be cleared.',
	translationResetConfirm:
		'Are you sure you want to reset the translation for {author}? This will discard your manual edits and reload from the original source.',
	translationRemoveConfirm:
		'Are you sure you want to remove the translation for {author}? All manual edits and AI translations for this author will be lost.',
	translationNoStyles:
		'Your project translation "{name}" doesn’t have styles yet. Would you like to copy styles from another translation?',
	configureAiKeyFirst: 'Configure your AI API key in Settings > AI Key first.',
	configureTextAiFirst: 'Configure your text AI endpoint in Settings > AI Key first.',
	noEligibleVerseBatch: 'No eligible verse batch was found for the selected range.',
	liveResponseCopied: 'Live response copied.',
	checkedSegmentsNoErrors: 'Checked {count} translation segment(s). No errors found.',
	enterTranslationHere: 'Enter your translation here... (use \\n for line break)',
	streamingResponsePlaceholder: 'Streaming response will appear here...',
	translationText: 'Translation text',
	searchTranslations: 'Search translations...',
	resetTranslation: 'Reset Translation',
	resetInlineStylesConfirm:
		'Are you sure you want to reset all inline styles? This will remove all custom text formatting.',
	aiTrimmedSegments: 'AI trimmed {count} translation segments.',
	translation: 'Translation',
	resetAllStylesConfirm: 'Are you sure you want to reset all styles to their default values?',
	txtImportSuccess: 'TXT translation imported successfully ({count} verses from surah {surah}).',
	failedToAddTranslations: 'Failed to add translations to project',
	failedToImportTxt: 'Failed to import translation from txt.',
	addTranslation: 'Add Translation',
	addTranslationHeading: 'Add Translation',
	searchLanguagesOrAuthors: 'Search languages or authors...',
	surahAndVerse: 'Surah {surah}, Verse {verse}',
	pleaseSelectTranslations: 'Please select one or more translations to continue',
	add: 'Add',
	availableTranslations: 'Available Translations',
	statusLabel: 'Status:',
	searchVerse: 'Search verse...'
} as const;
