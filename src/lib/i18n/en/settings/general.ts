export default {
	userInterface: 'User interface',
	editorPanelScale: 'Interface size',
	editorPanelScaleDescription:
		'Adjust the size of supported interface elements throughout the app.',
	settings: 'Settings',
	customizeExperience: 'Customize your experience, shortcuts, and backups',
	notifications: 'Notifications',
	aiKey: 'AI Key',
	apiKeys: 'API Keys',
	showTimelineVideoThumbnails: 'Show video thumbnails in the timeline',
	showTimelineVideoThumbnailsDescription:
		'Extract and display video frames inside timeline clips. Disable this to reduce CPU and disk usage.',
	projectCategories: 'Project categories',
	projectCategoriesDescription:
		'Choose the categories available when creating or editing a project.',
	newProjectCategory: 'New category',
	addCategory: 'Add',
	deleteCategory: 'Delete category',
	categoryCannotBeEmpty: 'The category cannot be empty.',
	categoryAlreadyExists: 'This category already exists.',
	categoryInvalidCharacters: 'The category contains invalid characters.',
	defaultExportFileName: 'Default export file name',
	defaultExportFileNameDescription:
		'Customize the format used when the Video File Name field is left empty.',
	defaultYouTubeMetadata: 'Default YouTube metadata',
	defaultYouTubeMetadataDescription:
		'Pre-fill YouTube uploads. Leave the title empty to use the exported file name.',
	defaultYouTubeTitle: 'Default video title',
	defaultYouTubeDescription: 'Default video description',
	fileNamePlaceholders: 'Available placeholders',
	placeholderProjectName: 'Project name',
	placeholderReciter: 'Reciter name',
	placeholderVerseRange: 'Exported verse range',
	placeholderSurah: 'Comma-separated names of the surahs in the export',
	placeholderSurahNumber: 'Comma-separated surah numbers in the export',
	about: 'About',
	desktopNotifications: 'Desktop notifications',
	showOsNotifications:
		'Show OS notifications when video exports, AI segmentation, or AI trimming finish.',
	taskbarAttention:
		'The taskbar attention signal stays enabled even when desktop notifications are off.',
	failedToCopyError: 'Failed to copy error',
	closeExportMonitor: 'Close export monitor',
	cancelExport: 'Cancel Export',
	updateAvailable: 'Update Available',
	changelog: 'Changelog',
	aboutDescription:
		'Quran Caption is a desktop application that transforms Quranic recitations into beautifully captioned videos. It combines audio processing with Quranic text to create professional-quality subtitled videos for sharing, learning, and dawah.',
	versionLabel: 'Version {version}',
	restartTutorial: 'Restart Tutorial',
	defaultValues: 'Default Values',
	defaultValuesDescription: 'Choose the values used automatically when a field is left empty.',
	videoExportFinished: 'Video export finished',
	videoExportFailed: 'Video export failed',
	unableToOpen: 'Unable to open {label}.'
} as const;
