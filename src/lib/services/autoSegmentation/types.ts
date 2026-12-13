import type { VerseRange } from '$lib/classes/VerseRange.svelte';

export const SMALL_GAP_MS = 200;
/** Seuil (ms) de déplacement de bord en dessous duquel un drag-resize ne déclenche pas de re-MFA. */
export const AUTO_REALIGN_DRAG_THRESHOLD_MS = 200;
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
};

/** Fenêtre audio (ms, coordonnées timeline) pour un re-MFA tranché sur les segments édités. */
export type RealignWindow = { startMs: number; endMs: number };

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
	source: 'api' | 'local' | 'import' | null;
	effectiveMode: SegmentationMode | null;
	modelName: string | null;
	device: SegmentationDevice | null;
	riwayah: SegmentationRiwayah | null;
	includeWbwTimestamps: boolean;
	alignedSegments: StoredAlignedSegment[];
};

export type SegmentationSegment = {
	confidence?: number;
	error?: string | null;
	has_missing_words?: boolean;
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
export type SegmentationMode = 'api' | 'local';
export type SubtitleApplicationMode = 'replace' | 'align' | 'append';
export type LocalAsrMode = 'legacy_whisper' | 'multi_aligner' | 'quran_word_timing';
export type LegacyWhisperModelSize = 'tiny' | 'base' | 'medium' | 'large';
export type MultiAlignerModel = 'Base' | 'Large';
export type SegmentationDevice = 'GPU' | 'CPU';
export type SegmentationRiwayah = 'hafs' | 'warsh' | 'qalun' | 'shuba';

export type LocalEngineStatus = {
	ready: boolean;
	venvExists: boolean;
	packagesInstalled: boolean;
	usable: boolean;
	message: string;
	tokenRequired?: boolean;
	tokenProvided?: boolean;
};

/**
 * Statut de disponibilité de la segmentation locale.
 */
export type LocalSegmentationStatus = {
	ready: boolean;
	pythonInstalled: boolean;
	packagesInstalled: boolean;
	message: string;
	engines?: {
		legacy: LocalEngineStatus;
		multi: LocalEngineStatus;
		quranwordtiming?: LocalEngineStatus;
	};
};

export type AutoSegmentationOptions = {
	onWarning?: (message: string) => void;
	/** Index de la sous-piste audio à fusionner pour la segmentation. */
	audioLaneIndex?: number;
	/** Identifiant de la piste choisie quand plusieurs sources sont disponibles. */
	audioTrackId?: number;
	minSilenceMs?: number;
	minSpeechMs?: number;
	padMs?: number;
	padLeftMs?: number;
	padRightMs?: number;
	localAsrMode?: LocalAsrMode;
	legacyWhisperModel?: LegacyWhisperModelSize;
	multiAlignerModel?: MultiAlignerModel;
	cloudModel?: MultiAlignerModel;
	device?: SegmentationDevice;
	riwayah?: SegmentationRiwayah;
	hfToken?: string;
	includeWbwTimestamps?: boolean;
	subtitleApplicationMode?: SubtitleApplicationMode;
	/** Si true, insère des SilenceClip dans les gaps. Sinon, étend la fin du sous-titre précédent. */
	fillBySilence?: boolean;
	/** Si true, étend les sous-titres avant les clips de silence. */
	extendBeforeSilence?: boolean;
	/** Millisecondes supplémentaires ajoutées avant un silence quand extendBeforeSilence est actif. */
	extendBeforeSilenceMs?: number;
	/** Appelé une fois après la confirmation de l'écrasement. */
	onRunConfirmed?: (() => void | Promise<void>) | null;
};

export type AutoSegmentationResult =
	| {
			status: 'completed';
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
			verse: NonNullable<Awaited<ReturnType<typeof import('$lib/classes/Quran').Quran.getVerse>>>;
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
	response: SegmentationResponse;
	fillBySilence: boolean;
	extendBeforeSilence: boolean;
	extendBeforeSilenceMs: number;
	cloudGpuFallbackToCpu: boolean;
	requestedMode: SegmentationMode;
	effectiveMode: SegmentationMode;
	segmentationSource: 'api' | 'local' | 'import';
	includeWbwTimestamps: boolean;
	subtitleApplicationMode?: SubtitleApplicationMode;
	modelName?: string | null;
	device?: SegmentationDevice | null;
	riwayah?: SegmentationRiwayah | null;
	warningOverride?: string;
	applyReading?: boolean;
	isCurrent: () => boolean;
	project: import('$lib/classes/Project').Project;
	headless?: boolean;
	audioNormalizationPromise?: Promise<void>;
	audioClipIds?: readonly number[];
	audioTrackId?: number;
};

export type SegmentationInput = {
	audioPath: string;
	audioClips: Array<{ path: string; startMs: number; endMs: number; sourceStartMs: number }>;
	minSilenceMs: number;
	minSpeechMs: number;
	padMs: number;
	modelName: string;
	localAsrMode: LocalAsrMode;
	device: SegmentationDevice;
	riwayah: SegmentationRiwayah;
	padLeftMs: number;
	padRightMs: number;
	hfToken: string;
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
