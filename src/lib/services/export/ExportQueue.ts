import { exists } from '@tauri-apps/plugin-fs';
import { videoEncoding } from './videoEncoding';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import {
	getCurrentWindow,
	getAllWindows,
	type BackgroundThrottlingPolicy
} from '@tauri-apps/api/window';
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
import type { Project } from '$lib/classes/project/Project';
import ExportService, { type AddExportOptions } from './ExportService';

/** Références de la composition figée, hors médias inutilisés de la bibliothèque.
 * @param {Project} project Révision à publier.
 * @returns {string[]} Sources lues par le moteur.
 */
export function mediaPaths(project: Project): string[] {
	const paths = new Set<string>();
	for (const track of project.content.timeline.tracks) {
		if (track.hidden) continue;
		for (const clip of track.clips) {
			if (clip instanceof AssetClip) paths.add(project.content.getAssetById(clip.assetId).filePath);
		}
	}
	const banner = project.content.videoStyle
		.getStylesOfTarget('global')
		?.findStyle('ayah-container-image');
	for (const image of [banner?.value, ...(banner?.keyframes ?? []).map((frame) => frame.value)]) {
		if (typeof image === 'string' && image) paths.add(image);
	}
	return [...paths].filter(Boolean);
}

/** Coordonne les rendus de cette fenêtre, y compris les demandes par lot et par plage. */
export default class ExportQueue {
	private static subscriptions?: Promise<void>;
	private static isQueueTickRunning = false;
	private static queueIntervalId: number | null = null;
	private static readonly draining = new Set<string>();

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
			await ExportService.cleanup(id);
			throw error;
		}
		if (!options.batch) globalState.uiState.showExportMonitor = true;
		if (options.exportKind === ExportKind.Image && !isAndroid) {
			try {
				await this.openExportWindow(exportId);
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
			(isAndroid && globalState.uiState.activeExportId) ||
				ExportQueue.draining.size ||
				ExportService.currentlyExportingProjects().some(
					(exp) =>
						(isAndroid || exp.exportKind === ExportKind.Video) &&
						exp.currentState !== ExportState.WaitingForRecord
				)
		);
	}

	/** Les insertions du moniteur sont les plus récentes en premier, même à date égale.
	 * @returns {Exportation | undefined} Plus ancienne demande locale.
	 */
	private static getNextPendingExport(): Exportation | undefined {
		return ExportService.currentlyExportingProjects().findLast(
			(exp) =>
				(isAndroid || exp.exportKind === ExportKind.Video) &&
				exp.currentState === ExportState.WaitingForRecord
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
			const parallel = limit > 1;
			const active = ExportService.currentlyExportingProjects()
				.filter(
					(item) =>
						item.exportKind === ExportKind.Video &&
						item.currentState !== ExportState.WaitingForRecord
				)
				.reverse();
			// Les pauses manuelles survivent aux changements de priorité de la file.
			for (const [index, item] of active.entries()) {
				const paused = !!item.manualPause || (!parallel && index > 0);
				if (paused === (item.pausedAt != null)) continue;
				const applied = await invoke<boolean>('set_export_paused', {
					exportId: String(item.exportId),
					paused
				});
				if (!applied) continue;
				if (paused) item.pausedAt = Date.now();
				else {
					item.pausedMs += Math.max(0, Date.now() - item.pausedAt!);
					item.pausedAt = null;
				}
			}
			if (
				parallel
					? active.length + ExportQueue.draining.size >= limit
					: ExportQueue.hasActiveVideoExport()
			)
				return;

			nextExport = ExportQueue.getNextPendingExport();
			if (!nextExport) return;

			nextExport.renderStartedAt = new Date().toISOString();
			nextExport.currentState = ExportState.Initializing;
			nextExport.percentageProgress = 0;
			nextExport.currentTreatedTime = 0;
			nextExport.capturedFrames = 0;
			nextExport.totalCaptureFrames = null;
			await ExportService.saveExports();

			if (nextExport.currentState === ExportState.Initializing)
				await ExportQueue.openExportWindow(nextExport.exportId.toString());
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

	/** Démarre le coordinateur Android ou la fenêtre de rendu desktop.
	 * @param {string} exportId Identifiant du rendu.
	 * @returns {Promise<void>} Création du coordinateur.
	 */
	private static async openExportWindow(exportId: string) {
		if (isIOS) {
			const { exportVideo } = await import('$lib/platform/ios/record');
			await exportVideo(Number(exportId));
			return;
		}
		if (isAndroid) {
			if (globalState.uiState.activeExportId) throw new Error('EXPORT_BUSY');
			globalState.uiState.activeExportId = exportId;
			return;
		}
		const w = new WebviewWindow(exportId, {
			visible: false,
			focus: false,
			skipTaskbar: true,
			backgroundThrottling: 'disabled' as BackgroundThrottlingPolicy,
			alwaysOnTop: false,
			alwaysOnBottom: true,
			title: 'QC - ' + exportId,
			url:
				'/exporter?' +
				new URLSearchParams({
					owner: getCurrentWindow().label,
					id: exportId
				}) // Met en paramètre l'ID de l'export pour que l'exportateur puisse le récupérer
		});

		await w.once('tauri://error', (event) => {
			void ExportQueue.fail(Number(exportId), event.payload).catch(console.error);
		});
		await w.once('tauri://destroyed', () => {
			ExportQueue.draining.delete(exportId);
			void ExportQueue.fail(Number(exportId), 'EXPORT_WINDOW_CLOSED').catch(console.error);
		});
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
		if (!item.isOnGoing()) return;
		const exportId = String(item.exportId);
		const active = !isIOS && (await invoke<boolean>('cancel_export', { exportId }));
		if (!item.isOnGoing()) return;
		item.currentState = ExportState.Canceled;
		item.trackAnalyticsTerminal(ExportState.Canceled, { cancelSource: source });
		if (active) {
			if (!isAndroid && item.exportKind === ExportKind.Video) this.draining.add(exportId);
			return;
		}
		try {
			if (isAndroid && globalState.uiState.activeExportId === exportId) {
				globalState.uiState.activeExportId = null;
				await invoke('stop_android_export_foreground_service', { exportId });
			} else if (!isAndroid && !isIOS) {
				const worker = (await getAllWindows()).find((win) => win.label === exportId);
				await worker?.close();
			}
		} catch (error) {
			console.error(error);
		} finally {
			await ExportService.cleanup(item.exportId);
		}
	}
}
