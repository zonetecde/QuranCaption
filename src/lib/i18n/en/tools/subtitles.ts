export default {
	shiftAllSubtitles: 'Shift All Subtitles',
	mergeAllSubtitles: 'Merge All Subtitles',
	mergeVerseScope: 'Merge scope',
	mergeSameVerse: 'Same verse only',
	mergeAcrossVerses: 'Across verses',
	importSrtTranslation: 'Import SRT translation',
	srtFileFilter: 'SRT subtitle files',
	srtImportSuccess:
		'Imported "{fileName}" and matched {count:number} project {{count:subtitle|subtitles}}.',
	srtImportError: 'Could not import the SRT translation.',
	srtNoSubtitles: 'This project has no Quran subtitles to translate.',
	srtNoMatches: 'No SRT subtitles could be matched to this project.',
	shiftDescription: 'Move all subtitles forward or backward in time',
	shiftBody:
		'Move all subtitles forward or backward by a specified amount. Use positive values to move right, negative to move left.',
	backward: 'Backward (Left)',
	forward: 'Forward (Right)',
	shiftAmount: 'Shift Amount',
	applyFromTime: 'Apply from time (seconds)',
	usePlayhead: 'Use playhead',
	subtitlesBeforeTimeStay:
		'Subtitles starting before this time stay put. Only subtitles at or after this time will be shifted.',
	readyToApply: 'Ready to apply changes.',
	applyShift: 'Apply Shift',
	enterValidShiftAmount: 'Please enter a valid shift amount.',
	subtitlesShifted: 'Subtitles shifted by {amount} {unit} to the {direction}{scope}.',
	selectAyahRange: 'Select Ayah Range',
	selectAyahRangeDescription: 'Keep only a selected range of Quran Ayahs',
	ayahsAvailable: ' Ayahs',
	selectAyahRangeHint: 'Choose the first and last Ayah to keep.',
	cropToAyahRange: 'Crop to Ayah Range',
	cropToAyahRangeConfirm:
		'The audio and video will be cropped to {range}. Subtitles and timeline elements outside this Ayah range will be deleted. Continue?',
	noQuranSubtitlesToCrop: 'No Quran subtitles are available to crop.',
	noAyahRangeSelected: 'Select at least one Ayah to keep.',
	ayahRangeCropSuccess: 'Project cropped to the selected Ayah range.',
	shiftPreview: 'Subtitles to move: {count} of {total}. Make sure none will start before 0:00.'
} as const;
