export default {
	speechToText: {
		aiTools: 'AI tools',
		tashkeelTitle: 'Add tashkeel (harakat)',
		tashkeelHint: 'Vocalize Arabic subtitles and quotations',
		tashkeelDescription:
			'AI adds vowel marks to the original Arabic text and quotations. Quran passages and translations stay unchanged. Review the result for accuracy.',
		tashkeelEmpty: 'No Arabic text or quotations were found outside Quran passages.',
		tashkeelKey: 'Add your API key in Text AI settings to use this option.',
		tashkeelInvalid: 'The reply must keep every fragment in order and only add Arabic vowel marks.',
		title: 'Automatic transcription',
		description: 'Transcribe a timeline audio clip with your own Groq or ElevenLabs account.',
		provider: 'Provider',
		model: 'Model',
		maxDuration: 'Max duration (seconds)',
		transcribeInBatches: 'Send audio in batches',
		batchDuration: 'Audio batch duration (seconds)',
		batchesHint: 'Useful for long videos.',
		invalidBatchDuration:
			'Choose a whole number of seconds between 30 and 600 for each audio batch.',
		waiting: 'Rate limit reached. Waiting before retrying…',
		audioTooLarge:
			'The audio exceeds the provider’s file size limit. Enable batches or reduce their duration.',
		paddingBefore: 'Padding before (ms)',
		paddingAfter: 'Padding after (ms)',
		paddingHint:
			'Padding uses available silence only. Consecutive subtitles keep their shared boundary.',
		invalidPadding: 'Choose a non-negative whole number of milliseconds for each padding value.',
		preferences: 'Subtitles preferences',
		rearrangeTitle: 'Rearrange subtitles by meaning',
		rearrangeDescription:
			'Choose your preferences, then review the proposed subtitle boundaries before applying them.',
		rearrangePreviewDescription:
			'Compare the affected subtitles before and after the proposed rearrangement.',
		rearrangeApplyAll: 'Apply all proposed changes',
		rearrangeNoChanges: 'No subtitle changes were proposed.',
		rearrangeAction: 'Rearrange subtitles',
		rearranging: 'Rearranging subtitles by meaning',
		rearrangeSkipped:
			'Some clips were kept unchanged because word timings are missing or inconsistent, or because they contain custom styling or visual merges.',
		rearrangeNoTimings: 'No editable subtitles with reliable word timestamps were found.',
		rearrangeSourceChanged:
			'The subtitles or project changed during processing. No rearrangement was applied.',
		rearrangeOverlap: 'Resolve overlapping or invalid subtitle timings before rearranging.',
		rearrangeProviderError:
			'The text AI request failed. Check your API key, endpoint, model and account quota.',
		rearrangeNotice:
			'Empty intervals are preserved. Measured pauses of one second or more are mandatory breaks. Review translations after rearranging subtitles.',
		rearrangeKeyRequired: 'Add an API key in Text AI Settings to enable subtitle rearrangement.',
		additionalPreferences: 'Additional preferences',
		additionalPreferencesHint: 'For example: keep poetic lines together or prefer short sentences.',
		keyHelp: 'How do I get an API key?',
		groqKeyStep1:
			'Groq offers free transcription. Open Groq Console and sign in or create an account.',
		groqKeyStep2: 'In API Keys, select Create API Key and give your key a name.',
		groqKeyStep3: 'Create the key and copy the displayed value.',
		elevenLabsKeyStep1:
			'ElevenLabs is paid but offers more accurate transcription than Groq. Open ElevenLabs and sign in or create an account.',
		elevenLabsKeyStep2: 'Go to Developers, then API Keys, and create a new key.',
		elevenLabsKeyStep3:
			'Give your key a name, enable the Speech to Text permission, then create and copy the key.',
		keyPasteStep: 'Paste the key into the API key field. It is saved automatically.',
		transcriptKeySettings: 'Transcription key settings',
		keyRequired: 'Add an API key for the selected provider in Settings > Transcription keys.',
		overwriteConfirm:
			'This timeline already contains subtitles. Replace all existing subtitles with a new transcription? The existing subtitles will be kept if transcription fails. You can undo the replacement.',
		openKeysPage: 'Open API keys page',
		containsArabicTerms: 'The audio may also contain Arabic terms',
		languageHint:
			'Leave empty for automatic detection, or enter a language code such as ar, fr or en.',
		textAiSettings: 'Text AI settings',
		start: 'Transcribe and add subtitles',
		transcribing: 'Transcribing audio',
		segmenting: 'Segmenting subtitles',
		complete: 'Subtitles added to the project.',
		noSpeech: 'No speech was found in this audio clip.',
		invalidTimings: 'The provider did not return usable word timestamps.',
		invalidBoundaries: 'The AI returned invalid subtitle boundaries.',
		invalidLimits: 'Choose 1-50 words and a duration of 1-30 seconds.',
		invalidKey: 'Enter a valid API key for the selected transcription provider.',
		rateLimit: 'The provider quota or rate limit was reached. Try again later or check your plan.',
		audioError: 'Unable to extract audio. Check the source file and FFmpeg installation.',
		providerError: 'The transcription provider request failed. Check your connection and account.',
		sourceChanged:
			'The project, audio clip or subtitles changed during processing. No transcription was applied.',
		overlap:
			'This audio range already contains subtitles. Choose a clip without overlapping subtitles.',
		noAudio: 'Add an audio clip to the timeline first.',
		selectAudio: 'Timeline audio clip',
		saved: 'Settings saved.',
		cancelHint:
			'Cancellation prevents adding subtitles and stops subsequent requests. A request already sent may still complete and be billed.',
		saveError: 'Unable to save your transcription settings.'
	}
} as const;
