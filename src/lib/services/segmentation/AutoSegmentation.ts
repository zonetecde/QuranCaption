// Re-exports depuis les modules spécialisés
// Ce fichier sert de barrel pour préserver la rétrocompatibilité de l'API publique.

export {
	getAutoSegmentationAudioClips,
	getAutoSegmentationAudioInfo,
	getAutoSegmentationAudioDurationS,
	getAutoSegmentationAudioLaneCount,
	checkLocalSegmentationStatus,
	installLocalSegmentationDeps,
	getPreferredSegmentationMode
} from './audio';
export {
	asNonEmptyString,
	asFiniteNumber,
	asBoolean,
	normalizeWordTimestamps,
	normalizeSegmentWords,
	normalizeMfaSegments,
	normalizeImportedSegment,
	parseImportedSegmentationJson,
	parseSegmentationResponseFromThrownError
} from './parsing';
export { parseVerseRef, compareVerseRefs, detectCoverageGapIndices } from './verse-ref';
export { getPredefinedType } from './predefined';
export {
	createEmptySegmentationContext,
	getSegmentWords,
	filterWordsForVerse,
	splitWordsAtReferenceReset,
	buildSubtitleAlignmentMetadata,
	buildStoredAlignedSegment,
	refreshSegmentationContextFromTrack
} from './context';
export {
	getSubtitleClipWordCount,
	getLongSubtitleClips,
	markLongSegmentsForReview,
	clearLongSegmentsReview,
	getSubtitleClipsWithoutWbwTimestamps,
	markSubtitlesWithoutWbwTimestampsForReview,
	clearWbwTimestampReview,
	computeRealignWindow,
	computeMissingWbwTimestamps,
	computeWbwTimestampsForClips,
	computeWbwTimestampsForClipsSliced,
	isWbwTimestampClip
} from './review';
export { scheduleWbwRealign, getAutoRealignStatus } from './auto-realign.svelte';
export {
	splitSubtitleClipLocally,
	automaticSplitSubtitleAtWord,
	subdivideLongSubtitleSegments
} from './split';
export {
	getSegmentationMfaTimestampsSession,
	getSegmentationMfaTimestampsDirect,
	enrichSegmentationResponseWithWordTimestamps
} from './enrichment';
export { applySegmentationResponseToProject } from './apply-segmentation';
export { runAutoSegmentation, runAutoSegmentationForProject } from './run-segmentation';
export { runAutoSegmentationFromImportedJson } from './run-imported';
export { applyPreloadSegmentsToProject } from './run-preload';
export { normalizeSegmentationRiwayah, applySegmentationRiwayahToProject } from './riwayah';
export { runNativeSegmentation } from './run-native';
export { audioNormalizationStatus } from './audio-normalize.svelte';

export {
	AUTO_REALIGN_DRAG_THRESHOLD_MS,
	AUTO_REALIGN_DEBOUNCE_MS,
	SUBDIVIDE_MAX_VERSES_DISABLED,
	SUBDIVIDE_MAX_WORDS_DISABLED,
	SUBDIVIDE_MAX_DURATION_DISABLED
} from './types';

export type {
	SegmentationWordTimestamp,
	RealignWindow,
	SubtitleAlignmentMetadata,
	StoredAlignedSegment,
	StoredSegmentationContext,
	SegmentationSegment,
	SegmentationResponse,
	ImportedSegmentationParseResult,
	SegmentationMode,
	SubtitleApplicationMode,
	LocalAsrMode,
	LegacyWhisperModelSize,
	MultiAlignerModel,
	SegmentationDevice,
	SegmentationRiwayah,
	LocalEngineStatus,
	LocalSegmentationStatus,
	AutoSegmentationOptions,
	AutoSegmentationResult,
	AutoSegmentationAudioInfo,
	AutoSegmentationAudioClip,
	VerseRef,
	PredefinedType,
	SegmentationClipTemplate,
	ApplySegmentationResponseParams,
	AutoSegmentationExecutionOptions,
	CoverageGapDependencies
} from './types';
