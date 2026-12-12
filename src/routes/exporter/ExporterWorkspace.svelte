<script lang="ts">
	import { onMount } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { globalState } from '$lib/runes/main.svelte';
	import ExportService, { type ExportProgress } from '$lib/services/ExportService';
	import type Exportation from '$lib/classes/Exportation.svelte';
	import { ExportState } from '$lib/classes/Exportation.svelte';
	import {
		excludeTimeRanges,
		getRecitationRangesForExport
	} from '$lib/services/OverlayBlurSegmentation';
	import { nativeCaptions } from '$lib/components/projectEditor/videoPreview/nativeCaptions';
	import {
		nativeMedia,
		nativeSettings
	} from '$lib/components/projectEditor/videoPreview/nativeProject';
	import QPCFontProvider from '$lib/services/FontProvider';
	import RiwayahProvider, { isNonHafsRiwayah } from '$lib/services/RiwayahProvider';
	import MinimalQuranProvider from '$lib/services/MinimalQuranProvider';
	import { Quran } from '$lib/classes/Quran';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	const params = new URLSearchParams(location.search);
	const exportId = params.get('id') ?? '';
	const id = Number(exportId);
	let exportData: Exportation | undefined;
	let cancellationRequested = false;
	let exportForegroundServiceStarted = false;
	let exportBackgroundReady = false;
	let notificationUpdateRunning = false;
	let notificationCancellationCheckRunning = false;
	let pendingNotificationUpdate: { progress: number; state: ExportState } | null = null;
	const exporterUnlisteners: Array<() => void> = [];
	/**
	 * Retourne les textes localisés transmis une seule fois au service Android.
	 * @returns {Record<string, string>} Libellés de notification et des états d'export.
	 */
	function getAndroidExportNotificationCopy(): Record<string, string> {
		const monitor = get(LL).exporterMonitor as unknown as Record<string, () => string>;
		return {
			channelName: monitor.exportNotificationChannel(),
			capturingHint: monitor.exportKeepOpenCapturing(),
			backgroundHint: monitor.exportCanRunInBackground(),
			completionHint: monitor.exportCompletedTapToView(),
			cancelLabel: monitor.cancelExport(),
			cancellingLabel: monitor.exportCancelling(),
			[ExportState.WaitingForRecord]: monitor.statePending(),
			[ExportState.Recording]: monitor.stateRecording(),
			[ExportState.AddingAudio]: monitor.stateAddingAudio(),
			[ExportState.ProcessingBackground]: monitor.stateProcessingBackground(),
			[ExportState.AddingSubtitles]: monitor.stateRendering(),
			[ExportState.CreatingVideo]: monitor.stateRendering(),
			[ExportState.MergingFiles]: monitor.stateMerging(),
			[ExportState.CapturingFrames]: monitor.stateCapturing(),
			[ExportState.Initializing]: monitor.stateInitializing(),
			[ExportState.Exported]: monitor.stateExported(),
			[ExportState.Error]: monitor.stateError(),
			[ExportState.Canceled]: monitor.stateCanceled()
		};
	}

	/**
	 * Démarre le service au premier plan avant toute capture dépendante de la WebView.
	 * @returns {Promise<void>}
	 */
	async function startAndroidExportForegroundService(): Promise<void> {
		if (!exportData || exportForegroundServiceStarted) return;
		const copy = getAndroidExportNotificationCopy();
		const stateLabels = Object.fromEntries(
			Object.values(ExportState).map((state) => [state, copy[state]])
		);
		try {
			await invoke('start_android_export_foreground_service', {
				exportId,
				fileName: exportData.finalFileName,
				state: ExportState.Initializing,
				stateLabels: JSON.stringify(stateLabels),
				capturingHint: copy.capturingHint,
				backgroundHint: copy.backgroundHint,
				completionHint: copy.completionHint,
				cancelLabel: copy.cancelLabel,
				cancellingLabel: copy.cancellingLabel,
				channelName: copy.channelName
			});
			exportForegroundServiceStarted = true;
			const cancellationPoll = window.setInterval(() => {
				void syncAndroidExportNotificationCancellation();
			}, 750);
			exporterUnlisteners.push(() => window.clearInterval(cancellationPoll));
		} catch (error) {
			console.warn('Unable to start Android export foreground service:', error);
		}
	}

	/**
	 * Relève l'action Annuler même lorsqu'aucune frame ne vient de publier de progression.
	 * @returns {Promise<void>}
	 */
	async function syncAndroidExportNotificationCancellation(): Promise<void> {
		if (
			!exportForegroundServiceStarted ||
			cancellationRequested ||
			notificationCancellationCheckRunning
		) {
			return;
		}
		notificationCancellationCheckRunning = true;
		try {
			const cancelled = await invoke<boolean>('is_android_export_notification_cancelled', {
				exportId
			});
			if (cancelled) {
				cancellationRequested = true;
				await invoke('cancel_export', { exportId });
			}
		} catch (error) {
			console.warn('Unable to read Android export cancellation:', error);
		} finally {
			notificationCancellationCheckRunning = false;
		}
	}

	/**
	 * Coalesce les mises à jour rapides de capture avant de les envoyer au service Android.
	 * @param {number} progress Pourcentage de la phase courante.
	 * @param {ExportState} state État brut de l'export.
	 * @returns {void}
	 */
	function queueAndroidExportNotificationUpdate(progress: number, state: ExportState): void {
		if (!exportForegroundServiceStarted) return;
		pendingNotificationUpdate = {
			progress: Math.round(Math.min(100, Math.max(0, progress))),
			state
		};
		if (!notificationUpdateRunning) void flushAndroidExportNotificationUpdates();
	}

	/**
	 * Envoie la dernière progression disponible et relaie une annulation système au moteur Rust.
	 * @returns {Promise<void>}
	 */
	async function flushAndroidExportNotificationUpdates(): Promise<void> {
		notificationUpdateRunning = true;
		try {
			while (pendingNotificationUpdate && exportForegroundServiceStarted) {
				const update = pendingNotificationUpdate;
				pendingNotificationUpdate = null;
				const cancelled = await invoke<boolean>('update_android_export_foreground_service', {
					exportId,
					progress: update.progress,
					state: update.state
				});
				if (cancelled && !cancellationRequested) {
					cancellationRequested = true;
					await invoke('cancel_export', { exportId });
				}
			}
		} catch (error) {
			console.warn('Unable to update Android export notification:', error);
		} finally {
			notificationUpdateRunning = false;
			if (pendingNotificationUpdate && exportForegroundServiceStarted) {
				void flushAndroidExportNotificationUpdates();
			}
		}
	}

	/**
	 * Autorise l'arrière-plan après le démarrage du premier traitement FFmpeg natif.
	 * @returns {Promise<void>}
	 */
	async function markAndroidExportBackgroundReady(): Promise<void> {
		if (!exportForegroundServiceStarted || exportBackgroundReady) return;
		try {
			await invoke('mark_android_export_background_ready', { exportId });
			exportBackgroundReady = true;
			await setExportScreenAwake(false);
		} catch (error) {
			console.warn('Unable to mark Android export as background-ready:', error);
		}
	}

	/**
	 * Arrête le service lorsque le workflow d'export est entièrement terminé.
	 * @returns {Promise<void>}
	 */
	async function stopAndroidExportForegroundService(): Promise<void> {
		if (!exportForegroundServiceStarted) return;
		exportForegroundServiceStarted = false;
		pendingNotificationUpdate = null;
		try {
			await invoke('stop_android_export_foreground_service', { exportId });
		} catch (error) {
			console.warn('Unable to stop Android export foreground service:', error);
		}
	}
	/**
	 * Demande à Android de garder l'écran actif pendant le rendu.
	 * @param {boolean} enabled État souhaité.
	 * @returns {Promise<void>}
	 */
	async function setExportScreenAwake(enabled: boolean): Promise<void> {
		try {
			await invoke('set_android_export_keep_screen_on', { enabled });
		} catch (error) {
			console.warn('Unable to update Android screen flag:', error);
		}
	}
	/** Informe le moniteur de la fenêtre propriétaire.
	 * @param {ExportProgress} payload Avancement et état de l'export.
	 * @returns {Promise<void>} Transmission au moniteur.
	 */
	async function report(payload: ExportProgress): Promise<void> {
		queueAndroidExportNotificationUpdate(payload.progress, payload.currentState);
		window.parent.postMessage({ type: 'export-renderer-progress-main', payload }, location.origin);
	}
	/** Charge une copie sérialisée avec ses polices et ses surcharges, sans monter l'éditeur.
	 * @returns {Promise<void>} Traitement de toute la composition.
	 */
	async function render(): Promise<void> {
		if (!id) return;
		let timer: number | undefined;
		let finished = false;
		try {
			await Promise.all([
				ExportService.loadExports(),
				Quran.load(),
				QPCFontProvider.loadQPC2Data()
			]);
			exportData = ExportService.findExportById(id);
			if (!exportData) throw new Error('EXPORT_MISSING');
			globalState.currentProject = await ExportService.loadProject(id);
			const riwayah = globalState.getStyle('arabic', 'riwayah')?.value;
			if (isNonHafsRiwayah(riwayah)) await RiwayahProvider.prefetch(riwayah);
			if (globalState.getStyle('arabic', 'mushaf-style')?.value === 'Minimal Quran') {
				await MinimalQuranProvider.prefetch();
			}
			await startAndroidExportForegroundService();

			const media = nativeMedia();
			const exportStart = Math.round(exportData.videoStartTime || 0);
			const exportEnd = Math.round(
				exportData.videoEndTime > exportStart ? exportData.videoEndTime : media.duration * 1000
			);
			const recitationRanges = globalState.getExportState.exportOnlyRecitation
				? getRecitationRangesForExport(
						globalState.getSubtitleTrack.clips,
						exportStart,
						exportEnd,
						globalState.getExportState.recitationMinimumSilenceMs ?? 3000,
						globalState.getExportState.recitationCutMarginMs ?? 350
					)
				: [{ start: exportStart, end: exportEnd }];
			if (recitationRanges.length === 0) {
				throw new Error(get(LL).export.noRecitationInExportRange());
			}
			const exportRanges = excludeTimeRanges(
				recitationRanges,
				(globalState.getExportState.skipRanges ?? []).map((range) => ({
					start: range.startTime,
					end: range.endTime
				}))
			);
			if (exportRanges.length === 0) {
				const exportCopy = get(LL).export as unknown as { noContentAfterSkips: () => string };
				throw new Error(exportCopy.noContentAfterSkips());
			}
			let totalDuration = exportRanges.reduce(
				(duration, range) => duration + range.end - range.start,
				0
			);

			const fps = Math.round(exportData.fps || 30);
			const preferences = globalState.settings?.exportSettings;
			const settings = nativeSettings();
			const captions = nativeCaptions(fps);
			const images = null;
			await markAndroidExportBackgroundReady();

			const output = {
				path: exportData.destinationUri ?? exportData.finalFileName,
				fps,
				ranges: exportRanges,
				images,
				alpha: !images && globalState.getExportState.exportWithoutBackground,
				overwrite: exportData.allowOverwrite ?? false,
				promotion:
					!images &&
					!globalState.getExportState.exportWithoutBackground &&
					preferences?.includeQuranCaptionPromotion
						? preferences.quranCaptionPromotionPosition
						: null,
				profile: preferences?.performanceProfile ?? 'balanced',
				codec: preferences?.videoCodec ?? 'h264'
			};
			if (output.promotion) totalDuration += 3500 - Math.min(400, totalDuration / 2);
			if (cancellationRequested) throw new Error('EXPORT_CANCELLED');
			const currentState = ExportState.CreatingVideo;
			await report({
				exportId: id,
				currentState,
				progress: 0,
				currentTime: 0,
				videoLength: totalDuration
			});
			let polling = false;
			timer = window.setInterval(async () => {
				if (polling || finished) return;
				polling = true;
				try {
					const progress = (await invoke<number>('render_progress', { exportId })) / 10;
					if (!finished && progress > 0)
						await report({
							exportId: id,
							currentState,
							progress,
							currentTime: (progress * totalDuration) / 100
						});
				} finally {
					polling = false;
				}
			}, 300);
			// postMessage ne peut pas cloner les proxies Svelte des styles et des fondus.
			const result = await invoke<string>(
				'render_project',
				$state.snapshot({ exportId, media, settings, captions, output })
			);
			finished = true;
			await report({
				exportId: id,
				currentState: ExportState.Exported,
				progress: 100,
				currentTime: totalDuration,
				finalFilePath: result
			});
		} catch (e) {
			finished = true;
			await report({
				exportId: id,
				currentState:
					cancellationRequested || String(e).includes('EXPORT_CANCELLED')
						? ExportState.Canceled
						: ExportState.Error,
				progress: 100,
				currentTime: 0,
				errorLog: String(e)
			});
		} finally {
			window.clearInterval(timer);
			await ExportService.deleteProjectFile(id).catch(console.error);
			for (const unlisten of exporterUnlisteners) unlisten();
			await stopAndroidExportForegroundService();
			window.parent.postMessage(
				{ type: 'export-renderer-finished-main', exportId },
				location.origin
			);
		}
	}
	onMount(() => {
		/** Relaye l’annulation du moniteur, y compris pendant le chargement du projet.
		 * @param {MessageEvent} event Message de la fenêtre propriétaire. @returns {void}
		 */
		function onCancel(event: MessageEvent): void {
			if (
				event.source !== window.parent ||
				event.data?.type !== 'export-renderer-native-event-main' ||
				event.data.eventName !== 'cancel-export-renderer' ||
				String(event.data.payload?.exportId) !== exportId
			)
				return;
			cancellationRequested = true;
			void invoke('cancel_export', { exportId });
		}
		window.addEventListener('message', onCancel);
		void render();
		return () => window.removeEventListener('message', onCancel);
	});
</script>
