export default {
	backupWarning: 'Export history was saved, but its backup could not be updated.',
	mediaInUse:
		'This media is in use by a queued or running export. Wait until it finishes before deleting the file.',
	indexError:
		'Unable to read or save the export history. Check access to the data folder and available disk space.',
	indexRecovered:
		'The export history was recovered from a valid copy. Any damaged data was kept for inspection.',
	downloadsHint: 'All exports are saved in the Downloads folder.',
	exportNotificationChannel: 'Video exports',
	exportKeepOpenCapturing: 'Keep Quran Caption open while frames are being captured.',
	exportCanRunInBackground: 'You can now leave Quran Caption; the export will continue.',
	exportCompletedTapToView: 'Export complete. Tap to view it.',
	exportCancelling: 'Cancelling export',
	openFile: 'Open file',
	shareFile: 'Share file',
	statePending: 'Waiting',
	stateRecording: 'Recording',
	stateAddingAudio: 'Adding audio',
	stateProcessingBackground: 'Preparing background',
	stateRendering: 'Rendering video',
	stateMerging: 'Merging files',
	stateCapturing: 'Capturing frames',
	stateInitializing: 'Initializing',
	stateExported: 'Exported',
	stateError: 'Failed',
	stateCanceled: 'Canceled',
	openExportLogs: 'Open export log file',
	failedToOpenExportLogs: 'Unable to open the export log file. It may not exist yet.',
	capturedFrames: 'Frames captured',
	exportsMonitor: 'Exports Monitor',
	closeExportMonitor: 'Close export monitor',
	exportFolderSizeLabel: 'Export cache:',
	openExportFolder: 'Open export cache folder',
	failedToOpenExportFolder: 'Unable to open the export cache folder',
	clearExportCache: 'Clear Cache',
	exportCacheCleared: '{size:string} MB of temporary export files removed.',
	exportCacheClearIncomplete:
		'{size:string} MB of temporary export files removed. Some files could not be cleared.',
	cancelExport: 'Cancel Export',
	cancelExportConfirm: 'Are you sure you want to cancel this export? Your progress will be lost.',
	fileNotFound: 'File not found',
	exportedFileNotFound:
		'The exported file could not be found. It might have been moved or deleted.',
	errorCopiedToClipboard: 'Error copied to clipboard',
	failedToCopyError: 'Failed to copy error',
	ffmpegUpdateHelp:
		'Your FFmpeg version is too old. Run these commands, then fully restart Quran Caption:',
	memoryHelp:
		'Not enough memory to export. Lower the resolution, remove background video or close other applications.'
} as const;
