export default {
	prepareMethod: 'Prepare this method',
	prepareMethodCloudDesc: 'No local installation is required.',
	prepareMethodLocalV2Desc:
		'Install the required local packages and configure your Hugging Face token.',
	prepareMethodLegacyDesc: 'Install the legacy local dependencies.',
	cloudMethodDescription: 'This method runs remotely and does not need local Python packages.',
	huggingFaceTokenLabel: 'Local model download token',
	hfTokenRequiredHint: 'Required for the private local Quranic Universal Aligner models.',
	updateToken: 'Update token',
	setToken: 'Set token',
	clearToken: 'Clear token',
	requiredLocalPackages: 'Required local packages',
	checkingLocalEngines: 'Checking local engines in background...',
	chooseMethodLabel: 'Choose a method',
	chooseMethodDesc:
		'Pick the simplest method for your situation. You can still change advanced options later.',
	quranicUniversalAlignerLabel: 'Quranic Universal Aligner',
	bestOverallQuality: 'Best overall quality and easiest setup',
	usesOfficialRemote:
		'Uses the official Quranic Universal Aligner remotely. Recommended for most users.',
	privateLocalQuranicAlignerLabel: 'Private Local Quranic Universal Aligner',
	bestLocalAccuracy: 'Best local accuracy',
	privateLocalQuranicAlignerDetail:
		'Runs on your machine with the private local Quranic Universal Aligner stack. Requires Python setup and a Hugging Face token.',
	quranwordtimingLabel: 'Quran Karim words alignment',
	quranwordtimingDesc: 'Ayahs Aligner - No Internet Required',
	quranwordtimingDetail: 'Offline Quranic speech recognition and word-by-word timestamp alignment.',
	quranwordtimingDownloadSizeHint:
		'One-time download: ~150 MB (~75 MB packages + ~74 MB models). Operates completely offline afterwards.',
	offlineLabel: 'Offline',
	advancedLabel: 'Advanced',
	importHuggingFaceJson: 'Import Hugging Face JSON',
	importMultiAlignerJson: 'Import Multi-Aligner JSON',
	importMultiAlignerJsonDesc:
		'Paste or drop a JSON export generated outside the app, then apply it directly to your timeline.',
	quranMultiAlignerExport: 'Quran Multi-Aligner export',
	openHuggingFaceSpace: 'Open Hugging Face Space',
	dragAndDropJsonFile: 'Drag and drop your `.json` file in the app window',
	browseJsonFile: 'Browse JSON file',
	loadedFileLabel: 'Loaded file',
	rawJsonContentLabel: 'Raw JSON content',
	pasteJsonContentPlaceholder: 'Paste JSON export content here',
	tokenRequiredHint: 'This method requires a valid Hugging Face token before it can run.',
	legacyV1ReviewHint: 'Legacy V1 is an older fallback pipeline with lower alignment quality.',
	noAudioDetectedWarning: 'No audio clip was detected in the current timeline.'
} as const;
