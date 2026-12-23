export default {
	alignmentStage: {
		checking: 'Checking Hugging Face account',
		waitingServer: 'Waiting for the server to respond',
		preparing: 'Preparing audio',
		uploading: 'Uploading audio',
		uploaded: 'Upload complete',
		queued_gpu: 'Waiting for GPU',
		queued_cpu: 'Waiting for CPU',
		segmenting: 'Finding recitation boundaries',
		transcribing: 'Transcribing recitation',
		matching: 'Matching Quran verses',
		timing_words: 'Timing each word',
		building: 'Building results',
		splitting: 'Creating one subtitle per verse',
		processing: 'Processing audio'
	}
} as const;
