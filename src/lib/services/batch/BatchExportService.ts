import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { startRun, finishRun, type BatchRun } from '$lib/services/export/batchRuns';
import { promptSession } from '$lib/services/app/promptSession.svelte';
import { videoFileExtension } from '$lib/constants/export';
import { AssetClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { TrackType } from '$lib/classes/enums';
import { type Batch, type BatchProjectItem } from '$lib/classes/project/Batch';
import { type Project } from '$lib/classes/project/Project';
import { ExportState } from '$lib/classes/export/Exportation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { join } from '@tauri-apps/api/path';
import { exists } from '@tauri-apps/plugin-fs';
import Exporter, {
	captureVideoOptions,
	resolveProjectVideoExportRange
} from '$lib/services/export/Exporter';
import { generateYouTubeChapters, type YouTubeChaptersChoice } from '../export/youtubeChapters';
import { generateSubtitlesJson } from '../export/subtitleContent';
import ExportService from '../export/ExportService';
import ExportFileService from '../export/ExportFileService';
import { BatchService } from './BatchService';
import { ProjectService } from '../project/ProjectService';
import {
	DEFAULT_RECITATION_CUT_MARGIN_MS,
	DEFAULT_RECITATION_MINIMUM_SILENCE_MS
} from '$lib/classes/project/ProjectEditorState.svelte';

import ExportQueue, { exportMediaTracks } from '../export/ExportQueue';
import { BatchWorkspaceWorkflow } from './BatchWorkspaceWorkflow.svelte';
import { runBatchWorkerPool } from './BatchWorkerPool';

/**
 * Préserve l'ordre de réservation et de soumission, puis superpose les rendus.
 * @param {T[]} items Sorties confirmées.
 * @param {(item: T, index: number, submitted: () => void) => Promise<void>} process Traitement jusqu'au résultat final.
 * @returns {Promise<void>} Fin de tous les rendus lancés.
 */
export async function runBatchVideos<T>(
	items: T[],
	process: (item: T, index: number, submitted: () => void) => Promise<void>
): Promise<void> {
	let previous = Promise.resolve();
	let failure: { error: unknown } | undefined;
	await runBatchWorkerPool(
		[...items.entries()],
		ExportQueue.videoConcurrency(),
		async ([index, item]) => {
			const ready = previous;
			let submitted!: () => void;
			previous = new Promise<void>((resolve) => (submitted = resolve));
			await ready;
			try {
				if (!failure) await process(item, index, submitted);
			} catch (error) {
				// Attendre l'autre rendu avant de libérer le plan en cas d'erreur de sauvegarde.
				failure = { error };
			} finally {
				submitted();
			}
		}
	);
	if (failure) throw failure.error;
}

export type BatchExportEligibilityReason =
	| 'PROJECT_MISSING'
	| 'MEDIA_NOT_READY'
	| 'AUDIO_TRACK_EMPTY'
	| 'INVALID_DURATION'
	| 'SUBTITLES_MISSING'
	| 'EXPORT_ACTIVE'
	| 'ASSET_MISSING'
	| 'EXPORT_SETTINGS_INVALID';

export interface BatchExportEligibility {
	item: BatchProjectItem;
	outputPath?: string;
	deferredBatchId?: number;
	summary?: { stamp: number; hasSubtitles: boolean; batchId: number | null };
	project: Project | null;
	reason: BatchExportEligibilityReason | null;
}

export interface BatchExportProgress {
	activeProjectName: string | null;
	completed: number;
	failed: number;
	remaining: number;
	total: number;
}

export type BatchExportOperation =
	| {
			kind: 'video';
			batch: Batch;
			inspection: BatchExportEligibility[];
			outputFolder: string;
			includeNotReady: boolean;
			exportOnlyRecitation: boolean;
	  }
	| {
			kind: 'youtube';
			inspection: BatchExportEligibility[];
			outputFolder: string;
			choice: YouTubeChaptersChoice;
			exportOnlyRecitation: boolean;
	  }
	| {
			kind: 'subtitles';
			inspection: BatchExportEligibility[];
			outputFolder: string;
	  };

type BatchExportUpdate = (item: BatchProjectItem, progress: BatchExportProgress) => void;

export interface BatchExportServiceOptions {
	loadProject?: (projectId: number) => Promise<Project>;
	saveProject?: (project: Project) => Promise<void>;
	saveBatch?: (batch: Batch) => Promise<void>;
	queueProject?: typeof Exporter.queueProjectVideo;
	waitForExport?: (exportId: number, onProgress: (progress: number) => void) => Promise<void>;
	pathExists?: (path: string) => Promise<boolean>;
	saveTextFile?: (
		fileName: string,
		content: string,
		outputFolder: string,
		exportLabel: string,
		trackInExportMonitor: boolean
	) => Promise<string>;
	onUpdate?: BatchExportUpdate;
}

/**
 * Nettoie un nom de projet pour l'utiliser comme nom de fichier sans extension.
 * @param {string} name Nom du projet.
 * @returns {string} Nom sûr et non vide.
 */
export function sanitizeBatchExportFileName(name: string): string {
	let safeName = '';
	for (const character of name) {
		safeName += character.charCodeAt(0) <= 31 || '<>:"/\\|?*'.includes(character) ? '_' : character;
	}
	const sanitized = safeName.replace(/[. ]+$/g, '').trim();
	if (!sanitized) return 'project';
	return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(sanitized)
		? `_${sanitized}`
		: sanitized;
}

/**
 * Inspecte tous les projets dans l'ordre du Batch avant confirmation.
 * @param {BatchProjectItem[]} items Projets à inspecter.
 * @param {boolean} lightweight Ne retenir que les métadonnées nécessaires au bilan.
 * @param {string} [runId] Autorise les autres variantes de cette même exécution.
 * @returns {Promise<BatchExportEligibility[]>} Projets chargés et raisons d'incompatibilité.
 */
export async function inspectBatchExportEligibility(
	items: BatchProjectItem[],
	lightweight = false,
	runId?: string
): Promise<BatchExportEligibility[]> {
	const results: BatchExportEligibility[] = [];
	for (const item of [...items].sort((left, right) => left.order - right.order)) {
		try {
			const project = await ProjectService.load(item.projectId);
			const { tracks } = project.content.timeline;
			const audioTracks = tracks.filter((t) => t.type === TrackType.Audio);
			const subtitleTrack = project.content.timeline.getSubtitleTrack();
			const audioDuration = Math.max(0, ...audioTracks.map((t) => t.getDuration().ms));
			const settings = project.projectEditorState.export;
			const activeExport = globalState.exportations.some(
				(exportation) =>
					exportation.sourceProjectId === item.projectId &&
					exportation.isOnGoing() &&
					(!runId || exportation.batch?.runId !== runId)
			);
			// Le fond aléatoire masque les anciennes pistes vidéo uniquement si un dossier est configuré.
			const replaceVideo =
				settings.addRandomBackground &&
				!settings.exportWithoutBackground &&
				globalState.settings?.exportSettings.randomBackgroundFolder.trim();
			const usedAssetIds = new Set(
				exportMediaTracks(project)
					.filter((track) => !replaceVideo || track.type !== TrackType.Video)
					.flatMap((track) =>
						track.clips.filter((clip) => clip instanceof AssetClip).map((clip) => clip.assetId)
					)
			);
			const usedAssets = project.content.assets.filter((asset) => usedAssetIds.has(asset.id));
			let reason: BatchExportEligibilityReason | null = null;
			if (activeExport) reason = 'EXPORT_ACTIVE';
			else if (item.media.status !== 'completed') reason = 'MEDIA_NOT_READY';
			else if (!audioTracks.some((t) => t.clips.length)) reason = 'AUDIO_TRACK_EMPTY';
			else if (!Number.isFinite(audioDuration) || audioDuration <= 0) reason = 'INVALID_DURATION';
			else if (
				!(await Promise.all(usedAssets.map((asset) => exists(asset.filePath)))).every(Boolean)
			)
				reason = 'ASSET_MISSING';
			else if (!Number.isFinite(settings.fps) || settings.fps <= 0)
				reason = 'EXPORT_SETTINGS_INVALID';
			else if (
				!subtitleTrack.clips.some(
					(clip) =>
						project.kind === 'speech' ||
						clip.type === 'Subtitle' ||
						clip.type === 'Pre-defined Subtitle'
				)
			)
				reason = 'SUBTITLES_MISSING';
			else
				[settings.videoStartTime, settings.videoEndTime] = resolveProjectVideoExportRange(
					settings.videoStartTime,
					settings.videoEndTime,
					project.content.timeline.getLongestTrackDuration().ms
				);
			results.push(
				lightweight
					? {
							item,
							reason,
							project: null,
							summary: {
								stamp: project.detail.updatedAt.getTime(),
								batchId: project.detail.batchId,
								hasSubtitles: subtitleTrack.clips.some(
									(c) => project.kind === 'speech' || c instanceof SubtitleClip
								)
							}
						}
					: { item, project, reason }
			);
		} catch {
			results.push({ item, project: null, reason: 'PROJECT_MISSING' });
		}
	}
	return results;
}

/** @param {BatchExportEligibility} result Résumé approuvé.
 * @param {boolean} video Vérifier à nouveau les contraintes vidéo.
 * @param {boolean} includeNotReady Accepte une vidéo sans sous-titres si confirmé.
 * @returns {Promise<Project>} Document libérable après la sortie courante. */
async function resolveExport(
	result: BatchExportEligibility,
	video = false,
	includeNotReady = false
): Promise<Project> {
	if (result.deferredBatchId !== undefined) {
		// Le contrôle doit porter sur le résultat des opérations précédentes.
		const flow = BatchWorkspaceWorkflow.running.get(result.deferredBatchId);
		await flow?.waitFor('export', result.item.projectId);
		const [entry] = await inspectBatchExportEligibility([result.item]);
		if (!entry.project || entry.project.detail.batchId !== result.deferredBatchId)
			throw Error('EXPORT_SOURCE_CHANGED');
		if (video && entry.reason && !(includeNotReady && entry.reason === 'SUBTITLES_MISSING'))
			throw Error(entry.reason);
		return entry.project;
	}
	if (result.project) return result.project;
	const [entry] = await inspectBatchExportEligibility([result.item]);
	const p = entry.project;
	if (
		!p ||
		p.detail.batchId !== result.summary?.batchId ||
		p.detail.updatedAt.getTime() !== result.summary.stamp ||
		(video && entry.reason !== result.reason)
	)
		throw Error('EXPORT_SOURCE_CHANGED');
	return p;
}

export class BatchExportService {
	private readonly saveBatch: NonNullable<BatchExportServiceOptions['saveBatch']>;
	private readonly queueProject: NonNullable<BatchExportServiceOptions['queueProject']>;
	private readonly waitForExport: NonNullable<BatchExportServiceOptions['waitForExport']>;
	private readonly pathExists: NonNullable<BatchExportServiceOptions['pathExists']>;
	private readonly saveTextFile: NonNullable<BatchExportServiceOptions['saveTextFile']>;
	private readonly onUpdate?: BatchExportUpdate;
	private saveChain: Promise<void> = Promise.resolve();

	/**
	 * Crée l'orchestrateur au-dessus de la queue vidéo existante.
	 * @param {BatchExportServiceOptions} options Dépendances injectables et callback de progression.
	 */
	constructor(options: BatchExportServiceOptions = {}) {
		this.saveBatch = options.saveBatch ?? BatchService.save.bind(BatchService);
		this.queueProject = options.queueProject ?? Exporter.queueProjectVideo.bind(Exporter);
		this.waitForExport = options.waitForExport ?? this.waitForRuntimeExport.bind(this);
		this.pathExists = options.pathExists ?? exists;
		this.saveTextFile =
			options.saveTextFile ?? ExportFileService.saveTextFileToFolder.bind(ExportFileService);
		this.onUpdate = options.onUpdate;
	}

	/**
	 * Exécute le format d'export Batch demandé derrière une interface unique.
	 * @param {BatchExportOperation} operation Export confirmé par le workspace.
	 * @returns {Promise<BatchExportProgress>} Résumé final de l'opération.
	 */
	runOperation(operation: BatchExportOperation): Promise<BatchExportProgress> {
		switch (operation.kind) {
			case 'video':
				return this.run(
					operation.batch,
					operation.inspection,
					operation.outputFolder,
					operation.includeNotReady,
					operation.exportOnlyRecitation
				);
			case 'youtube':
				return this.runYouTubeChapters(
					operation.inspection,
					operation.outputFolder,
					operation.choice,
					operation.exportOnlyRecitation
				);
			case 'subtitles':
				return this.runSubtitlesJson(operation.inspection, operation.outputFolder);
		}
	}

	/**
	 * Exporte un fichier de chapitres YouTube par projet chargé.
	 * @param {BatchExportEligibility[]} inspection Projets sélectionnés déjà chargés.
	 * @param {string} outputFolder Dossier de sortie commun.
	 * @param {YouTubeChaptersChoice} choice Regroupement par sourate, verset, hizb, juz ou rubʿ.
	 * @param {boolean} exportOnlyRecitation Retire les silences et passages hors récitation.
	 * @returns {Promise<BatchExportProgress>} Résumé final.
	 */
	async runYouTubeChapters(
		inspection: BatchExportEligibility[],
		outputFolder: string,
		choice: YouTubeChaptersChoice,
		exportOnlyRecitation: boolean = false
	): Promise<BatchExportProgress> {
		const projects = inspection
			.filter((result) => result.project || result.summary || result.deferredBatchId !== undefined)
			.sort((left, right) => left.item.order - right.item.order);
		const reservedPaths = new Set<string>();
		let completed = 0;
		let failed = inspection.length - projects.length;
		for (const [index, result] of projects.entries()) {
			this.notify(
				result.item,
				result.item.projectName,
				completed,
				failed,
				projects.length - index - 1,
				inspection.length
			);
			try {
				const project = await resolveExport(result);
				const surahCount = new Set(
					project.content.timeline
						.getRecitationTrack()
						.clips.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip)
						.map((clip) => clip.surah)
				).size;
				const chapters = await generateYouTubeChapters(
					project,
					choice,
					exportOnlyRecitation,
					surahCount === 1
						? '<timestamp> Verse <verse-number>'
						: '<timestamp> Surah <surah-number>, Verse <verse-number>',
					globalState.settings?.exportSettings?.includeQuranCaptionPromotion &&
						globalState.settings.exportSettings.quranCaptionPromotionPosition === 'start'
				);
				if (chapters.chapterCount === 0) throw new Error('SUBTITLES_MISSING');
				const outputPath = await this.reserveOutputPath(
					outputFolder,
					`qurancaption_chapters_${sanitizeBatchExportFileName(result.item.projectName)}`,
					'txt',
					reservedPaths
				);
				await this.saveTextFile(
					outputPath.split(/[/\\]/).at(-1)!,
					chapters.content,
					outputFolder,
					'YouTube chapters',
					false
				);
				completed++;
			} catch {
				failed++;
			}
			this.notify(
				result.item,
				null,
				completed,
				failed,
				projects.length - index - 1,
				inspection.length
			);
		}
		return { activeProjectName: null, completed, failed, remaining: 0, total: inspection.length };
	}

	/**
	 * Exporte un fichier JSON de sous-titres par projet chargé.
	 * @param {BatchExportEligibility[]} inspection Projets sélectionnés déjà chargés.
	 * @param {string} outputFolder Dossier de sortie commun.
	 * @returns {Promise<BatchExportProgress>} Résumé final.
	 */
	async runSubtitlesJson(
		inspection: BatchExportEligibility[],
		outputFolder: string
	): Promise<BatchExportProgress> {
		const projects = inspection
			.filter((result) => result.project || result.summary || result.deferredBatchId !== undefined)
			.sort((left, right) => left.item.order - right.item.order);
		const reservedPaths = new Set<string>();
		let completed = 0;
		let failed = inspection.length - projects.length;
		for (const [index, result] of projects.entries()) {
			this.notify(
				result.item,
				result.item.projectName,
				completed,
				failed,
				projects.length - index - 1,
				inspection.length
			);
			try {
				const project = await resolveExport(result);
				const subtitles = generateSubtitlesJson(project);
				if (subtitles.segmentCount === 0) throw new Error('SUBTITLES_MISSING');
				const outputPath = await this.reserveOutputPath(
					outputFolder,
					`qurancaption_subtitles_data_${sanitizeBatchExportFileName(result.item.projectName)}`,
					'json',
					reservedPaths
				);
				await this.saveTextFile(
					outputPath.split(/[/\\]/).at(-1)!,
					subtitles.content,
					outputFolder,
					'Subtitle JSON',
					false
				);
				completed++;
			} catch {
				failed++;
			}
			this.notify(
				result.item,
				null,
				completed,
				failed,
				projects.length - index - 1,
				inspection.length
			);
		}
		return { activeProjectName: null, completed, failed, remaining: 0, total: inspection.length };
	}

	/**
	 * Exporte les projets éligibles selon le parallélisme de la file, sans arrêter la queue après un échec.
	 * @param {Batch} batch Batch dont les statuts sont persistés.
	 * @param {{run:BatchRun;index:number;submitted:()=>void}} [variant] Position dans le plan des variantes.
	 * @param {BatchExportEligibility[]} inspection Résultats confirmés par l'utilisateur.
	 * @param {string} outputFolder Dossier de sortie commun.
	 * @param {boolean} includeNotReady Inclut les projets chargeables malgré leur avertissement.
	 * @param {boolean} exportOnlyRecitation Force les réglages de récitation par défaut sur les copies exportées.
	 * @returns {Promise<BatchExportProgress>} Résumé final.
	 */
	async run(
		batch: Batch,
		inspection: BatchExportEligibility[],
		outputFolder: string,
		includeNotReady: boolean = false,
		exportOnlyRecitation: boolean = false,
		variant?: { run: BatchRun; index: number; submitted: () => void }
	): Promise<BatchExportProgress> {
		const options = captureVideoOptions();
		const eligible = inspection
			.filter(
				(result) =>
					(result.project || result.summary || result.deferredBatchId !== undefined) &&
					(result.reason === null || (includeNotReady && result.reason === 'SUBTITLES_MISSING'))
			)
			.sort((left, right) => left.item.order - right.item.order);
		const eligibleIds = new Set(eligible.map((result) => result.item.projectId));
		const reservedPaths = new Set<string>();
		for (const result of inspection.filter((entry) => !eligibleIds.has(entry.item.projectId))) {
			result.item.export.status = 'failed';
			result.item.export.progress = 0;
			result.item.export.error = result.reason;
		}
		for (const result of eligible) {
			result.item.export.status = 'queued';
			result.item.export.progress = 0;
			result.item.export.error = null;
		}
		await this.persist(batch);

		let completed = 0;
		let failed = 0;
		const run = variant?.run ?? startRun(batch, eligible, inspection.length - eligible.length);
		try {
			let remaining = eligible.length;
			const active = new Set<BatchProjectItem>();
			await runBatchVideos(eligible, async (result, index, submitted) => {
				remaining--;
				active.add(result.item);
				const item = result.item;

				item.export.status = 'processing';
				item.export.progress = 0;
				this.notify(item, result.item.projectName, completed, failed, remaining, eligible.length);
				await this.persist(batch);
				try {
					const project = await resolveExport(result, true, includeNotReady);
					const extension = videoFileExtension(project.projectEditorState.export);
					const subtitleClips =
						project.detail.kind === 'speech'
							? []
							: project.content.timeline
									.getRecitationTrack()
									.clips.filter((clip): clip is SubtitleClip => clip.type === 'Subtitle');
					const outputPath =
						result.outputPath ??
						(await this.reserveOutputPath(
							outputFolder,
							sanitizeBatchExportFileName(
								project.detail.generateExportFileName(
									project.projectEditorState.export,
									subtitleClips,
									options.fileNameFormats[project.detail.kind]
								)
							),
							extension,
							reservedPaths
						));
					item.export.outputPath = outputPath;
					const exportProject = exportOnlyRecitation ? project.clone() : project;
					if (exportOnlyRecitation) {
						exportProject.projectEditorState.export.exportOnlyRecitation = true;
						exportProject.projectEditorState.export.recitationCutMarginMs =
							DEFAULT_RECITATION_CUT_MARGIN_MS;
						exportProject.projectEditorState.export.recitationMinimumSilenceMs =
							DEFAULT_RECITATION_MINIMUM_SILENCE_MS;
					}
					const exportId = await this.queueProject(
						exportProject,
						outputPath,
						options,
						'batch',
						run.outputs[variant?.index ?? index]
					);
					(variant?.submitted ?? submitted)();
					await this.waitForExport(exportId, (progress) => {
						item.export.progress = progress;

						this.notify(
							item,
							result.item.projectName,
							completed,
							failed,
							remaining,
							eligible.length
						);
					});
					// Android fournit l’URI publiée uniquement à la fin de l’export.
					item.export.outputPath =
						globalState.exportations.find((job) => job.exportId === exportId)?.finalFilePath ??
						outputPath;
					item.export.status = 'completed';
					item.export.progress = 100;
					item.export.exportedAt = new Date();
					completed++;
				} catch (error) {
					AnalyticsService.diagnose('batch_export', 'finish', error);
					item.export.status = 'failed';
					promptSession.failed = true;
					item.export.error = String(error);
					run.failures.set(variant?.index ?? index, String(error));
					failed++;
				}
				active.delete(item);
				this.notify(
					item,
					active.values().next().value?.projectName ?? null,
					completed,
					failed,
					remaining,
					eligible.length
				);
				await this.persist(batch);
			});
		} catch (error) {
			promptSession.failed = true;
			throw error;
		} finally {
			if (!variant) finishRun(run);
		}
		return { activeProjectName: null, completed, failed, remaining: 0, total: eligible.length };
	}

	/**
	 * Réserve un chemin disponible en suffixant les collisions existantes ou déjà planifiées.
	 * @param {string} folder Dossier commun.
	 * @param {string} baseName Nom sans extension.
	 * @param {string} extension Extension sans point.
	 * @param {Set<string>} reservedPaths Chemins réservés par l'exécution courante.
	 * @returns {Promise<string>} Chemin final unique.
	 */
	async reserveOutputPath(
		folder: string,
		baseName: string,
		extension: string,
		reservedPaths: Set<string>
	): Promise<string> {
		let suffix = 0;
		while (true) {
			const fileName = `${baseName}${suffix === 0 ? '' : `-${suffix}`}.${extension}`;
			const outputPath = await ExportService.constrainFilePathLength(await join(folder, fileName));
			if (!reservedPaths.has(outputPath.toLowerCase()) && !(await this.pathExists(outputPath))) {
				reservedPaths.add(outputPath.toLowerCase());
				return outputPath;
			}
			suffix++;
		}
	}

	/**
	 * Attend l'état terminal d'un export existant et relaie sa progression.
	 * @param {number} exportId Identifiant runtime de l'Export Monitor.
	 * @param {(progress: number) => void} onProgress Callback de progression.
	 * @returns {Promise<void>} Promesse rejetée si l'export échoue ou est annulé.
	 */
	private async waitForRuntimeExport(
		exportId: number,
		onProgress: (progress: number) => void
	): Promise<void> {
		while (true) {
			const exportation = ExportService.findExportById(exportId);
			if (!exportation) throw new Error('EXPORT_MISSING');
			onProgress(exportation.percentageProgress);
			if (exportation.currentState === ExportState.Exported) return;
			if (
				exportation.currentState === ExportState.Error ||
				exportation.currentState === ExportState.Canceled
			)
				throw new Error(exportation.errorLog || exportation.currentState);
			await new Promise((resolve) => setTimeout(resolve, 500));
		}
	}

	/**
	 * Sauvegarde le manifeste après chaque transition durable.
	 * @param {Batch} batch Batch à sauvegarder.
	 * @returns {Promise<void>} Promesse résolue après l'écriture.
	 */
	private persist(batch: Batch): Promise<void> {
		batch.updatedAt = new Date();
		this.saveChain = this.saveChain.catch(() => undefined).then(() => this.saveBatch(batch));
		return this.saveChain;
	}

	/**
	 * Publie un résumé compact pour le workspace.
	 * @param {BatchProjectItem} item Projet venant de changer.
	 * @param {string | null} activeProjectName Projet actif éventuel.
	 * @param {number} completed Nombre de succès.
	 * @param {number} failed Nombre d'échecs.
	 * @param {number} remaining Nombre restant.
	 * @param {number} total Nombre total éligible.
	 * @returns {void}
	 */
	private notify(
		item: BatchProjectItem,
		activeProjectName: string | null,
		completed: number,
		failed: number,
		remaining: number,
		total: number
	): void {
		this.onUpdate?.(item, { activeProjectName, completed, failed, remaining, total });
	}
}
