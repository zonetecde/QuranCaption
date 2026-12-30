import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { exists } from '@tauri-apps/plugin-fs';
import { videoEncoding } from './videoEncoding';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { invoke } from '@tauri-apps/api/core';
import { globalState } from '$lib/runes/globalState.svelte';
import { isAndroid, isIOS } from '$lib/platform/capabilities';
import {
	type default as Exportation,
	ExportKind,
	ExportState,
	type ExportCancelSource
} from '$lib/classes/export/Exportation.svelte';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
import type { StyleName } from '$lib/classes/styles/types';
import { normalizeTimedOverlayRanges } from '$lib/services/styles/TimedOverlayRanges';
import {
	getOverlayLayerOrder,
	getOverlayLayerZIndex
} from '$lib/services/styles/OverlayLayerService';
import ExportService, { type AddExportOptions } from './ExportService';

/** Sélectionne les pistes lues par le moteur, y compris avec un fond transparent.
 * @param {Project} project Révision à publier.
 * @returns {import('$lib/classes/timeline/tracks').Track[]} Pistes audio et vidéo incluses.
 */
export function exportMediaTracks(project: Project) {
	const { content, projectEditorState } = project;
	const order = projectEditorState.export.exportWithoutBackground
		? getOverlayLayerOrder(content)
		: null;
	return content.timeline.tracks.filter(
		(track) =>
			!track.hidden &&
			(track.type === TrackType.Audio ||
				(track.type === TrackType.Video &&
					(!order || getOverlayLayerZIndex('track:' + track.id, order) > 0)))
	);
}

/** Références de la composition figée, hors médias inutilisés de la bibliothèque.
 * @param {Project} project Révision à publier.
 * @returns {string[]} Sources lues par le moteur.
 */
export function mediaPaths(project: Project): string[] {
	const paths = new Set<string>();
	for (const track of exportMediaTracks(project)) {
		for (const clip of track.clips) {
			if (clip instanceof AssetClip) paths.add(project.content.getAssetById(clip.assetId).filePath);
		}
	}
	const global = project.content.videoStyle.getStylesOfTarget('global');
	/** @param {StyleName} id Style du bandeau. @returns {unknown[]} Valeurs possibles pendant le rendu. */
	const values = (id: StyleName) => {
		const style = global?.findStyle(id);
		return style ? [style.value, ...style.keyframes.map((frame) => frame.value)] : [];
	};
	if (
		!project.content.layerFlags['ayah-container']?.hidden &&
		values('show-ayah-container').some(Boolean) &&
		(values('always-show').some(Boolean) ||
			(!project.content.timeline.getCustomClipTrack()?.hidden &&
				values('ayah-container-time-ranges').some(
					(value) => normalizeTimedOverlayRanges(value).length
				)))
	) {
		for (const image of values('ayah-container-image')) {
			if (typeof image === 'string' && image) paths.add(image);
		}
	}
	return [...paths].filter(Boolean);
}

/** Coordonne les rendus de cette fenêtre, y compris les demandes par lot et par plage. */
export default class ExportQueue {
	private static subscriptions?: Promise<void>;
	private static isQueueTickRunning = false;
	private static queueIntervalId: number | null = null;
	private static readonly running = new Set<Exportation>();

	/** Réserve la composition, publie la copie puis l'index, avant tout démarrage.
	 * @param {Project} project Copie indépendante de la session.
	 * @param {AddExportOptions} options Destination et préférences figées.
	 * @returns {Promise<void>} Inscription de la demande.
	 */
	static async enqueue(project: Project, options: AddExportOptions): Promise<void> {
		if (options.exportKind !== ExportKind.Image) {
			const { invalid } = videoEncoding(
				project.projectEditorState.export,
				options.preferences?.videoCodec
			);
			if (invalid)
				throw new Error(
					(get(LL).export.desk as unknown as { invalidValue: () => string }).invalidValue() +
						' · ' +
						invalid
				);
		}
		if (project.kind === 'speech') project.projectEditorState.export.exportOnlyRecitation = false;
		const id = project.detail.id;
		const exportId = String(id);
		let destination = await ExportService.constrainFilePathLength(options.finalFilePath);
		const base = destination;
		const dot = options.exportKind === ExportKind.Image ? base.length : base.lastIndexOf('.');
		for (let n = 1; ; ) {
			try {
				await invoke('reserve_export_media', { exportId, paths: mediaPaths(project), destination });
				break;
			} catch (error) {
				if (error !== 'EXPORT_FILE_EXISTS')
					AnalyticsService.diagnose('export_queue', 'prepare', error);
				if (error === 'MEDIA_IN_USE') throw new Error(get(LL).exporterMonitor.mediaInUse());
				if (error !== 'EXPORT_FILE_EXISTS') throw error;
				options = { ...options, allowOverwrite: false };
				do {
					destination = await ExportService.constrainFilePathLength(
						base.slice(0, dot) + '-' + n++ + base.slice(dot)
					);
				} while (!isAndroid && (await exists(destination)));
			}
		}
		try {
			await this.ensureBackgroundWorkersStarted();
			await ExportService.saveProject(project);
			await ExportService.addExport(project, { ...options, finalFilePath: destination });
		} catch (error) {
			AnalyticsService.diagnose('export_queue', 'save', error);
			await ExportService.cleanup(id);
			throw error;
		}
		if (!options.batch) globalState.uiState.showExportMonitor = true;
		if (options.exportKind === ExportKind.Image && !isAndroid) {
			try {
				await this.startExport(exportId);
			} catch (error) {
				await this.fail(id, error);
				throw error;
			}
		} else await this.processExportQueue();
	}

	/** Partage la même initialisation entre demandes concurrentes et autorise une nouvelle tentative.
	 * @returns {Promise<void>} Abonnements actifs.
	 */
	private static async ensureBackgroundWorkersStarted(): Promise<void> {
		this.subscriptions ??= ExportService.setupListener().catch((error) => {
			this.subscriptions = undefined;
			throw error;
		});
		await this.subscriptions;
		if (this.queueIntervalId !== null) return;
		this.queueIntervalId = window.setInterval(() => {
			void ExportQueue.processExportQueue().catch(console.error);
		}, 750);
	}

	/** Une vidéo annulée en cours garde son créneau jusqu'à la fermeture du coordinateur.
	 * @returns {boolean} Créneau vidéo occupé.
	 */
	private static hasActiveVideoExport(): boolean {
		return Boolean(
			ExportQueue.running.size ||
				ExportService.currentlyExportingProjects().some(
					(exp) =>
						(isAndroid || exp.exportKind === ExportKind.Video) &&
						exp.currentState !== ExportState.WaitingForRecord
				)
		);
	}

	/** @returns {number} Nombre maximal de rendus vidéo simultanés pour cette fenêtre. */
	static videoConcurrency(): number {
		if (isIOS) return 1;
		return !isAndroid && globalState.settings?.exportSettings.parallelVideoExports !== false
			? 2
			: 1;
	}

	/** Sérialise le démarrage, y compris pendant l'écriture de l'index.
	 * @returns {Promise<void>} Fin de la tentative.
	 */
	static async processExportQueue() {
		if (ExportQueue.isQueueTickRunning) return;
		ExportQueue.isQueueTickRunning = true;
		let nextExport: Exportation | undefined;

		try {
			const limit = ExportQueue.videoConcurrency();
			// Le moniteur insère en tête. Conserver l'ordre de soumission dans chaque groupe.
			const jobs = ExportService.currentlyExportingProjects()
				.filter((job) => isAndroid || job.exportKind === ExportKind.Video)
				.reverse();
			const singles = jobs.filter(
				(job) => job.exportKind === ExportKind.Video && !job.batch && !job.fromRanges
			);
			const priority = singles.length > 0 && jobs.some((job) => job.batch);
			// Sur mobile, le coordinateur unique doit finir avant de changer de vidéo.
			const interrupt = priority && !isAndroid && !isIOS;
			// Un rendu annulé peut encore être en train de libérer son encodeur.
			const stopping = [...ExportQueue.running].filter(
				(job) => job.exportKind === ExportKind.Video && job.currentState === ExportState.Canceled
			).length;
			let occupied = 0;
			for (const item of jobs) {
				if (
					item.exportKind !== ExportKind.Video ||
					item.currentState === ExportState.WaitingForRecord
				)
					continue;
				const suspended = interrupt && !!item.batch;
				// Seule la suspension du lot libère un créneau, sans effacer les pauses manuelles.
				if (!suspended) occupied++;
				const paused = suspended || !!item.manualPause || occupied > limit;
				if (paused === (item.pausedAt != null)) continue;
				const applied = await invoke<boolean>('set_export_paused', {
					exportId: String(item.exportId),
					paused
				});
				if (!applied) {
					if (suspended) return;
					continue;
				}
				if (paused) item.pausedAt = Date.now();
				else {
					item.pausedMs += Math.max(0, Date.now() - item.pausedAt!);
					item.pausedAt = null;
				}
			}
			if (isAndroid || isIOS ? ExportQueue.hasActiveVideoExport() : occupied + stopping >= limit)
				return;

			nextExport = (priority ? singles : jobs).find(
				(job) => job.currentState === ExportState.WaitingForRecord
			);
			if (!nextExport) return;

			nextExport.renderStartedAt = new Date().toISOString();
			nextExport.currentState = ExportState.Initializing;
			nextExport.percentageProgress = 0;
			nextExport.currentTreatedTime = 0;
			nextExport.capturedFrames = 0;
			nextExport.totalCaptureFrames = null;
			await ExportService.saveExports();

			if (nextExport.currentState === ExportState.Initializing)
				await ExportQueue.startExport(nextExport.exportId.toString());
		} catch (error) {
			if (nextExport) await ExportQueue.fail(nextExport.exportId, error);
			else throw error;
		} finally {
			ExportQueue.isQueueTickRunning = false;
		}
	}

	/** Termine une demande dont le coordinateur n'a pas démarré.
	 * @param {number} id Identifiant du rendu.
	 * @param {unknown} error Diagnostic du lancement.
	 * @returns {Promise<void>} Fin du nettoyage et de la publication.
	 */
	private static async fail(id: number, error: unknown): Promise<void> {
		const item = ExportService.findExportById(id);
		if (!item?.isOnGoing()) return;
		const failureStage = item.currentState;
		item.failureStage = failureStage;
		item.currentState = ExportState.Error;
		item.errorLog = String(error);
		item.percentageProgress = 100;
		item.trackAnalyticsTerminal(ExportState.Error, { failureStage });
		await ExportService.cleanup(id);
		await ExportService.saveExports();
	}

	/** Démarre le coordinateur adapté à la plateforme.
	 * @param {string} exportId Identifiant du rendu.
	 * @returns {Promise<void>} Création du coordinateur.
	 */
	private static async startExport(exportId: string) {
		const id = Number(exportId);
		if (isIOS) {
			const { exportVideo } = await import('$lib/platform/ios/record');
			const job = ExportService.findExportById(id);
			if (!job?.isOnGoing()) return;
			// L'enregistreur iOS libère lui-même les médias après la dernière lecture.
			this.running.add(job);
			await exportVideo(id).finally(() => this.running.delete(job));
			return;
		}
		const { runExport } = await import('./runExport');
		const job = ExportService.findExportById(id);
		if (!job?.isOnGoing()) return;
		this.running.add(job);
		// Le prochain passage de la file peut lancer une seconde vidéo sur ordinateur.
		void runExport(job)
			.catch((error) => this.fail(id, error))
			.finally(() => this.running.delete(job))
			.catch(console.error);
	}

	/** Laisse le rendu actif terminer son nettoyage. Un démarrage tardif est refusé côté natif.
	 * @param {Exportation} item Demande du moniteur.
	 * @param {ExportCancelSource} source Origine de la demande.
	 * @returns {Promise<void>} Annulation demandée.
	 */
	static async cancel(
		item: Exportation,
		source: ExportCancelSource = 'export_monitor'
	): Promise<void> {
		if (!item.isOnGoing() || item.publishing) return;
		const exportId = String(item.exportId);
		const active = !isIOS && (await invoke<boolean | null>('cancel_export', { exportId }));
		// Sur Android, la notification peut avoir retiré la réservation avant le début du rendu.
		const preparing = isAndroid && item.currentState === ExportState.Initializing;
		if ((active === null && !preparing) || !item.isOnGoing()) return;
		item.currentState = ExportState.Canceled;
		item.trackAnalyticsTerminal(ExportState.Canceled, { cancelSource: source });
		if (!active && !this.running.has(item)) await ExportService.cleanup(item.exportId);
	}
}
