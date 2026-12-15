export default {
	translateVideoWithAi: 'Translate video with AI',
	aiTranslationTitle: 'AI video translation',
	aiTranslationScope: 'Subtitles to translate',
	aiTranslationScopeMissing: 'Missing, failed and flagged translations',
	aiTranslationScopeAi: 'Missing, failed, flagged and AI translations',
	aiTranslationScopeAll: 'All translations, including manual translations',
	aiTranslationPreferences: 'Additional preferences',
	aiTranslationSalawatSymbol: 'Write prayers on the Prophet as ﷺ',
	aiTranslationSalawatSymbolHint:
		'When disabled, the AI writes the prayers in full in the target language.',
	aiTranslationPreferencesHint:
		'For example: use simple French, or spell the name Yusuf as Yousouf.',
	aiTranslationAdvanced: 'Advanced options',
	aiTranslationStop: 'Stop after current requests',
	aiTranslationStopping: 'Stopping after current requests…',
	aiTranslationStopped: 'Translation stopped. Completed translations have been kept.',
	aiTranslationStopHint:
		'Requests already sent may finish and be billed. No further batches will start.',
	aiTranslationPreview: 'Translation preview',
	aiTranslationWaiting: 'Translating… The text will appear once this batch is validated.',
	aiTranslationSourceChanged:
		'The project or subtitles changed during translation. Run the translation again.',
	aiTranslationOpenSettings: 'Open Text AI settings',
	aiTranslationSubtitle: 'Translate the structured subtitles into {language}.',
	aiTranslatedStatus: 'AI translated',
	manuallyTranslatedStatus: 'Manually translated',
	percentageTranslated: 'Percentage translated:',
	aiTranslationEligibleCount: '{count:number} {{count:subtitle|subtitles}} ready to translate',
	aiTranslationIslamicTerms: 'Arabic Islamic terminology',
	aiTranslationIslamicTermsDescription:
		'Choose how technical Arabic terms should appear throughout the translation.',
	aiTranslationTermsTranslated: 'Translated term only — jurisprudence',
	aiTranslationTermsBoth: 'Translated term + Arabic term — jurisprudence (fiqh)',
	aiTranslationTermsTransliterated: 'Arabic term only — fiqh',
	aiTranslationNoEligible: 'No subtitle currently matches the selected options.',
	aiTranslationOverwriteManualQuran: 'Overwrite manual Quran translations',
	aiTranslationStart: 'Translate video',
	aiTranslationPreparing: 'Preparing structured batches...',
	aiTranslationBatchProgress: 'Translating batch {current} of {total}...',
	aiTranslationCompleted: '{count:number} {{count:subtitle|subtitles}} translated successfully.',
	aiTranslationFailed: '{count:number} {{count:subtitle|subtitles}} could not be translated.',
	aiTranslationProviderMissing:
		'Configure the text AI endpoint, model, and API key in Settings first.',
	aiTranslationNeedsReview:
		'Some passages need verification. The editor now shows only translations to review.',
	aiTranslationUnclearOutput:
		'The AI returned an uncertainty note instead of a usable translation. Check the source wording and translate this passage again.'
} as const;
