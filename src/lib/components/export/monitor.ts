import { derived, get, readable } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import type messages from '$lib/i18n/en/exporterMonitor';
import { ExportKind, type default as Exportation } from '$lib/classes/export/Exportation.svelte';
import { Duration } from '$lib/classes/timeline/Duration';
import { isAndroid, isWindows } from '$lib/platform/capabilities';
import { exists, readDir, stat } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { join } from '@tauri-apps/api/path';
import { openPath } from '@tauri-apps/plugin-opener';
import ModalManager from '../modals/ModalManager';
import toast from 'svelte-5-french-toast';
import { getExportStateLabels } from '$lib/services/export/ExportService';
// Un seul intervalle, arrêté dès que la dernière carte active se désabonne.
export const renderClock = readable(Date.now(), (set) => {
	set(Date.now());
	const timer = setInterval(() => set(Date.now()), 1000);
	return () => clearInterval(timer);
});
export const labels = derived(
	LL,
	({ exporterMonitor }) => exporterMonitor as unknown as Record<keyof typeof messages, () => string>
);
export const states = derived(LL, () => getExportStateLabels());
export type Publication = {
	status: 'uploading' | 'published' | 'failed';
	progress: number;
	url?: string;
	error?: string;
};

/** @param {number} ms Durée mesurée. @returns {string} Horloge sans millisecondes. */
export function time(ms: number) {
	return Number.isFinite(ms) && ms >= 0 ? new Duration(ms).getFormattedTime(false) : '—';
}
/** @param {number} value Progression native. @returns {number} Valeur dans les bornes du moniteur. */
export function percent(value: number) {
	return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
}

/** @param {Exportation} job Sortie. @returns {string} Format du fichier ou du dossier d'images. */
export function format(job: Exportation) {
	return job.exportKind === ExportKind.Image
		? 'PNG'
		: (job.finalFileName.match(/\.([a-z0-9]+)$/i)?.[1].toUpperCase() ?? '—');
}

/** @param {Exportation} job Rendu. @param {number} now Horloge courante. @returns {number|null} Temps hors pause et attente. */
export function elapsed(job: Exportation, now: number) {
	if (!job.isOnGoing())
		return job.totalExportTimeMs != null &&
			Number.isFinite(job.totalExportTimeMs) &&
			job.totalExportTimeMs >= 0
			? job.totalExportTimeMs
			: null;
	const start = Date.parse(job.renderStartedAt);
	return Number.isFinite(start) ? Math.max(0, (job.pausedAt ?? now) - start - job.pausedMs) : null;
}

/** @param {Exportation} job Export en cours ou terminé. @returns {string} Étape ou motif de pause. */
export function status(job: Exportation) {
	return job.isOnGoing() && job.pausedAt != null
		? job.manualPause || job.batch
			? get(labels).paused()
			: get(labels).waitingForPrevious()
		: get(states)[job.currentState];
}

/** @param {string} error Diagnostic natif. @returns {keyof typeof messages} Aide associée à un signal explicite. */
export function reason(error: string): keyof typeof messages {
	if (error.includes('EXPORT_PROCESS_EXIT')) return 'processStopped';
	if (error.includes('GPU_EFFECTS_UNSUPPORTED')) return 'unsupportedEffects';
	if (/MEDIA_NOT_FOUND|ASSET_MISSING|source (?:file )?not found/i.test(error)) return 'missing';
	if (
		/EXPORT_FILE_EXISTS|sharing violation|EBUSY/i.test(error) ||
		(isWindows && /os error (32|33)\b/i.test(error))
	)
		return 'busy';
	if (/ENOSPC|no space left|disk full|os error 112\b/i.test(error)) return 'disk';
	if (
		/permission denied|access (?:is )?denied|EACCES|EPERM/i.test(error) ||
		(isWindows && /os error 5\b/i.test(error))
	)
		return 'denied';
	if (/out of memory|allocation failed|cannot allocate memory/i.test(error)) return 'memoryHelp';
	if (/device lost|GPU_DEVICE_LOST|GPU_SUBMISSION_TIMEOUT/i.test(error)) return 'gpu';
	if (/encoder (?:failed|error|not found)|encoding failed/i.test(error)) return 'encoding';
	return 'unknown';
}

/** Détermine le type transmis au sélecteur d'application Android.
 * @param {string} fileName Nom du document.
 * @returns {string} Type MIME.
 */
function getMimeType(fileName: string): string {
	const extension = fileName.split('.').pop()?.toLowerCase();
	if (extension === 'png') return 'image/png';
	if (extension === 'webm') return 'video/webm';
	if (extension === 'mov') return 'video/quicktime';
	if (extension === 'mp4') return 'video/mp4';
	if (extension === 'json') return 'application/json';
	if (extension === 'qc') return 'application/zip';
	if (extension === 'srt') return 'application/x-subrip';
	if (extension === 'vtt') return 'text/vtt';
	return 'text/plain';
}

/** Copie la destination ou le diagnostic complet.
 * @param {string} text Texte à copier.
 * @param {boolean} [error] Copie du journal.
 * @returns {Promise<void>} Fin de la copie.
 */
export async function copyExportText(text: string, error = false) {
	const t = get(labels);
	try {
		await navigator.clipboard.writeText(text);
		toast.success(error ? t.errorCopiedToClipboard() : t.copied());
	} catch {
		toast.error(error ? t.failedToCopyError() : t.copyFailed());
	}
}

/** Ouvre le fichier avec le gestionnaire du système ou la feuille de partage Android.
 * @param {Exportation} item Entrée du moniteur.
 * @param {'open'|'share'|'reveal'} [action] Ouvre le résultat, le partage ou le montre dans son dossier.
 * @returns {Promise<void>} Fin de la demande.
 */
export async function openExportedFile(
	item: Exportation,
	action: 'open' | 'share' | 'reveal' = 'open'
): Promise<void> {
	const filePath = item.recoveryPath || item.finalFilePath;
	try {
		if (isAndroid) {
			if (
				await invoke<boolean>(action === 'share' ? 'share_android_export' : 'open_android_export', {
					uri: filePath,
					mimeType: getMimeType(item.finalFileName)
				})
			)
				return;
		} else if (await exists(filePath)) {
			if (action === 'reveal') {
				await invoke('open_explorer_with_file_selected', { filePath });
				return;
			}
			// Un export d'images contient un PNG numéroté par sous-titre.
			if (item.exportKind === ExportKind.Image && (await stat(filePath)).isDirectory) {
				const first = (await readDir(filePath))
					.filter((entry) => entry.isFile && /\.png$/i.test(entry.name))
					.map((entry) => entry.name)
					.sort()[0];
				if (first) return await openPath(await join(filePath, first));
			} else if (/\.(mp4|mov|webm|png|srt|vtt|txt|json)$/i.test(filePath)) {
				return await openPath(filePath);
			}
		}
	} catch (error) {
		console.error('Unable to open exported file:', error);
	}
	ModalManager.errorModal(
		get(LL).exporterMonitor.fileNotFound(),
		get(LL).exporterMonitor.exportedFileNotFound()
	);
}
