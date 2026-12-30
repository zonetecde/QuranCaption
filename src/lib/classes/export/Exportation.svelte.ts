import type { ExportSettings } from '../settings/Settings.svelte';
import { SerializableBase } from '../serialization/SerializableBase';
import type { QuranReflectionContext } from '$lib/services/quran/QuranReflectionService';
import { AnalyticsService, type AnalyticsWorkflow } from '$lib/services/app/AnalyticsService';
import { classifyFailure } from '$lib/services/app/analyticsDiagnostics';
import type { UnknownRecord } from '$lib/types/common';

export enum ExportState {
	WaitingForRecord = 'Pending',
	Recording = 'Recording',
	AddingAudio = 'Adding Audio',
	ProcessingBackground = 'Processing Background',
	AddingSubtitles = 'Adding Subtitles',
	Exported = 'Exported',
	Error = 'Error',
	Canceled = 'Canceled',
	CreatingVideo = 'Creating Video',
	MergingFiles = 'Merging Files',
	CapturingFrames = 'Capturing Frames',
	Initializing = 'Initializing...'
}

export enum ExportKind {
	Video = 'Video',
	Image = 'Image',
	Text = 'Text'
}

export type ExportLogLevel = 'info' | 'warn' | 'error';

export type ExportLogEntry = {
	timestamp: string;
	source: string;
	level: ExportLogLevel;
	message: string;
};

export type ExportCancelSource = 'export_monitor' | 'app_close' | 'interrupted';

const ANALYTICS_EXPORT_STAGES: Record<ExportState, string> = {
	[ExportState.WaitingForRecord]: 'pending',
	[ExportState.Recording]: 'recording',
	[ExportState.AddingAudio]: 'adding_audio',
	[ExportState.ProcessingBackground]: 'processing_background',
	[ExportState.AddingSubtitles]: 'adding_subtitles',
	[ExportState.Exported]: 'exported',
	[ExportState.Error]: 'error',
	[ExportState.Canceled]: 'canceled',
	[ExportState.CreatingVideo]: 'creating_video',
	[ExportState.MergingFiles]: 'merging_files',
	[ExportState.CapturingFrames]: 'capturing_frames',
	[ExportState.Initializing]: 'initializing'
};

export type BatchOutput = {
	runId: string;
	batchId: number;
	name: string;
	order: number;
	total: number;
	variantId?: number;
	variant?: string;
};

export default class Exportation extends SerializableBase {
	exportId: number;
	allowOverwrite = false;
	androidFolder = '';
	sourceName = '';
	sourceSpeaker = '';
	youtubePassages?: string[];
	batch?: BatchOutput;
	failureStage?: ExportState;
	videoStage?: 'prepare' | 'render' | 'encode' | 'publish';
	recoveryPath = '';
	sourceKind = '';
	fileBytes: number | null = null;
	outputCodec = '';
	audioKbps = 0;
	renderStartedAt = '';
	// Origine de la progression vidéo hors pauses et initialisation.
	videoPhaseStart: number | null = null;
	fromRanges = false;
	manualPause = $state(false);
	publishing = false;
	pausedAt = $state<number | null>(null);
	pausedMs = $state(0);
	intervals: { start: number; end: number }[] = [];
	preferences?: Pick<
		ExportSettings,
		| 'videoCodec'
		| 'performanceProfile'
		| 'renderer'
		| 'shareTranslationSplits'
		| 'includeQuranCaptionPromotion'
		| 'quranCaptionPromotionPosition'
	>;
	finalFileName: string;
	finalFilePath: string;
	exportKind: ExportKind;
	exportLabel: string;
	videoDimensions: { width: number; height: number };
	videoLength: number;
	videoStartTime: number;
	videoEndTime: number;
	verseRange: string;
	currentState: ExportState;
	percentageProgress: number;
	currentTreatedTime: number;
	capturedFrames = $state(0);
	totalCaptureFrames = $state<number | null>(null);
	hasSecondarySegmentProgress: boolean;
	processingBackgroundProgress: number;
	processingBackgroundCurrentSegment: number;
	processingBackgroundTotalSegments: number;
	mergingFilesProgress: number;
	mergingFilesCurrentSegment: number;
	mergingFilesTotalSegments: number;
	errorLog: string;
	fps: number;
	currentBatchSize: number | null;
	date: string;
	totalExportTimeMs: number | null;
	sourceProjectId: number | null;
	reflectionContext: QuranReflectionContext | null;
	analyticsProperties: UnknownRecord = {};
	analyticsWorkflowId: string;
	analyticsStartedAt: number | null;
	analyticsTerminalTracked: boolean;

	constructor(
		exportId: number,
		finalFileName: string,
		finalFilePath: string,
		videoDimensions: { width: number; height: number },
		videoStartTime: number,
		videoEndTime: number,
		verseRange: string,
		currentState: ExportState,
		fps: number,
		percentageProgress: number = 0,
		currentTreatedTime: number = 0,
		errorLog: string = '',
		exportKind: ExportKind = ExportKind.Video,
		exportLabel: string = '',
		sourceProjectId: number | null = null,
		reflectionContext: QuranReflectionContext | null = null
	) {
		super();
		const safeStartTime = videoStartTime ?? 0;
		const safeEndTime = videoEndTime ?? safeStartTime;
		this.exportId = exportId;
		this.finalFileName = $state(finalFileName);
		this.finalFilePath = $state(finalFilePath);
		this.exportKind = $state(exportKind ?? ExportKind.Video);
		this.exportLabel = $state(exportLabel ?? '');
		this.videoDimensions = videoDimensions ?? { width: 0, height: 0 };
		this.videoStartTime = safeStartTime;
		this.videoEndTime = safeEndTime;
		this.videoLength = $state(safeEndTime - safeStartTime);
		this.verseRange = verseRange;
		this.fps = fps ?? 0;
		this.currentState = $state(currentState);
		this.percentageProgress = $state(percentageProgress);
		this.currentTreatedTime = $state(currentTreatedTime);
		this.hasSecondarySegmentProgress = $state(false);
		this.processingBackgroundProgress = $state(0);
		this.processingBackgroundCurrentSegment = $state(0);
		this.processingBackgroundTotalSegments = $state(0);
		this.mergingFilesProgress = $state(0);
		this.mergingFilesCurrentSegment = $state(0);
		this.mergingFilesTotalSegments = $state(0);
		this.errorLog = $state(errorLog);
		this.currentBatchSize = $state(null);
		this.date = $state(new Date().toISOString());
		this.totalExportTimeMs = $state(null);
		this.sourceProjectId = sourceProjectId;
		this.reflectionContext = reflectionContext;
		this.analyticsWorkflowId = '';
		this.analyticsStartedAt = null;
		this.analyticsTerminalTracked = false;
	}

	/**
	 * Serialise l'export sans les logs runtime.
	 * @returns {Record<string, unknown>} Donnees serialisees.
	 */
	toJSON(): Record<string, unknown> {
		const data = super.toJSON();
		delete data.exportLogs;
		delete data.fromRanges;
		delete data.manualPause;
		delete data.publishing;
		delete data.pausedAt;
		delete data.pausedMs;
		delete data.videoPhaseStart;
		return data;
	}

	/**
	 * Commence le workflow analytique d'un export video une seule fois.
	 * @param {UnknownRecord} properties Proprietes structurelles de l'export.
	 * @returns {void}
	 */
	startAnalytics(properties: UnknownRecord): void {
		if (this.exportKind !== ExportKind.Video || this.analyticsWorkflowId) return;
		this.analyticsProperties = properties;
		const workflow = AnalyticsService.trackVideoExportStarted(properties);
		this.analyticsWorkflowId = workflow.workflowId;
		this.analyticsStartedAt = workflow.startedAt;
	}

	/** Sépare le diagnostic natif du chemin de secours réservé au moniteur local.
	 * @param {string} message Erreur de la commande de rendu, éventuellement encapsulée par Android.
	 * @returns {void} Met à jour l’entrée avant son enregistrement et sa mesure.
	 */
	setVideoFailure(message: string): void {
		this.errorLog = message;
		const payload = /^(?:Error: )?QC_EXPORT:([\s\S]+)$/.exec(message)?.[1];
		if (!payload) return;
		try {
			const { stage, error, recoveryPath } = JSON.parse(payload);
			if (typeof error !== 'string' || !['prepare', 'render', 'encode', 'publish'].includes(stage))
				return;
			this.videoStage = stage;
			this.errorLog = error;
			if (
				stage === 'publish' &&
				typeof recoveryPath === 'string' &&
				/(?:^|[\\/])(?:QC-Recovery-|\.qc-)[a-f0-9]{16}\.(?:mp4|mov|webm)$/i.test(recoveryPath)
			)
				this.recoveryPath = recoveryPath;
		} catch {
			// Conserver le message original si le pont natif ne fournit pas de JSON complet.
		}
	}

	/**
	 * Emet au plus une transition terminale pour le workflow video.
	 * @param {ExportState} state Etat terminal atteint.
	 * @param {{ failureStage?: ExportState; cancelSource?: ExportCancelSource }} details Contexte terminal allowliste.
	 * @returns {boolean} Vrai lorsqu'un evenement terminal a ete emis.
	 */
	trackAnalyticsTerminal(
		state: ExportState,
		details: { failureStage?: ExportState; cancelSource?: ExportCancelSource } = {}
	): boolean {
		const step =
			this.videoStage ??
			(details.failureStage === ExportState.Initializing ||
			details.failureStage === ExportState.WaitingForRecord
				? 'prepare'
				: 'render');
		if (
			this.exportKind === ExportKind.Image &&
			!this.analyticsTerminalTracked &&
			[ExportState.Exported, ExportState.Error, ExportState.Canceled].includes(state)
		) {
			this.analyticsTerminalTracked = true;
			if (state === ExportState.Error)
				AnalyticsService.diagnose('image_export', 'render', this.errorLog);
			AnalyticsService.track('images_exported', {
				project_type: this.sourceKind,
				outcome:
					state === ExportState.Exported
						? 'completed'
						: state === ExportState.Error
							? 'failed'
							: 'canceled',
				item_count: this.analyticsProperties?.item_count
			});
			return true;
		}
		if (
			this.exportKind !== ExportKind.Video ||
			this.analyticsTerminalTracked ||
			!this.analyticsWorkflowId ||
			this.analyticsStartedAt === null
		) {
			// Une reprise de file peut ne plus avoir de session analytique.
			if (
				this.exportKind === ExportKind.Video &&
				!this.analyticsTerminalTracked &&
				state === ExportState.Error
			) {
				this.analyticsTerminalTracked = true;
				AnalyticsService.diagnose('video_export', step, this.errorLog);
			}
			return false;
		}
		if (
			state !== ExportState.Exported &&
			state !== ExportState.Error &&
			state !== ExportState.Canceled
		) {
			return false;
		}

		const workflow: AnalyticsWorkflow = {
			workflowId: this.analyticsWorkflowId,
			startedAt: this.analyticsStartedAt
		};
		const render = Date.parse(this.renderStartedAt);
		const stop = Date.now();
		const pause = this.pausedMs + (this.pausedAt === null ? 0 : Math.max(0, stop - this.pausedAt));
		const properties = {
			...this.analyticsProperties,
			project_type: this.sourceKind ?? this.analyticsProperties?.project_type,
			queue_ms: Math.max(0, (Number.isFinite(render) ? render : stop) - workflow.startedAt),
			pause_ms: pause,
			render_ms: Number.isFinite(render) ? Math.max(0, stop - render - pause) : undefined,
			codec: this.outputCodec === 'ProRes 4444' ? 'ProRes' : this.outputCodec,
			video_duration_seconds: this.videoLength / 1000,
			video_width: this.videoDimensions.width,
			video_height: this.videoDimensions.height,
			fps: this.fps,
			failure_stage: details.failureStage
				? ANALYTICS_EXPORT_STAGES[details.failureStage]
				: undefined,
			cancel_source: details.cancelSource
		};
		this.analyticsTerminalTracked = true;
		if (state === ExportState.Exported) {
			AnalyticsService.trackVideoExported(workflow, properties);
		} else if (state === ExportState.Error) {
			AnalyticsService.diagnose('video_export', step, this.errorLog, {
				...workflow,
				outcome: 'failed'
			});
			// Conserver la cause de chaque échec même si le diagnostic détaillé est dédupliqué.
			const cause = classifyFailure(this.errorLog, {});
			AnalyticsService.trackVideoExportFailed(workflow, {
				...properties,
				failure_stage: this.videoStage ?? (step === 'prepare' ? step : properties.failure_stage),
				diagnostic_code: cause?.diagnostic_code,
				os_code: cause?.os_code
			});
		} else {
			AnalyticsService.trackVideoExportCanceled(workflow, properties);
		}
		return true;
	}

	isOnGoing() {
		return (
			this.currentState === ExportState.WaitingForRecord ||
			this.currentState === ExportState.Recording ||
			this.currentState === ExportState.AddingAudio ||
			this.currentState === ExportState.ProcessingBackground ||
			this.currentState === ExportState.AddingSubtitles ||
			this.currentState === ExportState.CreatingVideo ||
			this.currentState === ExportState.MergingFiles ||
			this.currentState === ExportState.CapturingFrames ||
			this.currentState === ExportState.Initializing
		);
	}
}
