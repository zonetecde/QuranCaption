import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import type {
	Batch,
	BatchProjectItem,
	BatchSegmentationReviewCounts
} from '$lib/classes/project/Batch';
import type { Project } from '$lib/classes/project/Project';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { exists } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { AutoSegmentationExecutionCoordinator } from '../segmentation/AutoSegmentationExecutionCoordinator';
import { recitationPlan } from '$lib/services/segmentation/audio';
import { type AutoSegmentationResult } from '$lib/services/segmentation/types';
import { runAutoSegmentationForProject } from '../segmentation/run-segmentation';
import { BatchService } from './BatchService';
import { ProjectService } from '../project/ProjectService';
import type { BatchSegmentationRunConfiguration } from './BatchSegmentationSettings';
import {
	classifyBatchSegmentationStatus,
	getBatchSegmentationReviewCounts
} from './BatchSegmentationReview';
import { BatchWorkspaceWorkflow } from './BatchWorkspaceWorkflow.svelte';
import { runBatchWorkerPool } from './BatchWorkerPool';

export const BATCH_SEGMENTATION_CONCURRENCY = 1;
export const CLOUD_BATCH_SEGMENTATION_CONCURRENCY = 6;
// Valeurs par défaut du Space QUD (config.py, CPU_RATE_LIMIT_*), partagées entre lots.
const cpuWindowMs = 15 * 60_000;
const cpuStarts: number[] = [];
let cloudResumeAt = 0;

/** @param {string} message Diagnostic du serveur.
 * @param {boolean} cpu Calcul sur le CPU distant.
 * @returns {boolean} Une limite explicite impose une pause pour tout le lot. */
function deferCloud(message: string, cpu: boolean): boolean {
	if (!/(?:^|HTTP |\()429\b|\brate_limit(?:ed|_exceeded)?\b/i.test(message)) return false;
	const delay = Number(message.match(/retry-after:\s*(\d+)/i)?.[1]);
	const wait = delay > 0 ? delay * 1000 : cpu ? cpuWindowMs : 60_000;
	cloudResumeAt = Math.max(cloudResumeAt, Date.now() + wait);
	return true;
}

/** @returns {void} Ne conserve que les quatre derniers traitements CPU du Space. */
function recordCloudCpu(): void {
	cpuStarts.push(Date.now());
	if (cpuStarts.length > 4) cpuStarts.shift();
}

export interface CloudAlignmentBatch {
	batchId: string;
}

export type BatchSegmentationActivity =
	| 'queued'
	| 'waiting'
	| 'processing'
	| 'applying'
	| 'saving'
	| 'completed'
	| 'failed';

export interface BatchSegmentationQueueProgress {
	active: number;
	completed: number;
	needsReview: number;
	failed: number;
	remaining: number;
	progress: number;
	total: number;
}

export interface BatchSegmentationLiveStatus {
	resumeAt?: number;
	message: string | null;
	indeterminate: boolean;
}

export type BatchSegmentationEligibilityReason =
	| 'PROJECT_MISSING'
	| 'MEDIA_NOT_READY'
	| 'SEGMENTATION_IN_PROGRESS'
	| 'ALREADY_VALIDATED'
	| 'AUDIO_TRACK_EMPTY'
	| 'AUDIO_FILE_MISSING'
	| 'EXISTING_SUBTITLES';

export interface BatchSegmentationEligibility {
	item: BatchProjectItem;
	project: Project | null;
	reason: BatchSegmentationEligibilityReason | null;
	hasExistingSubtitles: boolean;
}

interface BatchSegmentationProcessResult {
	cloudGpuFallbackToCpu?: boolean;
	segmentsApplied: number;
	review: BatchSegmentationReviewCounts;
}

type BatchSegmentationUpdate = (
	item: BatchProjectItem,
	activity: BatchSegmentationActivity,
	queue: BatchSegmentationQueueProgress,
	live: BatchSegmentationLiveStatus
) => void;

export interface BatchSegmentationServiceOptions {
	processItem?: (
		item: BatchProjectItem,
		configuration: BatchSegmentationRunConfiguration,
		overwriteExistingSubtitles: boolean,
		report: (progress: number, activity: BatchSegmentationActivity) => void,
		cloudBatch?: { batchId: string; itemId: string }
	) => Promise<BatchSegmentationProcessResult>;
	saveBatch?: (batch: Batch) => Promise<void>;
	onUpdate?: BatchSegmentationUpdate;
	listenStatus?: (
		handler: (payload: { message?: string; progress?: number; itemId?: string | null }) => void
	) => Promise<UnlistenFn>;
	createCloudBatch?: (
		configuration: BatchSegmentationRunConfiguration
	) => Promise<CloudAlignmentBatch>;
	loadProject?: (projectId: number) => Promise<Project>;
	saveProject?: (project: Project) => Promise<void>;
	runForProject?: (
		project: Project,
		configuration: BatchSegmentationRunConfiguration,
		overwriteExistingSubtitles: boolean,
		onApplying: () => void,
		cloudBatch?: { batchId: string; itemId: string }
	) => Promise<AutoSegmentationResult | null>;
	getReview?: (project: Project) => BatchSegmentationReviewCounts;
}

/**
 * Inspecte une sélection en chargeant chaque projet une seule fois avant confirmation.
 * @param {BatchProjectItem[]} items Projets sélectionnés dans l'ordre du batch.
 * @returns {Promise<BatchSegmentationEligibility[]>} Éligibilité et projets chargés.
 */
export async function inspectBatchSegmentationEligibility(
	items: BatchProjectItem[]
): Promise<BatchSegmentationEligibility[]> {
	const results: BatchSegmentationEligibility[] = [];
	for (const item of [...items].sort((left, right) => left.order - right.order)) {
		if (item.media.status !== 'completed') {
			results.push({ item, project: null, reason: 'MEDIA_NOT_READY', hasExistingSubtitles: false });
			continue;
		}
		if (item.segmentation.status === 'queued' || item.segmentation.status === 'processing') {
			results.push({
				item,
				project: null,
				reason: 'SEGMENTATION_IN_PROGRESS',
				hasExistingSubtitles: false
			});
			continue;
		}
		try {
			const project = await ProjectService.load(item.projectId);
			const subtitleTrack = project.content.timeline.getRecitationTrack();
			const hasExistingSubtitles = subtitleTrack.clips.some(
				(clip) => clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle'
			);
			const audioClips = recitationPlan(project).audios;
			let reason: BatchSegmentationEligibilityReason | null = null;
			if (audioClips.length === 0) reason = 'AUDIO_TRACK_EMPTY';
			else if (!(await Promise.all(audioClips.map((clip) => exists(clip.path)))).every(Boolean)) {
				reason = 'AUDIO_FILE_MISSING';
			} else if (
				item.segmentation.status === 'auto_verified' ||
				item.segmentation.status === 'needs_review' ||
				item.segmentation.status === 'manually_verified'
			) {
				reason = 'ALREADY_VALIDATED';
			} else if (hasExistingSubtitles) reason = 'EXISTING_SUBTITLES';
			results.push({ item, project: null, reason, hasExistingSubtitles });
		} catch {
			results.push({ item, project: null, reason: 'PROJECT_MISSING', hasExistingSubtitles: false });
		}
	}
	return results;
}

/**
 * Réconcilie une fois les projets signalés avec leurs clips sauvegardés.
 * @param {Batch} batch Batch chargé au montage du workspace.
 * @returns {Promise<boolean>} `true` lorsqu'un manifeste a été mis à jour.
 */
export async function reconcileBatchSegmentations(batch: Batch): Promise<boolean> {
	if (batch.kind === 'speech') return false;
	let changed = false;
	for (const item of batch.projects.filter(
		(project) =>
			project.segmentation.status === 'needs_review' ||
			project.segmentation.status === 'failed' ||
			(project.media.status === 'completed' &&
				(project.segmentation.status === 'not_started' ||
					(project.segmentation.status === 'auto_verified' &&
						!project.segmentation.startedAt &&
						!project.segmentation.settingsSnapshot)))
	)) {
		try {
			const project = await ProjectService.load(item.projectId);
			const subtitleTrack = project.content.timeline.getRecitationTrack();
			const subtitleCount = subtitleTrack.clips.filter(
				(clip) => clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle'
			).length;
			if (subtitleCount === 0) continue;
			if (item.segmentation.status !== 'needs_review') {
				item.segmentation.progress = 100;
				item.segmentation.error = null;
				item.segmentation.segmentsApplied = subtitleCount;
				item.segmentation.startedAt ??= project.detail.updatedAt;
				item.segmentation.completedAt ??= project.detail.updatedAt;
				changed = true;
			}
			changed = (await reconcileBatchProjectSegmentation(batch, item, project)) || changed;
		} catch (error) {
			console.warn(`Unable to reconcile batch project ${item.projectId}:`, error);
		}
	}
	if (changed) {
		batch.updatedAt = new Date();
		await BatchService.save(batch);
	}
	return changed;
}

/**
 * Réconcilie une seule ligne Batch depuis les vrais clips du projet correspondant.
 * @param {Batch} batch Batch contenant la ligne.
 * @param {BatchProjectItem} item Ligne à actualiser.
 * @param {Project | undefined} project Projet déjà chargé, le cas échéant.
 * @returns {Promise<boolean>} `true` lorsque le statut ou les compteurs ont changé.
 */
export async function reconcileBatchProjectSegmentation(
	batch: Batch,
	item: BatchProjectItem,
	project?: Project
): Promise<boolean> {
	const loadedProject = project ?? (await ProjectService.load(item.projectId));
	const review = getBatchSegmentationReviewCounts(loadedProject);
	// Les statuts reconstruits sans snapshot n'ont jamais fait l'objet d'une revue manuelle.
	const previousStatus =
		item.segmentation.status === 'needs_review' && !item.segmentation.settingsSnapshot
			? 'not_started'
			: item.segmentation.status;
	const status = classifyBatchSegmentationStatus(previousStatus, review);
	if (
		status === item.segmentation.status &&
		JSON.stringify(review) === JSON.stringify(item.segmentation.review)
	)
		return false;
	item.segmentation.review = review;
	item.segmentation.status = status;
	batch.updatedAt = new Date();
	return true;
}

export class BatchSegmentationService {
	private readonly processItem: NonNullable<BatchSegmentationServiceOptions['processItem']>;
	private readonly saveBatch: NonNullable<BatchSegmentationServiceOptions['saveBatch']>;
	private readonly onUpdate?: BatchSegmentationUpdate;
	private readonly listenStatus: NonNullable<BatchSegmentationServiceOptions['listenStatus']>;
	private readonly loadProject: NonNullable<BatchSegmentationServiceOptions['loadProject']>;
	private readonly saveProject: NonNullable<BatchSegmentationServiceOptions['saveProject']>;
	private readonly runForProject: NonNullable<BatchSegmentationServiceOptions['runForProject']>;
	private readonly getReview: NonNullable<BatchSegmentationServiceOptions['getReview']>;
	private readonly createCloudBatch: NonNullable<
		BatchSegmentationServiceOptions['createCloudBatch']
	>;
	private batch: Batch | null = null;
	private executionItems: BatchProjectItem[] = [];
	private readonly deferred = new Set<BatchProjectItem>();
	private activeItem: BatchProjectItem | null = null;
	private cloudCpu = false;
	private liveByProject = new Map<number, BatchSegmentationLiveStatus>();
	private saveChain: Promise<void> = Promise.resolve();
	private saveTimer: ReturnType<typeof setTimeout> | null = null;

	/**
	 * Crée le pipeline borné avec frontières injectables pour les tests.
	 * @param {BatchSegmentationServiceOptions} options Dépendances et callback éventuels.
	 */
	constructor(options: BatchSegmentationServiceOptions = {}) {
		this.processItem = options.processItem ?? this.processProjectItem.bind(this);
		this.saveBatch = options.saveBatch ?? BatchService.save.bind(BatchService);
		this.onUpdate = options.onUpdate;
		this.loadProject = options.loadProject ?? ProjectService.load.bind(ProjectService);
		this.saveProject =
			options.saveProject ?? ((project) => ProjectService.saveAndIndex(project, false));
		this.runForProject =
			options.runForProject ??
			(async (project, configuration, overwriteExistingSubtitles, onApplying, cloudBatch) =>
				await runAutoSegmentationForProject(project, configuration.options, configuration.mode, {
					overwriteExistingSubtitles,
					headless: true,
					onApplying,
					cloudBatch
				}));
		this.getReview = options.getReview ?? getBatchSegmentationReviewCounts;
		this.createCloudBatch =
			options.createCloudBatch ??
			(async (configuration) => {
				const settings = configuration.options;
				const response = await invoke<{ batch_id: string }>('create_quran_alignment_batch', {
					modelName: settings.cloudModel ?? 'Base',
					device: settings.device ?? 'GPU',
					riwayah: settings.riwayah ?? 'hafs',
					padLeftMs: settings.padLeftMs ?? 100,
					padRightMs: settings.padRightMs ?? 200,
					includeWordTimestamps: settings.includeWbwTimestamps ?? false
				});
				return { batchId: response.batch_id };
			});
		this.listenStatus =
			options.listenStatus ??
			(async (handler) =>
				await listen<{ message?: string; progress?: number; itemId?: string | null }>(
					'segmentation-status',
					({ payload }) => handler(payload)
				));
	}

	/**
	 * Traite le batch avec un pool HTTP roulant et conserve le verrou global.
	 * @param {Batch} batch Manifeste Batch à modifier.
	 * @param {BatchProjectItem[]} selectedItems Projets confirmés dans l'ordre du batch.
	 * @param {BatchSegmentationRunConfiguration} configuration Snapshot et options immuables.
	 * @param {boolean} overwriteExistingSubtitles Autorisation explicite de remplacement.
	 * @returns {Promise<void>} Promesse résolue après la sauvegarde finale forcée.
	 */
	async run(
		batch: Batch,
		selectedItems: BatchProjectItem[],
		configuration: BatchSegmentationRunConfiguration,
		overwriteExistingSubtitles: boolean
	): Promise<void> {
		const release = AutoSegmentationExecutionCoordinator.tryAcquire('batch');
		if (!release) throw new Error('SEGMENTATION_ALREADY_RUNNING');
		this.batch = batch;
		this.executionItems = [...selectedItems].sort((left, right) => left.order - right.order);
		let unlisten: UnlistenFn | null = null;
		try {
			if (this.executionItems.length === 0) return;
			let cloudBatch: CloudAlignmentBatch | null = null;
			if (configuration.mode === 'api') {
				const first = this.executionItems[0];
				await this.waitForCloud(first, false);
				try {
					cloudBatch = await this.createCloudBatch(configuration);
				} catch (error) {
					if (!deferCloud(error instanceof Error ? error.message : String(error), false))
						throw error;
					AnalyticsService.diagnose('batch_segmentation', 'wait', error, {
						mode: 'cloud',
						code: 'rate_limit'
					});
					await this.waitForCloud(first, false);
					cloudBatch = await this.createCloudBatch(configuration);
				}
			}
			unlisten = await this.listenStatus((payload) => this.handleStatus(payload));
			const flow = BatchWorkspaceWorkflow.running.get(batch.id);
			this.deferred.clear();
			for (const item of this.executionItems) {
				// Garder les sous-titres et l'état lus par les opérations déjà lancées.
				if (flow?.isWaiting('segmentation', item.projectId)) this.deferred.add(item);
				else this.queue(item, configuration);
			}
			const remaining = [...this.executionItems];
			await this.saveNow();
			this.cloudCpu = !!cloudBatch && configuration.snapshot.device === 'CPU';
			// Après un repli CPU ou un refus du serveur, laisser finir les envois déjà lancés.
			if (!this.cloudCpu) {
				await runBatchWorkerPool(
					this.executionItems,
					cloudBatch ? CLOUD_BATCH_SEGMENTATION_CONCURRENCY : BATCH_SEGMENTATION_CONCURRENCY,
					async (row) => {
						if (cloudBatch && (this.cloudCpu || cloudResumeAt > Date.now())) return;
						const item = flow ? await flow.takeReady('segmentation', remaining) : row;
						if (cloudBatch && (this.cloudCpu || cloudResumeAt > Date.now())) return;
						await this.runItem(item, configuration, overwriteExistingSubtitles, cloudBatch);
					}
				);
			}
			if (cloudBatch) {
				const retries = this.executionItems.filter(
					(item) => this.deferred.has(item) || item.segmentation.status === 'queued'
				);
				while (retries.length) {
					const item = flow ? await flow.takeReady('segmentation', retries) : retries.shift()!;
					while (this.deferred.has(item) || item.segmentation.status === 'queued') {
						await this.waitForCloud(item, this.cloudCpu);
						await this.runItem(item, configuration, overwriteExistingSubtitles, cloudBatch);
					}
				}
			}
		} finally {
			this.activeItem = null;
			unlisten?.();
			try {
				await this.flushSave();
			} finally {
				release();
			}
		}
	}

	/** @param {BatchProjectItem} item Projet disponible. @param {BatchSegmentationRunConfiguration} configuration Réglages confirmés. @returns {void} Initialise le suivi sans modifier les autres projets. */
	private queue(item: BatchProjectItem, configuration: BatchSegmentationRunConfiguration): void {
		item.segmentation.status = 'queued';
		item.segmentation.progress = 0;
		item.segmentation.error = null;
		item.segmentation.segmentsApplied = 0;
		item.segmentation.review = {
			total: 0,
			pending: 0,
			lowConfidence: 0,
			coverage: 0,
			long: 0
		};
		item.segmentation.settingsSnapshot = configuration.snapshot;
		item.segmentation.startedAt = null;
		item.segmentation.completedAt = null;
		this.notify(item, 'queued');
	}

	/** @param {BatchProjectItem} item Prochain envoi Cloud.
	 * @param {boolean} cpu Réserver un traitement CPU distant.
	 * @returns {Promise<void>} Attend le serveur et la fenêtre glissante du CPU distant. */
	private async waitForCloud(item: BatchProjectItem, cpu: boolean): Promise<void> {
		const resumeAt = Math.max(
			cloudResumeAt,
			cpu && cpuStarts.length >= 4 ? cpuStarts[0] + cpuWindowMs : 0
		);
		if (resumeAt > Date.now()) {
			this.liveByProject.set(item.projectId, { message: null, indeterminate: true, resumeAt });
			this.notify(item, 'queued');
			while (resumeAt > Date.now())
				await new Promise((resolve) =>
					setTimeout(resolve, Math.min(2_147_483_647, resumeAt - Date.now()))
				);
			this.liveByProject.delete(item.projectId);
		}
		if (cpu) recordCloudCpu();
	}

	/**
	 * Applique un événement backend à sa ligne corrélée, ou à la tâche locale active.
	 * @param {{ message?: string; progress?: number; itemId?: string | null }} payload Statut backend.
	 * @returns {void}
	 */
	handleStatus(payload: { message?: string; progress?: number; itemId?: string | null }): void {
		const item = payload.itemId
			? this.executionItems.find((candidate) => String(candidate.projectId) === payload.itemId)
			: this.activeItem;
		if (!item || item.segmentation.status !== 'processing') return;
		if (payload.itemId && payload.message === 'queued_cpu') this.cloudCpu = true;
		const current = this.liveByProject.get(item.projectId) ?? {
			message: null,
			indeterminate: false
		};
		const message = typeof payload.message === 'string' ? payload.message : current.message;
		this.liveByProject.set(item.projectId, {
			message,
			indeterminate: typeof payload.progress !== 'number'
		});
		if (typeof payload.progress === 'number') {
			const normalized = Math.max(0, Math.min(100, payload.progress));
			const fixed: Record<string, number> = {
				preparing: 2,
				queued_alignment: 10,
				queued_gpu: 12,
				queued_cpu: 12,
				segmenting: 24,
				transcribing: 42,
				matching: 60,
				building: 70,
				alignment_complete: 75,
				queued_timing: 78,
				timing: 84,
				splitting: 92
			};
			item.segmentation.progress =
				payload.itemId == null
					? Math.round(normalized * 0.9)
					: message === 'uploading'
						? Math.round(normalized * 0.08 + 2)
						: ((message ? fixed[message] : undefined) ?? item.segmentation.progress);
		}
		this.notify(item, 'processing');
		this.scheduleSave();
	}

	/**
	 * Exécute un projet puis poursuit la queue quel que soit son résultat.
	 * @param {BatchProjectItem} item Projet actif.
	 * @param {BatchSegmentationRunConfiguration} configuration Configuration commune.
	 * @param {boolean} overwriteExistingSubtitles Autorisation d'écrasement.
	 * @returns {Promise<void>} Promesse résolue après un statut terminal.
	 */
	private async runItem(
		item: BatchProjectItem,
		configuration: BatchSegmentationRunConfiguration,
		overwriteExistingSubtitles: boolean,
		cloudBatch: CloudAlignmentBatch | null
	): Promise<void> {
		if (this.deferred.delete(item)) this.queue(item, configuration);
		if (!cloudBatch) this.activeItem = item;
		const retry = item.segmentation.startedAt !== null;
		const gpuRequest = cloudBatch && !this.cloudCpu;
		this.liveByProject.set(item.projectId, { message: null, indeterminate: true });
		item.segmentation.status = 'processing';
		item.segmentation.startedAt = new Date();
		this.notify(item, 'processing');
		try {
			await this.saveNow();
			if (item.media.status !== 'completed') throw new Error('MEDIA_NOT_READY');
			const result = await this.processItem(
				item,
				configuration,
				overwriteExistingSubtitles,
				(progress, activity) => {
					item.segmentation.progress = Math.max(0, Math.min(99, Math.round(progress)));
					this.liveByProject.set(item.projectId, { message: null, indeterminate: false });
					this.notify(item, activity);
					this.scheduleSave();
				},
				cloudBatch
					? {
							batchId: cloudBatch.batchId,
							itemId: String(item.projectId)
						}
					: undefined
			);
			if (gpuRequest && result.cloudGpuFallbackToCpu) {
				this.cloudCpu = true;
				recordCloudCpu();
			}
			item.segmentation.segmentsApplied = result.segmentsApplied;
			item.segmentation.review = result.review;
			item.segmentation.status = classifyBatchSegmentationStatus(
				item.segmentation.status,
				result.review
			);
			item.segmentation.progress = 100;
			item.segmentation.error = null;
			item.segmentation.completedAt = new Date();
			await this.saveNow();
			this.notify(item, 'completed');
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (cloudBatch && deferCloud(message, this.cloudCpu) && !retry) {
				AnalyticsService.diagnose('batch_segmentation', 'wait', error, {
					mode: 'cloud',
					code: 'rate_limit',
					attempt: 1
				});
				item.segmentation.status = 'queued';
				this.notify(item, 'queued');
				return;
			}
			item.segmentation.status = 'failed';
			AnalyticsService.diagnose('batch_segmentation', 'finish', error, {
				mode: configuration.mode === 'api' ? 'cloud' : 'local',
				attempt: retry ? 2 : 1
			});
			item.segmentation.error = message;
			item.segmentation.completedAt = new Date();
			await this.saveNow().catch(() => undefined);
			this.notify(item, 'failed');
		} finally {
			if (this.activeItem === item) {
				this.activeItem = null;
			}
			this.liveByProject.delete(item.projectId);
		}
	}

	/**
	 * Charge, segmente et sauvegarde un projet sans modifier le projet global.
	 * @param {BatchProjectItem} item Projet cible.
	 * @param {BatchSegmentationRunConfiguration} configuration Configuration commune.
	 * @param {boolean} overwriteExistingSubtitles Autorisation d'écrasement.
	 * @param {(progress: number, activity: BatchSegmentationActivity) => void} report Progression applicative.
	 * @param {{ batchId: string; itemId: string } | undefined} cloudBatch Lot cloud partagé, le cas échéant.
	 * @returns {Promise<BatchSegmentationProcessResult>} Résultat relu depuis les clips appliqués.
	 */
	private async processProjectItem(
		item: BatchProjectItem,
		configuration: BatchSegmentationRunConfiguration,
		overwriteExistingSubtitles: boolean,
		report: (progress: number, activity: BatchSegmentationActivity) => void,
		cloudBatch: { batchId: string; itemId: string } | undefined
	): Promise<BatchSegmentationProcessResult> {
		const project = await this.loadProject(item.projectId);
		const response = await this.runForProject(
			project,
			configuration,
			overwriteExistingSubtitles,
			() => report(94, 'applying'),
			cloudBatch
		);
		if (!response || response.status !== 'completed') {
			throw new Error(response?.status === 'failed' ? response.message : 'SEGMENTATION_CANCELLED');
		}
		const review = this.getReview(project);
		project.detail.updateTimestamp();
		report(98, 'saving');
		await this.saveProject(project);
		return {
			segmentsApplied: response.segmentsApplied,
			review,
			cloudGpuFallbackToCpu: response.cloudGpuFallbackToCpu
		};
	}

	/**
	 * Publie l'état courant vers le workspace.
	 * @param {BatchProjectItem} item Ligne modifiée.
	 * @param {BatchSegmentationActivity} activity Activité courante.
	 * @returns {void}
	 */
	private notify(item: BatchProjectItem, activity: BatchSegmentationActivity): void {
		this.onUpdate?.(
			item,
			activity,
			this.getQueueProgress(),
			this.liveByProject.get(item.projectId) ?? { message: null, indeterminate: false }
		);
	}

	/**
	 * Calcule le résumé de l'exécution courante.
	 * @returns {BatchSegmentationQueueProgress} Compteurs de la queue.
	 */
	private getQueueProgress(): BatchSegmentationQueueProgress {
		const initialized = this.executionItems.filter((item) => !this.deferred.has(item));
		const active = initialized.filter((item) => item.segmentation.status === 'processing').length;
		const total = this.executionItems.length;
		return {
			active,
			completed: initialized.filter((item) =>
				['auto_verified', 'manually_verified'].includes(item.segmentation.status)
			).length,
			needsReview: initialized.filter((item) => item.segmentation.status === 'needs_review').length,
			failed: initialized.filter((item) => item.segmentation.status === 'failed').length,
			remaining:
				this.deferred.size +
				initialized.filter((item) => item.segmentation.status === 'queued').length,
			progress: Math.round(
				initialized.reduce(
					(sum, item) =>
						sum +
						(['auto_verified', 'needs_review', 'manually_verified', 'failed'].includes(
							item.segmentation.status
						)
							? 100
							: item.segmentation.progress),
					0
				) / Math.max(total, 1)
			),
			total
		};
	}

	/**
	 * Programme une sauvegarde Batch au plus une fois toutes les 350 ms.
	 * @returns {void}
	 */
	private scheduleSave(): void {
		if (this.saveTimer) return;
		this.saveTimer = setTimeout(() => {
			this.saveTimer = null;
			void this.enqueueSave().catch(() => undefined);
		}, 350);
	}

	/**
	 * Sauvegarde immédiatement une transition importante.
	 * @returns {Promise<void>} Promesse de l'écriture sérialisée.
	 */
	private async saveNow(): Promise<void> {
		if (this.saveTimer) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
		await this.enqueueSave();
	}

	/**
	 * Ajoute une sauvegarde à la chaîne d'écritures.
	 * @returns {Promise<void>} Promesse de cette sauvegarde.
	 */
	private enqueueSave(): Promise<void> {
		const batch = this.batch!;
		batch.updatedAt = new Date();
		const current = this.saveChain.catch(() => undefined).then(() => this.saveBatch(batch));
		this.saveChain = current;
		return current;
	}

	/**
	 * Force toute sauvegarde différée avant la fin de la queue.
	 * @returns {Promise<void>} Promesse résolue après synchronisation.
	 */
	private async flushSave(): Promise<void> {
		if (this.saveTimer) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
		await this.enqueueSave();
	}
}
