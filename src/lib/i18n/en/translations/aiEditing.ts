export default {
	aiBoldStarting:
		'Starting AI Bold for {segments:number} {{segments:segment|segments}} across {batches:number} {{batches:batch|batches}}.',
	aiBoldSegments: 'Applied AI bold to {applied}/{total:number} {{total:segment|segments}}.',
	aiBoldDescription:
		'AI Bold replaces existing inline bold for the processed segments only. Italic and underline remain untouched.',
	aiBoldRunHint:
		'The AI receives Arabic text plus indexed translation words and must return JSON word indexes only.',
	runningAiBold: 'Running AI Bold...',
	runAiBold: 'Run AI Bold',
	aiBoldInProgress: 'AI Bold in progress',
	latestAiBoldRun: 'Latest AI Bold run',
	aiBoldSubtitle:
		'Choose an edition, a time range, and let your text AI provider return only the word indexes to bold.',
	aiBoldNoteHint:
		'This note is saved globally in Settings and appended to the fixed AI instruction. The AI still returns indexes only.',
	includeBoldSegments: 'Include already bolded segments',
	includeBoldSegmentsHint:
		'When enabled, AI Bold can replace bold styling on segments that already contain bold.',
	trimStarting:
		'Starting advanced trim for {verses:number} {{verses:verse|verses}} across {batches:number} {{batches:batch|batches}}.',
	trimBatchQueued:
		'{label}: {verses:number} {{verses:verse|verses}}, {words:number} {{words:word|words}}.',
	trimAligned:
		'Applied {applied}/{total:number} fully aligned {{total:verse|verses}}, {segments:number} aligned {{segments:segment|segments}}.',
	trimBatchRejected: 'No verse from this batch passed validation.',
	trimRemappingFailed:
		'{count:number} {{count:segment was|segments were}} kept but marked “AI Error” because word range remapping failed.',
	trimSummary:
		'Successful batches: {successful}/{total}. Segments set by AI: {segments}. Segments marked “AI Error” to review: {errors}. Verses with issues: {failed}.',
	noEligibleVersesTitle: 'No eligible verses',
	trimAlreadyComplete: 'The selected edition already looks complete for advanced trimming.',
	latestRunRecap: 'Latest Run Recap',
	fullySuccessfulBatches: 'Fully Successful Batches',
	aiSetSegments: 'Segments Set By AI',
	aiErrorSegments: 'AI Error Segments To Review',
	rejectedVerses: 'Rejected Verses At Validation',
	cleanVersesHint: '{count:number} {{count:verse was|verses were}} successfully trimmed by AI.',
	problemVersesHint:
		'{count:number} {{count:verse had|verses had}} validation or remapping issues. See the activity log for details.',
	running: 'Running...',
	runAdvancedAiTrimming: 'Run Advanced AI Trimming',
	promptEstimate: 'Approximation based on prompt/output size only.',
	unknownModelCost: 'Cost is unavailable for one or more custom models.',
	reasoningCost: 'Reasoning effort may increase the actual cost.'
} as const;
