export default {
	referenceDetection: {
		title: 'Detect quotes and Quran verses',
		description: 'Review AI suggestions before adding quotations and Quran passages.',
		quran: 'Quran quotations',
		citations: 'Other quotations',
		start: 'Find quotations',
		analyzing: 'Analyzing quotations and context',
		apply: 'Apply selected annotations',
		applyAll: 'Apply all detected annotations',
		before: 'Before',
		after: 'After',
		confirmed: 'Confirmed',
		uncertain: 'Needs review',
		rejected: 'Rejected',
		noResults: 'No quotations were found.',
		preview: 'Subtitle preview',
		proposals: 'Proposals',
		selectProposal: 'Select proposal',
		complete: 'Annotations applied. You can undo this change.',
		notice:
			'AI evaluates context, may reject local Quran matches and may discover new ones. Ordinary religious expressions are not automatically treated as Quran quotations. Detecting reported speech does not authenticate its attribution.',
		preserved:
			'Subtitle timing, gaps and existing annotations are preserved. Check the translation of any text split by a new annotation.',
		skipped: 'Parts with custom inline styles or word mappings are protected.',
		keyRequired: 'Add an API key in Text AI settings to detect quotations.',
		chooseCategory: 'Select at least one quotation category.',
		noText: 'No editable subtitle text was found.',
		corpusError: 'Unable to load the Quran corpus. Try again or disable Quran detection.',
		requestError: 'The text AI request failed. Check your key, endpoint, model and account quota.',
		invalidResponse:
			'The AI returned invalid quotation ranges or omitted a candidate verdict. Nothing was applied.',
		sourceChanged:
			'The project or subtitles changed. Run detection again before applying annotations.',
		unverifiedQuran:
			'This Quran reference could not be matched to the transcribed words. It cannot be applied automatically.',
		overlappingProposal: 'This range overlaps another confirmed proposal. Review it manually.',
		invalidSelection: 'Only confirmed, non-overlapping proposals can be applied.'
	}
} as const;
