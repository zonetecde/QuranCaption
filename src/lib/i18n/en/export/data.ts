export default {
	exportFolder: 'Export Folder',
	exportFolderDescription: 'Choose where your exported files will be saved.',
	exportSubtitlesButton: 'Export Subtitles',
	exportSubtitlesButtonDescription: 'Generate subtitle files with your selected configuration',
	exportProjectData: 'Export Project Data',
	exportProjectDataDescription:
		'Export your project configuration as a standalone JSON file without its media assets.',
	includeProjectAssets: 'Include project assets',
	includeProjectAssetsDescription:
		'Package your local audio, video, image, and other project assets in a .qc file.',
	exportProjectPackage: 'Export Project Package',
	exportProjectPackageDescription: 'Export your project configuration and assets as a .qc package.',
	whatsIncluded: "What's Included",
	projectSettings: 'Project Settings',
	projectSettingsDescription: 'All your project configuration, dimensions, and export preferences.',
	subtitleData: 'Subtitle Data',
	subtitleDataDescription: 'All subtitle clips, translations, and verse references.',
	customElements: 'Custom Elements',
	customElementsDescription: 'Custom text clips, styling overrides, and background configurations.',
	projectAssets: 'Project Assets',
	projectAssetsDescription: 'Local audio, video, image, and other assets used by this project.',
	limitations: 'Limitations',
	mediaFilesNotIncluded: 'Media Files Not Included',
	mediaFilesNotIncludedDescription:
		'Audio, video, image, and other files you imported from your device are not included. Only file names and source URLs are stored.',
	projectAssetsIncluded: 'Project Assets Included',
	projectAssetsIncludedDescription:
		'The .qc package contains your project configuration and its local assets.',
	exportProjectDataButton: 'Export Project Data',
	exportProjectDataButtonDescription:
		'Generate a JSON file containing your entire project configuration',
	exportProjectPackageButtonDescription:
		'Generate a .qc file containing your entire project and its assets',
	exportSubtitlesJsonButton: 'Export Subtitles JSON',
	exportSubtitlesJsonButtonDescription:
		'Generate a compact word-level JSON for edited Quran subtitle segments'
} as const;
