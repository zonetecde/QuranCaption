export default {
	aiSemanticSplit: 'AI split',
	aiSemanticSplitAssistant: 'AI Meaning-Aware Split Assistant',
	aiSemanticSplitDescription:
		'Let your text AI provider choose natural Arabic chunk boundaries within the word limit.',
	aiSemanticSplitExplanation:
		'Only subtitles above the selected word limit are sent. The AI returns indexed boundaries without rewriting any Quran text.',
	resultingChunks: 'Resulting chunks',
	aiSemanticSplitRunDescription:
		'The AI receives every indexed Arabic word and returns the most meaningful valid chunk endings.',
	runAiSemanticSplit: 'Run AI split',
	runningAiSemanticSplit: 'Running AI split...',
	aiSemanticSplitInProgress: 'AI split in progress',
	latestAiSemanticSplitRun: 'Latest AI split run',
	aiSemanticSplitStarting:
		'Starting AI split for {segments:number} {{segments:segment|segments}} across {batches:number} {{batches:batch|batches}}.',
	aiSemanticSplitBatchQueued:
		'{label}: {segments:number} {{segments:segment|segments}}, {words:number} {{words:word|words}}.',
	aiSemanticSplitAppliedSegments:
		'Applied meaningful splits to {applied}/{total:number} {{total:segment|segments}}.',
	aiSemanticSplitRunSummary:
		'{successful}/{total:number} {{total:segment|segments}} processed, {splits:number} {{splits:split|splits}} applied, {failed:number} {{failed:segment|segments}} had issues.',
	aiSemanticSplitCompletedWithIssues: 'AI split completed with issues. See the activity log.',
	aiSemanticSplitApplied: '{count:number} meaning-aware {{count:split|splits}} applied.',
	aiSemanticSplitMissingWbw:
		'{count:number} {{count:subtitle|subtitles}} will not be split because their word-by-word timestamps are missing.',
	splitWbwRequired: 'This will only work with subtitles that have word-by-word timestamps.',
	waqfDescription:
		'Segments without a waqf mark stay as-is, even if they exceed word/duration limits.'
} as const;
