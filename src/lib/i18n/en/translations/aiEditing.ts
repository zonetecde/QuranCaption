export default {
	aiBoldStarting: 'Starting AI Bold for {segments} segment(s) across {batches} batch(es).',
	aiBoldSegments: 'Applied AI bold to {applied}/{total} segment(s).',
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
	trimStarting: 'Starting advanced trim for {verses} verse(s) across {batches} batch(es).',
	trimBatchQueued: '{label}: {verses} verse(s), {words} words.',
	trimAligned: 'Applied {applied}/{total} fully aligned verse(s), {segments} aligned segment(s).',
	trimBatchRejected: 'No verse from this batch passed validation.',
	trimRemappingFailed:
		'{count} segment(s) were kept but marked AI Error because word range remapping failed.',
	trimSummary:
		'{successful}/{total} batch(es) were fully successful. {segments} segment(s) were set by AI, {errors} segment(s) were marked AI Error and need review, and {failed} verse(s) had issues overall.',
	noEligibleVersesTitle: 'No eligible verses',
	trimAlreadyComplete: 'The selected edition already looks complete for advanced trimming.',
	latestRunRecap: 'Latest Run Recap',
	fullySuccessfulBatches: 'Fully Successful Batches',
	aiSetSegments: 'Segments Set By AI',
	aiErrorSegments: 'AI Error Segments To Review',
	rejectedVerses: 'Rejected Verses At Validation',
	cleanVersesHint: 'verse(s) were applied cleanly as `AI Trimmed`.',
	problemVersesHint:
		'verse(s) had validation or remapping issues. Check the activity log below for the exact reason.',
	running: 'Running...',
	runAdvancedAiTrimming: 'Run Advanced AI Trimming',
	promptEstimate: 'Approximation based on prompt/output size only.',
	unknownModelCost: 'Cost is unavailable for one or more custom models.',
	reasoningCost: 'Reasoning effort may increase the actual cost.'
} as const;
