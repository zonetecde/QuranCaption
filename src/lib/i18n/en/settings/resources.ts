export default {
	resources: {
		title: 'Quran resources',
		catalog: 'Translation catalog',
		updated: 'Last update received',
		synced: 'Last sync',
		sync: 'Refresh catalog',
		remove: 'Remove',
		notes: 'Footnotes',
		failure: 'Download failed. Check your connection and retry in Resources.',
		confirm: 'Remove this local copy? Your projects will keep their texts.',
		welcome: 'Welcome to Quran Caption',
		connection:
			'Connect to the internet to complete the initial setup. Installed resources will be available offline.',
		offline: 'No service could be reached. Connect to the internet and try again.',
		hafsFallback:
			'The Madinah Mushaf font is unavailable. You can continue with Hafs and download the font later.',
		mushafFont: 'Madinah Mushaf font',
		reinstallTools:
			'The bundled FFmpeg or FFprobe could not start. Reinstall Quran Caption or install both tools, then try again.',
		previewFailed: 'Could not prepare the translation preview.',
		readings: 'Other readings',
		wbw: 'Word by word',
		credit: 'Quran fonts provided by Quran Foundation.',
		attribution:
			'Keep the publisher, source and version with the unmodified text when republishing.'
	}
} as const;
