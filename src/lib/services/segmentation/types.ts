import type { VerseRange } from '$lib/classes/quran/VerseRange.svelte';

/** Seuil (ms) de déplacement de bord en dessous duquel un drag-resize ne déclenche pas de re-MFA. */
/** Délai (ms) après relâchement de la souris avant de lancer le re-MFA automatique (debounce). */
export const AUTO_REALIGN_DEBOUNCE_MS = 300;
/**
 * Garde-fou (ms) : durée maximale d'un passage de re-MFA automatique avant abandon. Garantit que le
 * statut « computing » (spinner de la barre de mots) finit toujours par s'effacer, même si l'appel
 * MFA ne se résout jamais (serveur bloqué, etc.).
 */
export const AUTO_REALIGN_TIMEOUT_MS = 5 * 60 * 1000;
export const SUBDIVIDE_MAX_VERSES_DISABLED = 5;
export const SUBDIVIDE_MAX_WORDS_DISABLED = 30;
export const SUBDIVIDE_MAX_DURATION_DISABLED = 30;

export type SegmentationWordTimestamp = {
	location: string;
	start: number;
	end: number;
	word?: string;
	score?: number;
	is_repetition?: boolean;
};

export type SubtitleAlignmentMetadata = {
	source: 'api' | 'local' | 'import';
	segment: number;
	refFrom: string;
	refTo: string;
	matchedText: string;
	specialType?: string;
	timeFrom: number;
	timeTo: number;
	words: SegmentationWordTimestamp[];
};

export type StoredAlignedSegment = {
	clipId: number;
	type: 'Subtitle' | 'Pre-defined Subtitle';
	startMs: number;
	endMs: number;
	segment: number;
	refFrom: string;
	refTo: string;
	matchedText: string;
	specialType?: string;
	words: SegmentationWordTimestamp[];
};

export type StoredSegmentationContext = {
	audioId: string | null;
	mix?: { trackId?: number; digest: string };
	source: 'api' | 'local' | 'import' | null;
	effectiveMode: SegmentationMode | null;
	modelName: string | null;
	device: SegmentationDevice | null;
	riwayah: SegmentationRiwayah | null;
	includeWbwTimestamps: boolean;
	alignedSegments: StoredAlignedSegment[];
};

export type SegmentationSegment = {
	mappedReading?: import('../quran/RiwayahProvider').NonHafsRiwayah;
	confidence?: number;
	error?: string | null;
	has_missing_words?: boolean;
	has_repeated_words?: boolean;
	review_checks?: { row?: { forced?: string }; joins?: { review?: string }[] };
	potentially_undersegmented?: boolean;
	matched_text?: string;
	special_type?: string;
	ref_from?: string;
	ref_to?: string;
	segment?: number;
	time_from?: number;
	time_to?: number;
	words?: SegmentationWordTimestamp[];
	word_timestamps?: Array<{
		key: string;
		start: number;
		end: number;
		type: string;
	}>;
};

export type SegmentationResponse = {
	audio_id?: string;
	basmala_voice?: { verdict: string };
	error?: string;
	warning?: string;
	device?: SegmentationDevice;
	segments?: SegmentationSegment[];
};

export type ImportedSegmentationParseResult = {
	response: SegmentationResponse;
	segmentCount: number;
};

/**
 * Mode de traitement de la segmentation.
 */
export const localModels = [
	{ value: 'QuranReciteToText', label: 'QuranReciteToText' },
	{ value: 'Tilawa', label: 'Tilawa v6' }
] as const;
export type LocalModel = (typeof localModels)[number]['value'];
export type SegmentationMode = 'api' | 'local';
export type SubtitleApplicationMode = 'replace' | 'align' | 'append';
export type MultiAlignerModel = 'Base' | 'Large';
export type SegmentationDevice = 'GPU' | 'CPU';
export type SegmentationRiwayah = 'hafs' | 'warsh' | 'qalun' | 'shuba';

export type LocalSegmentationStatus =
	| {
			state:
				| 'platform'
				| 'architecture'
				| 'module'
				| 'checking'
				| 'installing'
				| 'missing'
				| 'retry'
				| 'storage'
				| 'invalid';
	  }
	| { state: 'ready'; letters?: boolean }
	| { state: 'downloading'; progress: number };
export type SegmentationDraft = {
	clips: (
		| import('$lib/classes/timeline/clips/Clip.svelte').SubtitleClip
		| import('$lib/classes/timeline/clips/Clip.svelte').PredefinedSubtitleClip
	)[];
	rejected: SegmentationSegment[];
	warning?: string;
};
export type AutoSegmentationOptions = {
	confirmDraft?: (draft: SegmentationDraft) => Promise<boolean>;
	signal?: AbortSignal;
	maxWords?: number;
	requireStopSign?: boolean;

	onWarning?: (message: string) => void;
	/** Index de la sous-piste audio à fusionner pour la segmentation. */
	audioLaneIndex?: number;
	/** Identifiant de la piste choisie quand plusieurs sources sont disponibles. */
	audioTrackId?: number;
	padLeftMs?: number;
	padRightMs?: number;
	cloudModel?: MultiAlignerModel;
	localModel?: LocalModel;
	device?: SegmentationDevice;
	riwayah?: SegmentationRiwayah;
	includeWbwTimestamps?: boolean;
	subtitleApplicationMode?: SubtitleApplicationMode;
	fillSilenceGaps?: boolean;
	/** Appelé une fois après la confirmation de l'écrasement. */
	onRunConfirmed?: (() => void | Promise<void>) | null;
};

export type SegmentationDiagnosticCode =
	| 'syntax_error'
	| 'invalid_input'
	| 'invalid_response'
	| 'conflict'
	| 'empty_response'
	| 'segment_error'
	| 'invalid_segment_timing'
	| 'invalid_segment_reference'
	| 'invalid_word_reference'
	| 'invalid_word_timing'
	| 'no_usable_clips';

export type AutoSegmentationResult =
	| {
			status: 'completed';
			diagnostics?: SegmentationDiagnosticCode[];
			segmentsApplied: number;
			lowConfidenceSegments: number;
			coverageGapSegments: number;
			verseRange: VerseRange;
			cloudGpuFallbackToCpu?: boolean;
			warning?: string;
			requestedMode?: SegmentationMode;
			effectiveMode?: SegmentationMode;
	  }
	| {
			status: 'cancelled';
	  }
	| {
			status: 'failed';
			diagnostics?: SegmentationDiagnosticCode[];
			message: string;
	  };

export type AutoSegmentationAudioInfo = {
	filePath: string;
	fileName: string;
	clipCount: number;
	riwayah?: SegmentationRiwayah;
};

export type AutoSegmentationAudioClip = {
	clipId?: number;
	filePath: string;
	fileName: string;
	startMs: number;
	endMs: number;
	sourceStartMs: number;
	riwayah?: SegmentationRiwayah;
};

export type { VerseRef } from '$lib/core/quran';

export type PredefinedType =
	| 'Basmala'
	| "Isti'adha"
	| 'Amin'
	| 'Takbir'
	| 'Tahmeed'
	| 'Tasleem'
	| 'Sadaqa';

export type SegmentationClipTemplate =
	| {
			kind: 'subtitle';
			segment: SegmentationSegment;
			originalStartMs: number;
			originalEndMs: number;
			surah: number;
			verseNumber: number;
			startIndex: number;
			endIndex: number;
			verse: NonNullable<
				Awaited<ReturnType<typeof import('$lib/classes/quran/Quran').Quran.getVerse>>
			>;
			confidence: number | null;
			isLowConfidence: boolean;
			needsReview: boolean;
			needsCoverageReview: boolean;
			segmentWords: SegmentationWordTimestamp[];
	  }
	| {
			kind: 'predefined';
			segment: SegmentationSegment;
			originalStartMs: number;
			originalEndMs: number;
			predefinedType: PredefinedType;
			confidence: number | null;
			isLowConfidence: boolean;
			segmentWords: SegmentationWordTimestamp[];
	  };

export type ApplySegmentationResponseParams = {
	/** Aperçu temporaire du dépôt, sans traductions distantes ni écriture dans le projet. */
	previewClips?: SegmentationDraft['clips'];
	confirmAudioOverlap?: (count: number) => Promise<boolean>;
	confirmDraft?: AutoSegmentationOptions['confirmDraft'];
	localOptions?: Pick<
		SegmentationInput,
		'padLeftMs' | 'padRightMs' | 'maxWords' | 'requireStopSign'
	> & {
		durationS: number;
	};

	response: SegmentationResponse;
	cloudGpuFallbackToCpu: boolean;
	requestedMode: SegmentationMode;
	effectiveMode: SegmentationMode;
	segmentationSource: 'api' | 'local' | 'import';
	includeWbwTimestamps: boolean;
	subtitleApplicationMode?: SubtitleApplicationMode;
	fillSilenceGaps?: boolean;
	modelName?: string | null;
	device?: SegmentationDevice | null;
	riwayah?: SegmentationRiwayah | null;
	warningOverride?: string;
	applyReading?: boolean;
	isCurrent: () => boolean;
	project: import('$lib/classes/project/Project').Project;
	headless?: boolean;
	audioNormalizationPromise?: Promise<void>;
	audioClipIds?: readonly number[];
	mix?: StoredSegmentationContext['mix'];
	audioTrackId?: number;
};

export type SegmentationInput = {
	maxWords?: number;
	requireStopSign?: boolean;
	plan: ReturnType<typeof import('./audio').recitationPlan>;
	modelName: string;
	device: SegmentationDevice;
	riwayah: SegmentationRiwayah;
	padLeftMs: number;
	padRightMs: number;
	cloudBatch?: { batchId: string; itemId: string };
};

export type SegmentationProviders = Partial<
	Record<
		SegmentationMode,
		import('../providers/request').Provider<SegmentationInput, SegmentationResponse>
	>
>;

export type AutoSegmentationExecutionOptions = {
	providers?: SegmentationProviders;
	signal?: AbortSignal;
	onProgress?: (progress: number) => void;
	overwriteExistingSubtitles?: boolean;
	headless?: boolean;
	onApplying?: () => void;
	cloudBatch?: {
		batchId: string;
		itemId: string;
	};
};

export type CoverageGapDependencies = {
	getVerseWordCount: (surah: number, verse: number) => Promise<number | null>;
	getVerseCount: (surah: number) => number;
	getSurahCount: () => number;
};
