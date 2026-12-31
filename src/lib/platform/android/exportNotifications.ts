import { getExportStateLabels } from '$lib/services/export/ExportService';
import { invoke } from '@tauri-apps/api/core';
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { ExportState } from '$lib/classes/export/Exportation.svelte';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
export let cancellationRequested = false;
let exportForegroundServiceStarted = false;
let exportBackgroundReady = false;
let notificationUpdateRunning: Promise<void> | undefined;
let notificationCancellationCheckRunning: Promise<void> | undefined;
let pendingNotificationUpdate: { progress: number; state: ExportState } | null = null;
let cancellationPoll: number | undefined;
let exportId: string;

/**
 * Traite le clic sur la notification de fin, au démarrage comme à la reprise.
 * @param {() => void} openMonitor Affiche le moniteur d'export.
 * @returns {() => void} Désinscription à la fermeture de la page.
 */
export function onExportNotificationClick(openMonitor: () => void): () => void {
	let active = true;
	/** @param {string[] | null} urls Liens reçus par Android. @returns {void} */
	function handle(urls: string[] | null): void {
		if (active && urls?.includes('qurancaption://export-monitor')) openMonitor();
	}
	const listener = onOpenUrl(handle);
	// Écouter avant de lire le lien initial pour couvrir un clic pendant le démarrage.
	void listener
		.then(() => getCurrent())
		.then(handle)
		.catch(console.error);
	return () => {
		active = false;
		void listener.then((unlisten) => unlisten()).catch(console.error);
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
	cancellationRequested = false;
	exportBackgroundReady = false;
	const monitor = get(LL).exporterMonitor as unknown as Record<string, () => string>;
	try {
		await invoke('start_android_export_foreground_service', {
			exportId,
			fileName,
			state: ExportState.Initializing,
			stateLabels: JSON.stringify(getExportStateLabels()),
			capturingHint: monitor.exportKeepOpenCapturing(),
			backgroundHint: monitor.exportCanRunInBackground(),
			completionHint: monitor.exportCompletedTapToView(),
			cancelLabel: monitor.cancelExport(),
			cancellingLabel: monitor.exportCancelling(),
			channelName: monitor.exportNotificationChannel()
		});
		exportForegroundServiceStarted = true;
		cancellationPoll = window.setInterval(() => {
			if (!notificationCancellationCheckRunning && !cancellationRequested)
				notificationCancellationCheckRunning = syncAndroidExportNotificationCancellation();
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
	try {
		const cancelled = await invoke<boolean>('is_android_export_notification_cancelled', {
			exportId
		});
		if (cancelled) await cancelFromNotification();
	} catch (error) {
		console.warn('Unable to read Android export cancellation:', error);
	} finally {
		notificationCancellationCheckRunning = undefined;
	}
}

/** @returns {Promise<void>} Seul un arrêt accepté doit remplacer une erreur de publication. */
async function cancelFromNotification(): Promise<void> {
	if (!cancellationRequested && (await invoke('cancel_export', { exportId })) !== null)
		cancellationRequested = true;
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
	if (!notificationUpdateRunning)
		notificationUpdateRunning = flushAndroidExportNotificationUpdates();
}

/**
 * Envoie la dernière progression disponible et relaie une annulation système au moteur Rust.
 * @returns {Promise<void>}
 */
async function flushAndroidExportNotificationUpdates(): Promise<void> {
	while (pendingNotificationUpdate) {
		const update = pendingNotificationUpdate;
		pendingNotificationUpdate = null;
		try {
			const cancelled = await invoke<boolean>('update_android_export_foreground_service', {
				exportId,
				progress: update.progress,
				state: update.state
			});
			if (cancelled) await cancelFromNotification();
		} catch (error) {
			console.warn('Unable to update Android export notification:', error);
		}
	}
	notificationUpdateRunning = undefined;
}

/**
 * Autorise l'arrière-plan après le démarrage du premier traitement FFmpeg natif.
 * @returns {Promise<void>}
 */
export async function backgroundReady(): Promise<void> {
	if (!exportForegroundServiceStarted || exportBackgroundReady) return;
	try {
		await invoke('mark_android_export_background_ready', { exportId });
		// MainActivity garde l’écran allumé tant que l’application est visible.
		exportBackgroundReady = true;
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
	window.clearInterval(cancellationPoll);
	// Finir les appels de cette notification avant de réutiliser le service pour le fichier suivant.
	await Promise.all([notificationCancellationCheckRunning, notificationUpdateRunning]);
	exportForegroundServiceStarted = false;
	// Le projet suivant peut échouer au chargement avant son propre start().
	cancellationRequested = false;
	try {
		await invoke('stop_android_export_foreground_service', { exportId });
	} catch (error) {
		console.warn('Unable to stop Android export foreground service:', error);
	}
}
