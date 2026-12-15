export default {
	exportPerformance: 'Export Performance',
	chooseCpuUsage:
		'Pick the profile that matches your goal: faster tests, cleaner final exports, or lower CPU usage.',
	videoCodec: 'Video codec',
	h264Compatibility: 'H.264 - best compatibility',
	h265SmallerFiles: 'H.265 / HEVC - smaller files',
	videoCodecDescription:
		'H.265 can reduce file size, but H.264 remains the most compatible option. Transparent exports use their own codec.',
	parallelCaptureWorkers: 'Parallel capture workers',
	fastest: 'Fastest',
	balanced: 'Balanced',
	balancedDescription:
		'Uses GPU encoding for faster exports, but may cause slight visual distortions.',
	lowCpu: 'Max Quality',
	lowCpuDescription:
		'Guarantees the best quality using CPU-only software encoding, but exports more slowly.',
	fileNotFound: 'File not found',
	exportedFileNotFound:
		'The exported file could not be found. It might have been moved or deleted.',
	overwriteExistingVideo:
		'An exported video with the same name already exists. It will be overwritten. Continue?'
} as const;
