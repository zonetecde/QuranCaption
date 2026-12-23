export default {
	hifzRepetition: 'Hifz Repetition',
	hifzDescription: 'Repeat existing subtitles and generate matching audio',
	hifzBody:
		'Turn your existing subtitles into a customizable Hifz track with standard or linked repetitions.',
	standardSequence: 'Standard repetition',
	standardSequenceHelp:
		'Repeats each selected verse or subtitle independently using the repeat count.',
	linkedSequence: 'Linked / cumulative',
	linkedSequenceDescription:
		'Builds transitions such as V1, V1+V2, V2, V2+V3. Counts, linked group size, and full passes are configurable.',
	individualRepeatCount: 'Individual block repeats',
	individualRepeatCountHelp: 'Number of times each individual verse or subtitle block is played.',
	firstLastRepeatCount: 'First / last',
	firstLastRepeatCountHelp: 'Number of repetitions for the first and last individual blocks.',
	linkedBlockSize: 'Linked size',
	linkedBlockSizeHelp: 'Number of consecutive blocks combined in each linked transition.',
	linkedRepeatCount: 'Linked repeats',
	linkedRepeatCountHelp: 'Number of times each linked group is played.',
	playFullAtStart: 'Full sequence at start',
	playFullAtStartHelp: 'Plays all included subtitles once before the practice sequence.',
	playFullAtEnd: 'Full sequence at end',
	playFullAtEndHelp: 'Plays all included subtitles once after the practice sequence.',
	pauseBetweenRepeats: 'Pause between same-block repeats',
	pauseBetweenRepeatsHelp:
		'Adds silence between repetitions of the same block, as a multiple of its duration.',
	pauseBetweenGroups: 'Pause between blocks',
	pauseBetweenGroupsHelp:
		'Adds silence after each block or linked group, as a multiple of its duration.',
	repetitionSelection: 'Subtitles included in practice repetitions',
	repetitionSelectionDescription:
		'Unchecked items are not practiced. Standard mode keeps them once; linked mode includes them only in enabled full passes.',
	repeatEachVerse: 'Repeat each verse',
	repeatEachSubtitle: 'Repeat each subtitle',
	generatingHifzAudio: 'Generating Hifz audio...',
	repeatCount: 'Repeat count',
	silenceDescription: 'Each pause is a multiplier of the block duration (0 disables it).',
	keepVisualMerges: 'Keep visual merges',
	keepSubtitlesVisible: 'Keep subtitles visible during pause intervals',
	stretchCompleteSubtitles: 'Stretch complete subtitles across repeated cycles',
	noAudioFoundSilentHifz: 'No audio found. A silent Hifz track will be generated.',
	addSubtitlesBeforeHifz: 'Add subtitles before generating a Hifz track.',
	generateHifz: 'Generate Hifz',
	hifzTrackGenerated: 'Hifz track generated with {count:number} {{count:subtitle|subtitles}}.',
	hifzConfirmationMessage:
		'This will create a new track with repeated subtitles. Existing subtitles will not be modified.',
	keepVisualMergesHint:
		'Keep merged Arabic text and translations together when the group can be repeated safely.',
	keepSubtitlesVisibleHint:
		'Keep each subtitle visible during the following pause. Turn off to leave a gap between repetitions.',
	stretchCompleteSubtitlesHint:
		'Show one continuous subtitle across repetitions when merging is possible. Excludes partial verses and verses split across several subtitles.'
} as const;
