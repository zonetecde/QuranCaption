// Le coordinateur Android possède une instance isolée de ce module par export.
import { invoke } from '@tauri-apps/api/core';
import { ExportState } from '$lib/classes/Exportation.svelte';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
export let cancellationRequested = false;
let exportForegroundServiceStarted = false;
let exportBackgroundReady = false;
let notificationUpdateRunning = false;
let notificationCancellationCheckRunning = false;
let pendingNotificationUpdate: { progress: number; state: ExportState } | null = null;
let cancellationPoll: number | undefined;
let exportId: string;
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
 * Démarre le service au premier plan avant la préparation de la composition.
 * @param {string} id Identifiant du rendu.
 * @param {string} fileName Nom du fichier à publier.
 * @returns {Promise<void>}
 */
export async function start(id: string, fileName: string): Promise<void> {
	if (exportForegroundServiceStarted) return;
	exportId = id;
	const copy = getAndroidExportNotificationCopy();
	const stateLabels = Object.fromEntries(
		Object.values(ExportState).map((state) => [state, copy[state]])
	);
	try {
		await invoke('start_android_export_foreground_service', {
			exportId,
			fileName,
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
		cancellationPoll = window.setInterval(() => {
			void syncAndroidExportNotificationCancellation();
		}, 750);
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
export function update(progress: number, state: ExportState): void {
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
export async function backgroundReady(): Promise<void> {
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
export async function stop(): Promise<void> {
	if (!exportForegroundServiceStarted) return;
	exportForegroundServiceStarted = false;
	window.clearInterval(cancellationPoll);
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
