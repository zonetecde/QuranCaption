export default {
	subtitleCorrection: {
		convertArabicPhonetics: 'Convert phonetic Arabic to Arabic text',
		convertArabicPhoneticsDescription:
			'Convert only genuine Arabic sentences or clauses. Keep isolated words, names and expressions within sentences in another language in their original script.',
		warningsTitle: 'Transcription passages to verify',
		warningsDescription:
			'Each passage includes the AI’s best contextual guess, even when uncertain. Listen, edit it if needed, then confirm. These subtitles remain yellow and marked for review after applying a proposal or closing this window.',
		confirmCorrection: 'Confirm correction',
		warningText: 'Contextual guess — needs verification',
		title: 'Correct transcription errors',
		description: 'Find obvious speech-to-text mistakes, then listen and choose what to correct.',
		start: 'Find likely errors',
		analyzing: 'Checking transcription and context',
		introTitle: 'A second look at your transcript',
		introDescription:
			'AI reads your subtitles in context, suggests clear corrections and always proposes a reconstruction for garbled passages, flagged for review.',
		conservative: 'Only clear mistakes',
		conservativeDescription:
			'Unusual wording, dialect, names and stylistic choices are left alone when there is any doubt.',
		reviewTitle: 'Review corrections',
		reviewDescription: 'Compare each suggestion and listen to the original before approving.',
		listen: 'Play subtitle audio',
		pause: 'Pause subtitle audio',
		listenHint: 'Playback stops at the end of the subtitle.',
		noAudio: 'No timeline audio is available for this subtitle.',
		original: 'Original transcription',
		corrected: 'Suggested correction',
		select: 'Select correction',
		selected: 'Selected corrections',
		apply: 'Apply selected corrections',
		applyAll: 'Apply all corrections',
		noResults: 'No obvious transcription errors found',
		noResultsDescription: 'No changes were suggested. Your subtitles are unchanged.',
		complete: 'Corrections applied. You can undo this change.',
		notice: 'AI suggests changes from text only. Listen to confirm the words actually spoken.',
		preserved:
			'Subtitle timing and existing translations are kept. Word timing is preserved for one-to-one corrections; otherwise word alignment is reset.',
		skipped:
			'Subtitles with multiple parts, quotations, Quran passages, custom styles, word mappings or visual merges are protected.',
		keyRequired: 'Add an API key in Text AI settings to find transcription errors.',
		noText: 'No editable subtitle text was found.',
		requestError: 'The text AI request failed. Check your key, endpoint, model and account quota.',
		invalidResponse: 'The AI returned invalid corrections. Nothing was applied.',
		sourceChanged:
			'The project or subtitles changed. Run the analysis again before applying corrections.',
		invalidSelection: 'Select valid corrections from the current analysis.'
	}
} as const;
