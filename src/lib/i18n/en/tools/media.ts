export default {
	mediaSpeed: 'Change media speed',
	mediaSpeedDescription: 'Slow down or speed up an audio or video asset or timeline clip.',
	mediaSpeedScale: '−3: 3× slower · 0: normal · +3: 3× faster',
	mediaSpeedHint:
		'A new file is added to Assets. A selected timeline clip uses it and adjusts its duration.',
	mediaSpeedAdaptSubtitles: 'Adapt subtitles to the new audio duration',
	mediaSpeedSuccess: 'Speed-adjusted media added to the project.',
	mediaSpeedFailed: 'Failed to change media speed: {error}',
	assetTrimmer: 'Asset Trimmer',
	trimmerDescription: 'Trim audio or video assets without affecting the original',
	selectAsset: 'SELECT ASSET',
	chooseAudioOrVideo: 'Choose an audio or video file...',
	startTime: 'START TIME',
	endTime: 'END TIME',
	totalDurationToTrim: 'Total duration to trim:',
	trimAsset: 'Trim Asset',
	pleaseSelectAsset: 'Please select an asset',
	startTimeMustBeLess: 'Start time must be less than end time',
	endTimeExceedsDuration: 'End time exceeds asset duration',
	assetTrimmedSuccess:
		'Asset trimmed successfully! The trimmed version has been added to the project.',
	failedToTrim: 'Failed to trim asset: {error}'
} as const;
