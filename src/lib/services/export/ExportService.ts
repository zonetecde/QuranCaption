import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import Settings from '$lib/classes/settings/Settings.svelte';
import { promptSession, beginQueue } from '$lib/services/app/promptSession.svelte';
import { exportSplits, shareSplits } from '../translations/communitySplits';
import { youtubePassages } from './youtubeMetadata';
import { outputDimensions, retainedRanges, promotionDuration } from './exportRanges';
import { durationMs, toSeconds } from '$lib/core/time';
import { isAndroid, isIOS } from '$lib/platform/capabilities';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import { type Project } from '$lib/classes/project/Project';
import { exists, mkdir, writeTextFile } from '@tauri-apps/plugin-fs';
import { v4Path } from '$lib/platform/appData';
import { documentDir, isAbsolute, join } from '@tauri-apps/api/path';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openPath } from '@tauri-apps/plugin-opener';
import { globalState } from '$lib/runes/globalState.svelte';
import Exportation, {
	ExportKind,
	ExportState,
	type ExportLogEntry
} from '$lib/classes/export/Exportation.svelte';
import { projectFiles } from '$lib/platform/atomicWrite';
import { encodeProject } from '$lib/editor/session/projectFile';
import { ProjectService } from '../project/ProjectService';
import { listen, type Event as TauriEvent } from '@tauri-apps/api/event';
import { deriveQuranReflectionContext } from '../quran/QuranReflectionService';
import { Quran } from '$lib/classes/quran/Quran';
import { notifyLongTaskCompletion } from '../app/UserAttentionService';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import ModalManager from '$lib/components/modals/ModalManager';
import { i18nObject, isLocale } from '$lib/i18n/i18n-util';

/**
 * Parse une date ISO en timestamp millisecondes.
 * Retourne `null` si la valeur est invalide.
 */
function parseIsoDateMs(value: string): number | null {
	const parsed = new Date(value).getTime();
	return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Partage les libellés entre le moniteur et la notification sans modifier les états sérialisés.
 * @returns {Record<ExportState, string>} Libellés traduits.
 */
export function getExportStateLabels(): Record<ExportState, string> {
	const monitor = get(LL).exporterMonitor as unknown as Record<string, () => string>;
	return {
		[ExportState.WaitingForRecord]: monitor.statePending(),
		[ExportState.Recording]: monitor.stateRecording(),
		[ExportState.AddingAudio]: monitor.stateAddingAudio(),
		[ExportState.ProcessingBackground]: monitor.stateProcessingBackground(),
		[ExportState.AddingSubtitles]: monitor.stateSubtitles(),
		[ExportState.CreatingVideo]: monitor.stateRendering(),
		[ExportState.MergingFiles]: monitor.stateMerging(),
		[ExportState.CapturingFrames]: monitor.stateCapturing(),
		[ExportState.Initializing]: monitor.stateInitializing(),
		[ExportState.Exported]: monitor.stateExported(),
		[ExportState.Error]: monitor.stateError(),
		[ExportState.Canceled]: monitor.stateCanceled()
	};
}

export interface AddExportOptions {
	exportKind?: ExportKind;
	allowOverwrite?: boolean;
	finalFilePath: string;
	exportLabel?: string;
	origin?: 'batch' | 'ranges';
	batch?: Exportation['batch'];
	sourceProjectId?: number;
	preferences?: Exportation['preferences'];
}

// La copie d’export reste locale et les contributions ne sont jamais sérialisées dans l’historique.
const contributions = new WeakMap<Exportation, ReturnType<typeof exportSplits>>();
let indexErrorVisible = false;

/**
 * Signale les erreurs même au démarrage, avant le montage de la page principale.
 * @param {unknown} error Diagnostic du stockage natif.
 * @param {boolean} recovered Indique que la copie valide a été récupérée.
 * @returns {void}
 */
function reportIndexError(error: unknown, recovered = false): void {
	AnalyticsService.diagnose('export_history', 'index', error, {
		outcome: recovered ? 'partial' : 'failed'
	});
	if (indexErrorVisible) {
		console.error(error);
		return;
	}
	const language = globalState.settings?.persistentUiState?.language;
	const L = i18nObject(language && isLocale(language) ? language : 'en');
	indexErrorVisible = true;
	void ModalManager.errorModal(
		L.exporterMonitor.exportsMonitor(),
		String(error).startsWith('BACKUP_WRITE_FAILED:')
			? L.exporterMonitor.backupWarning()
			: recovered
				? L.exporterMonitor.indexRecovered()
				: L.exporterMonitor.indexError(),
		String(error)
	)
		.catch(console.error)
		.finally(() => {
			indexErrorVisible = false;
		});
}

export default class ExportService {
	private static indexWrite: Promise<void> = Promise.resolve();
	private static progressSaveTimer: ReturnType<typeof setTimeout> | null = null;
	static exportFolder: string = 'exports/';
	static readonly foreignJobs = new WeakSet<Exportation>();
	private static loadedExportIds = new Set<number>();
	private static ownedExportIds = new Set<number>();
	private static exportLogBuffers = new Map<number, string[]>();
	private static exportLogFlushTimer: ReturnType<typeof setTimeout> | undefined;
	private static exportLogWrite: Promise<void> = Promise.resolve();

	constructor() {}

	/**
	 * Charge la révision figée du projet à exporter.
	 * @param exportId L'ID d'exportation (qui est aussi l'ID du projet)
	 * @returns Le projet
	 */
	static async loadProject(exportId: number): Promise<Project> {
		return await ProjectService.load(exportId, false, this.exportFolder);
	}

	/**
	 * Enregistre un projet dans le dossier export. Le nom du fichier
	 * est l'id du projet (soit l'idée de l'export)
	 * @param project Le projet à exporter
	 */
	static async saveProject(project: Project) {
		const id = project.detail.id;
		// Figé hors de l'historique pour ne pas déplacer le point de sauvegarde de l'éditeur.
		const revision = JSON.stringify(encodeProject(project));
		await projectFiles(() => ProjectService.ensureFolder(this.exportFolder)).write(id, revision);
	}

	/**
	 * Retourne le chemin du dossier d'export.
	 * @returns Le chemin du dossier d'export
	 */
	static async getExportFolder(): Promise<string> {
		if (isIOS) return join(await documentDir(), 'exports');
		if (!isAndroid && globalState.settings?.persistentUiState.videoExportFolder) {
			const folder = globalState.settings.persistentUiState.videoExportFolder;
			const destination = (await isAbsolute(folder))
				? folder
				: await join(await v4Path(this.exportFolder), folder);
			if (!(await exists(destination))) await mkdir(destination, { recursive: true });
			return destination;
		}

		return v4Path(this.exportFolder);
	}

	/**
	 * Ajoute un projet à la liste des exports en cours.
	 * @param {Project} project Projet à ajouter.
	 * @param {AddExportOptions} options Destination validée, préférences et métadonnées.
	 * @returns {Promise<void>} Inscription dans le moniteur.
	 */
	static async addExport(project: Project, options: AddExportOptions): Promise<void> {
		const filePath = options.finalFilePath;
		const fileName = filePath.split(/[/\\]/).at(-1)!;
		if (!options.allowOverwrite && (await exists(filePath))) throw new Error('EXPORT_FILE_EXISTS');

		const subtitleClips =
			project.kind === 'speech'
				? []
				: project.content.timeline
						.getRecitationTrack()
						.clips.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip);
		const verseCounts = Object.fromEntries(
			Quran.surahs.map((surah) => [surah.id, surah.totalAyah])
		);
		const reflectionContext =
			options.origin || options.exportKind === ExportKind.Image
				? null
				: deriveQuranReflectionContext(
						subtitleClips,
						project.projectEditorState.export.videoStartTime,
						project.projectEditorState.export.videoEndTime,
						verseCounts,
						project.projectEditorState.export.skipRanges
					);
		const videoDimensions =
			options.exportKind === ExportKind.Image
				? (project.content.videoStyle.getStylesOfTarget('global').findStyle('video-dimension')!
						.value as { width: number; height: number })
				: outputDimensions(project);
		const video = (options.exportKind ?? ExportKind.Video) === ExportKind.Video;
		const exportation = new Exportation(
			project.detail.id,
			fileName,
			filePath,
			videoDimensions,
			project.projectEditorState.export.videoStartTime,
			project.projectEditorState.export.videoEndTime,
			(video
				? VerseRange.forVideo(subtitleClips, project.projectEditorState.export)
				: VerseRange.getVerseRangeFromClips(
						subtitleClips,
						project.projectEditorState.export.videoStartTime,
						project.projectEditorState.export.videoEndTime
					)
			).toString(),
			video || isAndroid ? ExportState.WaitingForRecord : ExportState.Initializing,
			project.projectEditorState.export.fps,
			0,
			0,
			'',
			options.exportKind ?? ExportKind.Video,
			options.exportLabel ?? '',
			options.sourceProjectId ?? null,
			reflectionContext
		);
		const intervals = video
			? retainedRanges(project, exportation.videoStartTime, exportation.videoEndTime)
			: [];
		if (video && intervals.length) {
			const duration = intervals.reduce((sum, r) => sum + r.end - r.start, 0);
			exportation.videoLength =
				duration +
				(options.preferences?.includeQuranCaptionPromotion &&
				!project.projectEditorState.export.exportWithoutBackground
					? promotionDuration(duration)
					: 0);
			exportation.intervals = intervals;
			if (project.kind === 'recitation')
				exportation.youtubePassages = youtubePassages(subtitleClips, intervals);
		}
		exportation.startAnalytics({
			preset: project.projectEditorState.stylesEditor?.activeLocalPresetId != null,
			project_type: project.kind,
			is_batch_project: project.detail.batchId !== null,
			resolution: videoDimensions.width + 'x' + videoDimensions.height,
			ratio:
				videoDimensions.width > videoDimensions.height
					? 'landscape'
					: videoDimensions.width === videoDimensions.height
						? 'square'
						: 'portrait',
			selection:
				options.origin === 'ranges'
					? 'custom'
					: exportation.videoStartTime > 0 ||
						  exportation.videoEndTime < project.content.timeline.getLongestTrackDuration().ms
						? 'range'
						: 'full',
			skipped_ranges:
				intervals.length > 1 ||
				(!!intervals.length &&
					(intervals[0].start > exportation.videoStartTime ||
						intervals.at(-1)!.end < exportation.videoEndTime)),
			video_duration_seconds: toSeconds(durationMs(exportation.videoLength)),
			video_width: videoDimensions.width,
			video_height: videoDimensions.height,
			fps: project.projectEditorState.export.fps,
			background_included: !project.projectEditorState.export.exportWithoutBackground,
			transparent_format: project.projectEditorState.export.exportWithoutBackground
				? project.projectEditorState.export.transparentExportFormat
				: undefined,
			export_only_recitation: project.projectEditorState.export.exportOnlyRecitation,
			skipped_range_count: project.projectEditorState.export.skipRanges.length,
			queued:
				video &&
				globalState.exportations.some(
					(exp) => exp.exportKind === ExportKind.Video && exp.isOnGoing()
				),
			is_batch_export: options.origin === 'batch'
		});

		exportation.androidFolder = isAndroid
			? (globalState.settings?.persistentUiState.androidExportFolder ?? '')
			: '';
		exportation.sourceName = project.detail.name;
		exportation.sourceSpeaker = project.detail.reciter;
		exportation.batch = options.batch;
		exportation.fromRanges = options.origin === 'ranges';
		exportation.sourceKind = project.kind;
		exportation.outputCodec = !video
			? 'PNG'
			: project.projectEditorState.export.exportWithoutBackground
				? project.projectEditorState.export.transparentExportFormat === 'mov_prores_4444'
					? 'ProRes 4444'
					: 'VP9'
				: options.preferences?.videoCodec === 'h265'
					? 'H.265'
					: 'H.264';
		exportation.audioKbps = video ? project.projectEditorState.export.audioKbps : 0;
		exportation.allowOverwrite = options.allowOverwrite ?? false;
		exportation.preferences = options.preferences;
		if (
			video &&
			project.kind === 'recitation' &&
			options.preferences?.shareTranslationSplits !== false &&
			globalState.settings?.exportSettings.shareTranslationSplits !== false
		) {
			try {
				const items = exportSplits(project, intervals);
				if (items.length) contributions.set(exportation, items);
			} catch {
				// Un ancien projet incomplet doit rester exportable.
			}
		}
		try {
			await this.saveExports(exportation);
		} catch (error) {
			exportation.trackAnalyticsTerminal(ExportState.Error, {
				failureStage: exportation.currentState
			});
			throw error;
		}
	}

	/**
	 * Réduit le nom de fichier pour conserver une marge compatible avec les chemins temporaires Windows.
	 * @param {string} filePath Chemin de fichier à contraindre.
	 * @returns {Promise<string>} Chemin original ou raccourci.
	 */
	static async constrainFilePathLength(filePath: string): Promise<string> {
		const maxPathLength = 220;
		const tempSuffixMargin = 48;
		const maxFileNameBytes = 255 - tempSuffixMargin;
		const textEncoder = new TextEncoder();
		const pathParts = filePath.split(/[/\\]/);
		const fileName = pathParts.pop()!;
		const dirPath = pathParts.join('/');
		const maxFileNameLength = Math.max(32, maxPathLength - dirPath.length - 1 - tempSuffixMargin);

		// Laisse une marge pour les fichiers temporaires Rust qui ajoutent un suffixe `-tmp-...`.
		if (
			filePath.length > maxPathLength ||
			fileName.length > maxFileNameLength ||
			textEncoder.encode(fileName).length > maxFileNameBytes
		) {
			let suffix = '';
			for (const character of Array.from(fileName).reverse()) {
				const candidate = character + suffix;
				if (
					candidate.length > maxFileNameLength - 3 ||
					textEncoder.encode(candidate).length > maxFileNameBytes - 3
				)
					break;
				suffix = candidate;
			}
			// Un point initial masquerait le fichier dans le Finder sur macOS.
			const newFileName = '…' + suffix;
			filePath = await join(dirPath, newFileName);
		}

		return filePath;
	}

	/**
	 * Sauvegarde uniquement les entrées modifiées par cette fenêtre sans écraser celles des autres.
	 * @param {Exportation} [candidate] Nouvelle demande encore invisible.
	 * @returns {Promise<void>} Promesse résolue après la fusion côté Rust.
	 */
	static saveExports(candidate?: Exportation): Promise<void> {
		const write = this.indexWrite.then(() => this.persistExports(candidate));
		this.indexWrite = write.catch((error) => reportIndexError(error));
		return write;
	}

	/**
	 * Fusionne la dernière version de la fenêtre après les écritures déjà demandées.
	 * @param {Exportation} [candidate] Nouvelle demande encore invisible.
	 * @returns {Promise<void>} Fin de la publication native.
	 */
	private static async persistExports(candidate?: Exportation): Promise<void> {
		if (this.progressSaveTimer !== null) {
			clearTimeout(this.progressSaveTimer);
			this.progressSaveTimer = null;
		}
		const entries = candidate ? [candidate, ...globalState.exportations] : globalState.exportations;
		const currentIds = new Set(entries.map((exp) => exp.exportId));
		const changedExportIds = new Set(this.ownedExportIds);

		for (const exportId of currentIds) {
			if (!this.loadedExportIds.has(exportId)) changedExportIds.add(exportId);
		}
		for (const exportId of this.loadedExportIds) {
			if (!currentIds.has(exportId)) changedExportIds.add(exportId);
		}

		if (changedExportIds.size === 0) return;

		const warning = await invoke<string | null>('merge_export_entries', {
			ownedExportIds: Array.from(changedExportIds),
			exports: entries
				.filter((exp) => changedExportIds.has(exp.exportId))
				.map((exp) => exp.toJSON())
		});
		// Seule une entrée publiée est visible pour le moniteur et le prochain tour de file.
		if (candidate) {
			this.ownedExportIds.add(candidate.exportId);
			beginQueue(globalState.exportations.some((job) => job.isOnGoing()));
			globalState.exportations.unshift(candidate);
		}
		this.loadedExportIds = currentIds;
		if (warning) reportIndexError(warning, true);
	}

	/**
	 * Charge le monitor d'exports sans annuler les exports appartenant à une autre fenêtre active.
	 * @returns {Promise<void>} Promesse résolue lorsque l'état local est hydraté.
	 */
	static async loadExports(): Promise<void> {
		try {
			const [entries, warning] =
				await invoke<[Record<string, unknown>[], string | null]>('load_export_entries');
			const exports = entries.map((entry) => Exportation.fromJSON(entry) as Exportation);
			globalState.exportations = exports;
			this.loadedExportIds = new Set(exports.map((exp) => exp.exportId));
			if (warning) reportIndexError(warning, true);
		} catch (error) {
			reportIndexError(error);
			throw error;
		}

		// Seule la fenêtre initiale correspond à un vrai redémarrage du processus.
		if (!isAndroid && getCurrentWindow().label !== 'main') {
			for (const job of globalState.exportations) if (job.isOnGoing()) this.foreignJobs.add(job);
			return;
		}

		const interruptedExportIds: number[] = [];
		globalState.exportations.forEach((exp) => {
			if (exp.isOnGoing()) {
				exp.currentState = ExportState.Canceled;
				if (exp.exportKind === ExportKind.Video)
					exp.trackAnalyticsTerminal(ExportState.Canceled, { cancelSource: 'interrupted' });
				interruptedExportIds.push(exp.exportId);
			}
		});

		if (interruptedExportIds.length > 0) {
			for (const id of interruptedExportIds) this.ownedExportIds.add(id);
			await this.saveExports();
			for (const id of interruptedExportIds) {
				this.ownedExportIds.delete(id);
				await this.deleteProjectFile(id).catch(console.error);
			}
		}
	}

	/** Supprime la révision privée après son dernier usage.
	 * @param {number} exportId Identifiant de la révision.
	 * @returns {Promise<void>} Fin du nettoyage.
	 */
	static async deleteProjectFile(exportId: number): Promise<void> {
		await projectFiles(() => ProjectService.ensureFolder(this.exportFolder)).remove(exportId);
	}

	/** Nettoie indépendamment la réservation native et le fichier de travail.
	 * @param {number} id Identifiant du rendu.
	 * @returns {Promise<void>} Fin des tentatives de nettoyage.
	 */
	static async cleanup(id: number): Promise<void> {
		await Promise.all([
			invoke('release_export_media', { exportId: String(id) }).catch(console.error),
			this.deleteProjectFile(id).catch(console.error)
		]);
	}

	static findExportById(id: number) {
		return globalState.exportations.find((exp) => exp.exportId === id);
	}

	/** Regroupe les écritures de progression intermédiaires sur le stockage Android.
	 * @returns {void}
	 */
	static scheduleProgressSave(): void {
		if (this.progressSaveTimer !== null) return;
		this.progressSaveTimer = setTimeout(() => {
			this.progressSaveTimer = null;
			void this.saveExports().catch(console.error);
		}, 750);
	}

	/** @returns {Promise<void>} Abonnement aux journaux du moteur natif. */
	static async setupListener(): Promise<void> {
		await listen('export-log-main', exportLog);
	}

	/**
	 * Regroupe les lignes de log sans modifier l'état réactif du moniteur.
	 * @param {ExportLogPayload} log Ligne reçue depuis un renderer d'export.
	 * @returns {void} Rien.
	 */
	static bufferExportLog(log: ExportLogPayload): void {
		const exportId = Number(log.exportId);
		if (!Number.isSafeInteger(exportId) || exportId <= 0) return;
		const lines = this.exportLogBuffers.get(exportId) ?? [];
		lines.push(`[${log.timestamp}] [${log.level}] [${log.source}] ${log.message}\n`);
		this.exportLogBuffers.set(exportId, lines);
		if (this.exportLogFlushTimer !== undefined) return;
		this.exportLogFlushTimer = setTimeout(() => {
			this.exportLogFlushTimer = undefined;
			void this.flushExportLogs().catch((error) =>
				console.error('Unable to write export logs:', error)
			);
		}, 500);
	}

	/**
	 * Ajoute les lots en attente aux fichiers, dans l'ordre de réception des lots.
	 * @returns {Promise<void>} Promesse résolue après les écritures déjà demandées.
	 */
	static flushExportLogs(): Promise<void> {
		if (this.exportLogFlushTimer !== undefined) clearTimeout(this.exportLogFlushTimer);
		this.exportLogFlushTimer = undefined;
		const buffers = this.exportLogBuffers;
		this.exportLogBuffers = new Map();
		// Sérialiser les écritures empêche deux lots de se dépasser ou de s'écraser.
		this.exportLogWrite = this.exportLogWrite
			.catch(() => undefined)
			.then(async () => {
				if (buffers.size === 0) return;
				const folder = await ProjectService.ensureFolder('logs');
				for (const [exportId, lines] of buffers) {
					await writeTextFile(await join(folder, `export_${exportId}.txt`), lines.join(''), {
						append: true
					});
				}
			});
		return this.exportLogWrite;
	}

	/**
	 * Vide le tampon puis ouvre le fichier de log dans l'application associée.
	 * @param {number} exportId Identifiant de l'export.
	 * @returns {Promise<void>} Promesse résolue après l'ouverture du fichier.
	 */
	static async openExportLogs(exportId: number): Promise<void> {
		await this.flushExportLogs();
		const uri = await v4Path('logs', `export_${exportId}.txt`);
		if (isAndroid) await invoke('share_android_export', { uri, mimeType: 'text/plain' });
		else await openPath(uri);
	}

	static currentlyExportingProjects() {
		return globalState.exportations.filter(
			(exp) => exp.isOnGoing() && this.ownedExportIds.has(exp.exportId)
		);
	}
}

/**
 * Sépare les incidents natifs des lignes destinées au fichier de log.
 * @param {TauriEvent<ExportLogPayload | ExportIncident>} event Journal reçu du moteur d'export.
 * @returns {void}
 */
function exportLog({ payload }: TauriEvent<ExportLogPayload | ExportIncident>): void {
	if (!('incident' in payload)) return ExportService.bufferExportLog(payload);
	const job = ExportService.findExportById(Number(payload.exportId));
	if (!job || job.exportKind !== ExportKind.Video) return;
	const { incident, reason, attempt, progressPermille, stallMs } = payload;
	const context = { workflowId: job.analyticsWorkflowId, attempt };
	const codec = job.outputCodec;
	if (incident === 'encoder_stall' && Number.isInteger(stallMs) && stallMs >= 5000) {
		AnalyticsService.diagnose('video_export', 'encode', null, {
			...context,
			code: incident,
			exportIncident: { codec, duration_ms: stallMs }
		});
	} else if (incident === 'export_retry' && reason) {
		const exportIncident = { codec, reason, progress_permille: progressPermille };
		// Un délai du canal Android relance le moteur sans prouver une panne de l'encodeur.
		const restart = payload.restart || reason === 'process_exit' || reason === 'encoder_reopen';
		if (!restart && reason !== 'gpu') {
			AnalyticsService.diagnose('video_export', 'encode', null, {
				...context,
				code: 'encoder_fallback',
				exportIncident: { ...exportIncident, encoder: 'software' }
			});
		}
		const step = restart ? 'restart' : reason === 'gpu' ? 'render' : 'encode';
		AnalyticsService.diagnose('video_export', step, null, {
			...context,
			code: incident,
			exportIncident
		});
	}
}

/**
 * Applique la progression du coordinateur au moniteur local.
 * @param {ExportProgress} data État du rendu natif.
 * @returns {void}
 */
export function applyExportProgress(data: ExportProgress): void {
	const exportation = globalState.exportations.find((exp) => exp.exportId === data.exportId);
	if (exportation) {
		const previousState = exportation.currentState;
		const wasExported = exportation.currentState === ExportState.Exported;
		const wasErrored = exportation.currentState === ExportState.Error;
		if (wasExported || wasErrored || previousState === ExportState.Canceled) {
			// Un événement retardé ne peut pas rouvrir un état terminal.
			return;
		}

		if (data.metrics)
			exportation.analyticsProperties = { ...exportation.analyticsProperties, ...data.metrics };
		if (data.finalFilePath) exportation.finalFilePath = data.finalFilePath;
		if (data.finalFileName) exportation.finalFileName = data.finalFileName;
		if (data.currentState === ExportState.CreatingVideo && previousState !== data.currentState) {
			exportation.videoPhaseStart = (exportation.pausedAt ?? Date.now()) - exportation.pausedMs;
		}
		exportation.percentageProgress = data.progress;
		if (data.currentState === ExportState.Error) exportation.failureStage = previousState;
		exportation.currentState = data.currentState;
		if (data.currentState === ExportState.Error || data.currentState === ExportState.Canceled)
			promptSession.failed = true;
		exportation.currentTreatedTime = data.currentTime;
		if (typeof data.videoLength === 'number') exportation.videoLength = data.videoLength;
		if (typeof data.capturedFrames === 'number') exportation.capturedFrames = data.capturedFrames;
		if (typeof data.totalCaptureFrames === 'number')
			exportation.totalCaptureFrames = data.totalCaptureFrames;
		exportation.hasSecondarySegmentProgress = data.hasSecondarySegmentProgress ?? false;
		exportation.processingBackgroundProgress = data.processingBackgroundProgress ?? 0;
		exportation.processingBackgroundCurrentSegment = data.processingBackgroundCurrentSegment ?? 0;
		exportation.processingBackgroundTotalSegments = data.processingBackgroundTotalSegments ?? 0;
		exportation.mergingFilesProgress = data.mergingFilesProgress ?? 0;
		exportation.mergingFilesCurrentSegment = data.mergingFilesCurrentSegment ?? 0;
		exportation.mergingFilesTotalSegments = data.mergingFilesTotalSegments ?? 0;
		if (typeof data.currentBatchSize === 'number') {
			exportation.currentBatchSize = data.currentBatchSize;
		} else if (
			data.currentState !== ExportState.AddingSubtitles &&
			data.currentState !== ExportState.CreatingVideo
		) {
			exportation.currentBatchSize = null;
		}
		if (data.currentState === ExportState.Error || data.currentState === ExportState.Canceled)
			contributions.delete(exportation);
		if (data.currentState === ExportState.Exported) {
			const startMs = parseIsoDateMs(exportation.renderStartedAt || exportation.date);
			if (startMs !== null) {
				exportation.totalExportTimeMs = Math.max(
					0,
					(exportation.pausedAt ?? Date.now()) - startMs - exportation.pausedMs
				);
			}

			if (exportation.exportKind === ExportKind.Video) {
				const items = contributions.get(exportation);
				contributions.delete(exportation);
				if (items && globalState.settings?.exportSettings.shareTranslationSplits !== false)
					void shareSplits(items).catch(() => {});
				promptSession.success = true;
				if (globalState.settings) {
					const ui = globalState.settings.persistentUiState;
					ui.successfulVideos = (ui.successfulVideos || 0) + 1;
					void Settings.save().catch(console.error);
				}
				if (!isAndroid)
					void notifyLongTaskCompletion({
						title: get(LL).settings.videoExportFinished(),
						body: exportation.finalFileName,
						level: 'success'
					});
			}
			exportation.trackAnalyticsTerminal(ExportState.Exported);
		}

		if (data.currentState === ExportState.Canceled)
			exportation.trackAnalyticsTerminal(ExportState.Canceled);
		if (data.errorLog) {
			if (data.currentState === ExportState.Error && exportation.exportKind === ExportKind.Video)
				exportation.setVideoFailure(data.errorLog);
			else exportation.errorLog = data.errorLog;
		}

		if (data.currentState === ExportState.Error && exportation.exportKind === ExportKind.Image)
			exportation.trackAnalyticsTerminal(ExportState.Error);
		if (data.currentState === ExportState.Error && exportation.exportKind === ExportKind.Video) {
			exportation.trackAnalyticsTerminal(ExportState.Error, {
				failureStage: previousState
			});
			if (!isAndroid)
				void notifyLongTaskCompletion({
					title: get(LL).settings.videoExportFailed(),
					body: exportation.finalFileName,
					level: 'error'
				});
		}
	}

	if (
		data.currentState === ExportState.Exported ||
		data.currentState === ExportState.Error ||
		data.currentState === ExportState.Canceled
	) {
		void ExportService.flushExportLogs().catch((error) =>
			console.error('Unable to write export logs:', error)
		);
	} else if (isAndroid) {
		ExportService.scheduleProgressSave();
		return;
	}
	void ExportService.saveExports().catch(console.error);
}

export interface ExportProgress {
	finalFileName?: string;
	finalFilePath?: string;
	videoLength?: number;
	metrics?: Record<string, unknown>;
	exportId: number;
	progress: number;
	currentState: ExportState;
	currentTime: number;
	capturedFrames?: number;
	totalCaptureFrames?: number;
	hasSecondarySegmentProgress?: boolean;
	processingBackgroundProgress?: number;
	processingBackgroundCurrentSegment?: number;
	processingBackgroundTotalSegments?: number;
	mergingFilesProgress?: number;
	mergingFilesCurrentSegment?: number;
	mergingFilesTotalSegments?: number;
	currentBatchSize?: number;
	errorLog?: string;
}

export interface ExportLogPayload extends ExportLogEntry {
	exportId: number | string;
}

type ExportIncident = {
	exportId: string;
	incident: 'encoder_stall' | 'export_retry';
	attempt: number;
	restart?: boolean;
	reason:
		| 'timeout'
		| 'broken_pipe'
		| 'codec'
		| 'gpu'
		| 'process_exit'
		| 'encoder_reopen'
		| 'resource_limit'
		| 'unknown'
		| null;
	progressPermille: number;
	stallMs: number;
};
