<script lang="ts">
	import { androidBackButton } from '$lib/platform/android/back';
	import { isAndroid } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/main.svelte';
	import Exportation, { ExportKind, ExportState } from '$lib/classes/Exportation.svelte';
	import { exists, mkdir } from '@tauri-apps/plugin-fs';
	import { invoke } from '@tauri-apps/api/core';
	import { appDataDir, dirname, join } from '@tauri-apps/api/path';
	import ModalManager from './modals/ModalManager';
	import { slide } from 'svelte/transition';
	import { onMount, onDestroy } from 'svelte';
	import toast from 'svelte-5-french-toast';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { formatTimelineError, touchTimeline } from '$lib/i18n/touchTimeline';
	import { get } from 'svelte/store';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import { getFfmpegUpdateCommands } from '$lib/services/FfmpegUpdateHelp';
	import ExportService, { getExportStateLabels } from '$lib/services/ExportService';

	type ExportTimingSnapshot = {
		exportStartMs: number;
		stepStartMs: number;
		lastStep: number | null;
		completedAtMs: number | null;
	};

	type YouTubePublicationState = {
		status: 'uploading' | 'published' | 'failed';
		progress: number;
		url?: string;
		error?: string;
	};

	const exportTimingSnapshots = new Map<number, ExportTimingSnapshot>();

	// Variable réactive pour forcer les mises à jour
	let currentTime = $state(Date.now());
	let intervalId: ReturnType<typeof setInterval> | undefined;
	let youtubePublications = $state<Record<number, YouTubePublicationState>>({});
	const stateLabels = $derived.by(() => {
		$LL;
		return getExportStateLabels();
	});
	let exportFolderSize = $state<number | null>(null);
	let clearingExportCache = $state(false);
	let lastExportFolderSizeRefresh = 0;

	/**
	 * Résout un message localisé ajouté au moniteur d'exports.
	 * @param {string} key Clé du message.
	 * @returns {string} Texte localisé.
	 */
	function monitorMessage(key: string): string {
		const translator = Reflect.get(get(LL).exporterMonitor, key) as (() => string) | undefined;
		return translator?.() ?? key;
	}

	/**
	 * Formate une taille de stockage avec une unité lisible.
	 * @param {number} bytes Taille en octets.
	 * @returns {string} Taille formatée.
	 */
	function formatStorageSize(bytes: number): string {
		if (bytes === 0) return '0 B';
		const units = ['B', 'KB', 'MB', 'GB', 'TB'];
		const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
		return `${parseFloat((bytes / 1024 ** unitIndex).toFixed(1))} ${units[unitIndex]}`;
	}

	/**
	 * Mesure ou vide les caches connus du moniteur.
	 * @param {boolean} clear Supprime les caches inactifs si vrai.
	 * @returns {Promise<{ bytes: number; failed: boolean }>} Taille mesurée ou libérée et état de l'opération.
	 */
	async function manageExportCache(clear: boolean): Promise<{ bytes: number; failed: boolean }> {
		const destinations = await Promise.all([
			join(await appDataDir(), ExportService.exportFolder),
			ExportService.getExportFolder(),
			...globalState.exportations
				.filter((exp) => exp.exportKind === ExportKind.Video && exp.finalFilePath)
				.map((exp) => dirname(exp.finalFilePath))
		]);
		const cacheFolders = await Promise.all(
			[...new Set(destinations)].map((folder) => ExportService.getVideoCacheFolder(folder))
		);
		return invoke('manage_export_cache', {
			cacheFolders,
			activeExportIds: globalState.exportations
				.filter((exp) => exp.isOnGoing())
				.map((exp) => String(exp.exportId)),
			clear
		});
	}

	/**
	 * Actualise la taille du dossier de travail des exports.
	 * @returns {Promise<void>} Promesse résolue après le calcul.
	 */
	async function refreshExportFolderSize(): Promise<void> {
		lastExportFolderSizeRefresh = Date.now();
		try {
			exportFolderSize = (await manageExportCache(false)).bytes;
		} catch {
			exportFolderSize = null;
		}
	}

	/**
	 * Supprime les caches inactifs et affiche le nombre de mégaoctets libérés.
	 * @returns {Promise<void>} Promesse résolue après le nettoyage et son affichage.
	 */
	async function clearExportCache(): Promise<void> {
		if (clearingExportCache) return;
		clearingExportCache = true;
		try {
			const { bytes, failed } = await manageExportCache(true);
			const size = (bytes / 1_000_000).toLocaleString(get(locale), { maximumFractionDigits: 6 });
			const messages = get(LL).exporterMonitor;
			if (failed) toast.error(messages.exportCacheClearIncomplete({ size }));
			else toast.success(messages.exportCacheCleared({ size }));
		} catch {
			toast.error(get(LL).exporterMonitor.exportCacheClearIncomplete({ size: '0' }));
		} finally {
			await refreshExportFolderSize();
			clearingExportCache = false;
		}
	}

	/**
	 * Ouvre le dossier de travail des exports dans le gestionnaire de fichiers.
	 * @returns {Promise<void>} Promesse résolue après l'ouverture.
	 */
	async function openExportFolder(): Promise<void> {
		try {
			const destination = await ExportService.getExportFolder();
			const directoryPath = await ExportService.getVideoCacheFolder(destination);
			await mkdir(directoryPath, { recursive: true });
			await invoke('open_directory', { directoryPath });
		} catch {
			toast.error(get(LL).exporterMonitor.failedToOpenExportFolder());
		}
	}

	/**
	 * Conserve l'état de publication YouTube d'un export.
	 * @param {number} exportId Identifiant de l'export.
	 * @param {YouTubePublicationState} update Nouvel état de publication.
	 * @returns {void}
	 */
	function updateYouTubePublication(exportId: number, update: YouTubePublicationState): void {
		youtubePublications[exportId] = update;
	}

	/**
	 * Ouvre la modale YouTube via le gestionnaire global.
	 * @param {Exportation} exportation Export vidéo à publier.
	 * @returns {void}
	 */
	function openYouTubeUpload(exportation: Exportation): void {
		void ModalManager.youtubeUploadModal(exportation, (update) =>
			updateYouTubePublication(exportation.exportId, update)
		);
	}

	// Fonction pour formater la durée en format lisible
	function formatDuration(ms: number): string {
		const totalSeconds = Math.floor(ms / 1000);
		const hours = Math.floor(totalSeconds / 3600);
		const minutes = Math.floor((totalSeconds % 3600) / 60);
		const seconds = totalSeconds % 60;

		if (hours > 0) {
			return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
		} else {
			return `${minutes}:${seconds.toString().padStart(2, '0')}`;
		}
	}

	// Fonction pour formater le temps actuel traité
	function formatCurrentTime(ms: number): string {
		const totalSeconds = Math.floor(ms / 1000);
		const minutes = Math.floor(totalSeconds / 60);
		const seconds = totalSeconds % 60;
		return `${minutes}:${seconds.toString().padStart(2, '0')}`;
	}

	/**
	 * Retourne un timestamp valide en millisecondes depuis une date ISO.
	 * Si la date est invalide, utilise `fallbackMs`.
	 */
	function parseDateMs(value: string, fallbackMs: number): number {
		const parsed = new Date(value).getTime();
		return Number.isFinite(parsed) ? parsed : fallbackMs;
	}

	/**
	 * Retourne l'indice d'étape principal (1..3) selon l'état courant.
	 */
	function getStepIndex(state: ExportState): number | null {
		return getStepInfo(state)?.current ?? null;
	}

	/**
	 * Crée/actualise le snapshot temporel d'un export pour stabiliser
	 * le chrono global et les transitions entre étapes.
	 */
	function getTimingSnapshot(exportation: Exportation, now: number): ExportTimingSnapshot {
		let snapshot = exportTimingSnapshots.get(exportation.exportId);
		const stepIndex = getStepIndex(exportation.currentState);

		if (!snapshot) {
			const startMs = parseDateMs(exportation.date, now);
			snapshot = {
				exportStartMs: startMs,
				stepStartMs: now,
				lastStep: stepIndex,
				completedAtMs: null
			};
			exportTimingSnapshots.set(exportation.exportId, snapshot);
		}

		if (snapshot.lastStep !== stepIndex && stepIndex !== null) {
			snapshot.stepStartMs = now;
			snapshot.lastStep = stepIndex;
		}

		if (exportation.currentState === ExportState.Exported && snapshot.completedAtMs === null) {
			snapshot.completedAtMs = now;
		}

		return snapshot;
	}

	/**
	 * Calcule le temps écoulé global d'export depuis le début.
	 * Quand l'export est terminé, le temps est figé.
	 */
	function getExportElapsedMs(exportation: Exportation, now: number): number {
		if (exportation.currentState === ExportState.Exported) {
			const storedTotal = getStoredTotalExportMs(exportation);
			if (storedTotal !== null) {
				return storedTotal;
			}
		}

		const snapshot = getTimingSnapshot(exportation, now);
		const endMs = snapshot.completedAtMs ?? now;
		return Math.max(0, endMs - snapshot.exportStartMs);
	}

	/**
	 * Retourne le total sauvegardé d'un export terminé.
	 * Les anciens exports (avant ajout de ce champ) renvoient `null`.
	 */
	function getStoredTotalExportMs(exportation: Exportation): number | null {
		const value = exportation.totalExportTimeMs;
		return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
	}

	/**
	 * Estime le temps restant d'un export à partir du ratio temps écoulé / progression.
	 * Retourne `null` si l'estimation n'est pas encore fiable (démarrage, 0%, 100%).
	 */
	function getEstimatedRemainingMs(exportation: Exportation, now: number): number | null {
		if (!exportation.isOnGoing()) return null;

		const progress = clampProgress(exportation.percentageProgress);
		if (progress <= 0 || progress >= 100) return null;

		const snapshot = getTimingSnapshot(exportation, now);
		const elapsedMs = Math.max(0, now - snapshot.stepStartMs);
		// Évite une estimation instable pendant les toutes premières secondes.
		if (elapsedMs < 3000) return null;

		const estimatedTotalMs = (elapsedMs * 100) / progress;
		const remainingMs = Math.max(0, estimatedTotalMs - elapsedMs);
		return Number.isFinite(remainingMs) ? remainingMs : null;
	}

	function isTextExport(exportation: Exportation): boolean {
		return exportation.exportKind === ExportKind.Text;
	}

	function getStepInfo(state: ExportState): { current: number; total: number } | null {
		switch (state) {
			case ExportState.Initializing:
				return { current: 1, total: 2 };
			case ExportState.CreatingVideo:
				return { current: 2, total: 2 };
			default:
				return null;
		}
	}

	function getFileExtension(fileName: string): string {
		const trimmed = (fileName || '').trim();
		const dotIndex = trimmed.lastIndexOf('.');
		if (dotIndex === -1 || dotIndex === trimmed.length - 1) {
			return 'FILE';
		}
		return trimmed.slice(dotIndex + 1).toUpperCase();
	}

	/**
	 * Retourne le libelle de taille du batch courant pendant le rendu video.
	 */
	function getCurrentBatchSizeLabel(exportation: Exportation): string {
		if (
			exportation.currentState !== ExportState.AddingSubtitles &&
			exportation.currentState !== ExportState.CreatingVideo
		) {
			return '';
		}

		const batchSize = exportation.currentBatchSize;
		return typeof batchSize === 'number' && batchSize > 0 ? `${batchSize}` : '';
	}

	/**
	 * Contraint une progression dans l'intervalle [0, 100] pour protéger l'UI.
	 */
	function clampProgress(progress: number): number {
		return Math.max(0, Math.min(100, progress || 0));
	}

	/**
	 * Formate un suffixe de type "(x/N)" pour les étapes répétées par segment.
	 */
	function getSegmentLabel(current: number, total: number): string {
		if (total <= 1) return '';
		const safeCurrent = Math.max(1, Math.min(total, current || 1));
		return ` (${safeCurrent}/${total})`;
	}

	// Fonction pour obtenir la couleur selon l'état
	function getStateColor(state: ExportState): string {
		switch (state) {
			case ExportState.WaitingForRecord:
				return 'text-yellow-400';
			case ExportState.Recording:
				return 'text-blue-400';
			case ExportState.AddingAudio:
				return 'text-purple-400';
			case ExportState.Exported:
				return 'text-green-400';
			case ExportState.Error:
				return 'text-red-400';
			case ExportState.Canceled:
				return 'text-gray-400';
			case ExportState.ProcessingBackground:
				return 'text-orange-400';
			case ExportState.AddingSubtitles:
			case ExportState.CreatingVideo:
				return 'text-purple-400';
			case ExportState.MergingFiles:
				return 'text-cyan-400';
			case ExportState.CapturingFrames:
				return 'text-blue-400';
			case ExportState.Initializing:
				return 'text-yellow-400';
			default:
				return 'text-gray-400';
		}
	}

	// Fonction pour obtenir l'icône selon l'état
	function getStateIcon(state: ExportState): string {
		switch (state) {
			case ExportState.WaitingForRecord:
				return 'schedule';
			case ExportState.Recording:
				return 'videocam';
			case ExportState.AddingAudio:
				return 'audio_file';
			case ExportState.Exported:
				return 'check_circle';
			case ExportState.Error:
				return 'error';
			case ExportState.Canceled:
				return 'cancel';
			case ExportState.ProcessingBackground:
				return 'movie_filter';
			case ExportState.AddingSubtitles:
				return 'subtitles';
			case ExportState.CreatingVideo:
				return 'movie_creation';
			case ExportState.MergingFiles:
				return 'merge_type';
			case ExportState.CapturingFrames:
				return 'photo_camera';
			case ExportState.Initializing:
				return 'hourglass_top';
			default:
				return 'help';
		}
	}

	/** Détermine le type transmis au sélecteur d'application Android.
	 * @param {string} fileName Nom du document.
	 * @returns {string} Type MIME.
	 */
	function getMimeType(fileName: string): string {
		const extension = fileName.split('.').pop()?.toLowerCase();
		if (extension === 'webm') return 'video/webm';
		if (extension === 'mov') return 'video/quicktime';
		if (extension === 'mp4') return 'video/mp4';
		if (extension === 'json') return 'application/json';
		if (extension === 'qc') return 'application/zip';
		if (extension === 'srt') return 'application/x-subrip';
		if (extension === 'vtt') return 'text/vtt';
		return 'text/plain';
	}

	/** Ouvre le fichier avec le gestionnaire du système ou la feuille de partage Android.
	 * @param {Exportation} item Entrée du moniteur.
	 * @param {boolean} [share] Propose de partager le document.
	 * @returns {Promise<void>} Fin de la demande.
	 */
	async function openExportedFile(item: Exportation, share = false): Promise<void> {
		const filePath = item.finalFilePath;
		try {
			if (isAndroid) {
				if (
					await invoke<boolean>(share ? 'share_android_export' : 'open_android_export', {
						uri: filePath,
						mimeType: getMimeType(item.finalFileName)
					})
				)
					return;
			} else if (await exists(filePath)) {
				await invoke('open_explorer_with_file_selected', { filePath });
				return;
			}
		} catch (error) {
			console.error('Unable to open exported file:', error);
		}
		ModalManager.errorModal(
			get(LL).exporterMonitor.fileNotFound(),
			get(LL).exporterMonitor.exportedFileNotFound()
		);
	}

	async function copyErrorLog(errorLog: string) {
		try {
			let normalizedError = errorLog;

			// If error was JSON-stringified, decode escaped characters first.
			try {
				const parsed = JSON.parse(errorLog);
				if (typeof parsed === 'string') {
					normalizedError = parsed;
				}
			} catch {
				// Keep raw string fallback.
			}

			normalizedError = normalizedError
				.replaceAll('\\r\\n', '\n')
				.replaceAll('\\n', '\n')
				.replaceAll('\\t', '\t');
			const updateCommands = getFfmpegUpdateCommands(normalizedError, navigator.userAgent);
			if (updateCommands) {
				normalizedError += `\n\n${monitorMessage('ffmpegUpdateHelp')}\n${updateCommands}`;
			}

			await navigator.clipboard.writeText(normalizedError);
			toast.success(get(LL).exporterMonitor.errorCopiedToClipboard());
		} catch {
			toast.error(get(LL).exporterMonitor.failedToCopyError());
		}
	}

	// Lifecycle hooks pour gérer l'intervalle
	/**
	 * Ouvre le fichier de log d'un export dans l'application associée.
	 * @param {number} exportId Identifiant de l'export affiché.
	 * @returns {Promise<void>} Promesse résolue après l'ouverture ou l'affichage de l'erreur.
	 */
	async function openExportLogs(exportId: number): Promise<void> {
		try {
			await ExportService.openExportLogs(exportId);
		} catch {
			toast.error(monitorMessage('failedToOpenExportLogs'));
		}
	}

	onMount(() => {
		if (!isAndroid) void refreshExportFolderSize();
		// Mettre à jour le temps actuel toutes les secondes
		intervalId = setInterval(() => {
			currentTime = Date.now();
			if (
				globalState.uiState.showExportMonitor &&
				!clearingExportCache &&
				currentTime - lastExportFolderSizeRefresh >= 10_000
			) {
				if (!isAndroid) void refreshExportFolderSize();
			}
		}, 1000);
	});

	onDestroy(() => {
		// Nettoyer l'intervalle quand le composant est détruit
		if (intervalId) {
			clearInterval(intervalId);
		}
	});
</script>

{#if globalState.uiState.showExportMonitor}
	<div
		use:androidBackButton={() => (globalState.uiState.showExportMonitor = false)}
		class="compact-scale flex flex-col max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:max-h-[90dvh] max-lg:pb-[env(safe-area-inset-bottom)] lg:absolute lg:top-12 lg:right-4 lg:w-[650px] lg:max-h-[500px] bg-gray-900 border border-gray-700 rounded-lg shadow-2xl z-[999] overflow-hidden"
		role="dialog"
		aria-labelledby="export-monitor-title"
		transition:slide={{ duration: isAndroid ? 0 : 400 }}
	>
		<!-- Header -->
		<div class="flex items-center justify-between p-4 border-b border-gray-700">
			<div class="flex items-center gap-2">
				<span class="material-icons text-blue-400">download</span>
				<h3 id="export-monitor-title" class="text-lg font-semibold text-white">
					{$LL.exporterMonitor.exportsMonitor()}
				</h3>
				<div class="bg-blue-500 text-white text-xs px-2 py-1 rounded-full">
					{globalState.exportations.length}
				</div>
			</div>
			<div class="flex items-center gap-2">
				{#if !isAndroid}
					<div class="flex items-center gap-1 text-xs text-gray-300 whitespace-nowrap">
						<span class="material-icons text-sm text-blue-300">storage</span>
						<span>{$LL.exporterMonitor.exportFolderSizeLabel()}</span>
						<span class="font-medium text-white">
							{exportFolderSize === null ? '—' : formatStorageSize(exportFolderSize)}
						</span>
					</div>
					<button
						class="flex text-gray-400 hover:text-white transition-colors cursor-pointer"
						onclick={openExportFolder}
						title={$LL.exporterMonitor.openExportFolder()}
						aria-label={$LL.exporterMonitor.openExportFolder()}
					>
						<span class="material-icons text-xl">folder_open</span>
					</button>{/if}
				<button
					class="flex text-gray-400 hover:text-white transition-colors cursor-pointer"
					onclick={() => (globalState.uiState.showExportMonitor = false)}
					aria-label={$LL.exporterMonitor.closeExportMonitor()}
				>
					<span class="material-icons">close</span>
				</button>
			</div>
		</div>

		{#if globalState.exportations.length > 0}
			{#if isAndroid}<p class="px-4 pt-2 text-xs text-gray-300">
					{monitorMessage('downloadsHint')}
				</p>{/if}
			<!-- Exports List -->
			<div
				class="min-h-0 lg:max-h-[400px] overflow-y-auto scrollbar-thin scrollbar-track-gray-800 scrollbar-thumb-gray-600"
			>
				{#each globalState.exportations as exportation (exportation.exportId)}
					<div class="p-2 border-b border-gray-800 last:border-b-0 relative">
						<!-- delete cross -->
						<button
							class="absolute top-2 end-2 text-gray-400 hover:text-white transition-colors cursor-pointer"
							onclick={async (e) => {
								e.stopPropagation();

								if (exportation.isOnGoing()) {
									const resp = await ModalManager.confirmModal(
										get(LL).exporterMonitor.cancelExportConfirm()
									);

									if (resp && exportation.isOnGoing()) {
										await exportation.cancelExport();
										await ExportService.saveExports();
									}
								} else {
									// Remove from the list if not ongoing
									globalState.exportations = globalState.exportations.filter(
										(e) => e.exportId !== exportation.exportId
									);
									void ExportService.saveExports();
								}
							}}
							title={exportation.isOnGoing()
								? $LL.exporterMonitor.cancelExport()
								: $LL.common.remove()}
						>
							<span class="material-icons">
								{#if exportation.isOnGoing()}
									cancel
								{:else}
									delete
								{/if}
							</span>
						</button>

						<!-- Export Header -->
						<div class="flex items-start justify-between mb-2">
							<div class="flex-1 min-w-0">
								<h4 class="text-white font-medium truncate mb-1" title={exportation.finalFileName}>
									{exportation.finalFileName}
								</h4>
								{#if isTextExport(exportation) && exportation.exportLabel}
									<div class="text-xs text-gray-400 truncate">{exportation.exportLabel}</div>
								{/if}
								<div class="flex items-center justify-between gap-2 text-sm">
									<div class="flex items-center gap-2 min-w-0">
										<span class="material-icons text-xs {getStateColor(exportation.currentState)}">
											{getStateIcon(exportation.currentState)}
										</span>
										<span class={getStateColor(exportation.currentState)}>
											{stateLabels[exportation.currentState]}
										</span>
									</div>
									{#if exportation.currentState === ExportState.Exported && getStoredTotalExportMs(exportation) !== null}
										<span class="text-xs text-gray-300 ms-auto whitespace-nowrap">
											{get(LL).export.totalLabel()}
											<span class="monospaced"
												>{formatCurrentTime(getExportElapsedMs(exportation, currentTime))}</span
											>
										</span>
									{/if}
								</div>
							</div>
						</div>

						<!-- Progress Bar (only if in progress) -->
						{#if exportation.isOnGoing()}
							<div class="mb-2">
								<div class="flex items-center justify-between text-xs text-gray-400 mb-1">
									<span>{get(LL).export.progressLabel()}</span>
									<span>{Math.round(clampProgress(exportation.percentageProgress))}%</span>
								</div>
								<div class="w-full bg-gray-700 rounded-full h-2 overflow-hidden">
									<div
										class:duration-300={!isAndroid}
										class="h-2 ease-out bg-gradient-to-r from-blue-400 to-purple-300"
										style="width: {clampProgress(exportation.percentageProgress)}%"
									></div>
								</div>
								{#if exportation.hasSecondarySegmentProgress}
									<div class="mt-2">
										<div class="flex items-center justify-between text-xs text-gray-400 mb-1">
											<span>
												{get(LL).export.processingBgVideo()}{getSegmentLabel(
													exportation.processingBackgroundCurrentSegment,
													exportation.processingBackgroundTotalSegments
												)}
											</span>
											<span
												>{Math.round(
													clampProgress(exportation.processingBackgroundProgress)
												)}%</span
											>
										</div>
										<div class="w-full bg-gray-700 rounded-full h-1.5 overflow-hidden">
											<div
												class:duration-300={!isAndroid}
												class="h-1.5 ease-out bg-gradient-to-r from-orange-400 to-amber-300"
												style="width: {clampProgress(exportation.processingBackgroundProgress)}%"
											></div>
										</div>
									</div>
									<div class="mt-2">
										<div class="flex items-center justify-between text-xs text-gray-400 mb-1">
											<span>
												{get(LL).export.mergingFiles()}{getSegmentLabel(
													exportation.mergingFilesCurrentSegment,
													exportation.mergingFilesTotalSegments
												)}
											</span>
											<span>{Math.round(clampProgress(exportation.mergingFilesProgress))}%</span>
										</div>
										<div class="w-full bg-gray-700 rounded-full h-1.5 overflow-hidden">
											<div
												class:duration-300={!isAndroid}
												class="h-1.5 ease-out bg-gradient-to-r from-cyan-400 to-sky-300"
												style="width: {clampProgress(exportation.mergingFilesProgress)}%"
											></div>
										</div>
									</div>
								{:else}
									<div class="flex items-center justify-between text-xs text-gray-500 mt-1">
										<span>
											{#if exportation.exportKind !== ExportKind.Image && getStepInfo(exportation.currentState)}
												{get(LL).export.stepOf({
													current: getStepInfo(exportation.currentState)?.current ?? 1,
													total: getStepInfo(exportation.currentState)?.total ?? 1
												})}
											{:else}
												{get(LL).export.progressLabel()}
											{/if}
										</span>
									</div>
								{/if}
								<div class="flex justify-between text-xs text-gray-400 mt-1">
									{#if exportation.currentState === ExportState.CapturingFrames}
										<div>
											{monitorMessage('capturedFrames')}:
											<span class="monospaced"
												>{exportation.capturedFrames} / {exportation.totalCaptureFrames ??
													'—'}</span
											>
										</div>
									{:else if exportation.currentTreatedTime > 0}
										<div>
											{get(LL).export.processedTime()}
											<span class="monospaced"
												>{formatCurrentTime(exportation.currentTreatedTime)} / {formatDuration(
													exportation.videoLength
												)}</span
											>
											{getCurrentBatchSizeLabel(exportation)
												? `- Current batch size: ${getCurrentBatchSizeLabel(exportation)}`
												: ''}
										</div>
									{:else}
										<div>
											{get(LL).export.processedTime()}
											<span class="monospaced"
												>0:00 / {formatDuration(exportation.videoLength)}</span
											>
										</div>
									{/if}
									<div class="ms-auto">
										{get(LL).export.exportTime()}<span class="monospaced"
											>{' '}
											{formatCurrentTime(getExportElapsedMs(exportation, currentTime))}
										</span>{#if getEstimatedRemainingMs(exportation, currentTime) !== null}
											<span class="monospaced">
												{' '}({formatCurrentTime(
													getEstimatedRemainingMs(exportation, currentTime) || 0
												)}
												{get(LL).export.estimated()})
											</span>
										{:else}
											<span class="monospaced">
												{' '}{get(LL).export.emptyEstimated()}
											</span>
										{/if}
									</div>
								</div>
							</div>
						{/if}

						<!-- Export Details -->
						{#if isTextExport(exportation)}
							<div class="grid grid-cols-2 grid-rows-1 gap-2 text-xs">
								<div class="bg-gray-800/50 rounded-lg p-1">
									<div class="text-gray-400 mb-1 text-center">{get(LL).export.typeColumn()}</div>
									<div class="text-white font-mono text-center">
										{exportation.exportLabel || get(LL).export.textExport()}
									</div>
								</div>

								<div class="bg-gray-800/50 rounded-lg p-1">
									<div class="text-gray-400 mb-1 text-center">{get(LL).export.formatColumn()}</div>
									<div class="text-white font-mono text-center">
										{getFileExtension(exportation.finalFileName)}
									</div>
								</div>
							</div>
						{:else}
							<div class="grid grid-cols-4 grid-rows-1 gap-2 text-xs">
								<div class="bg-gray-800/50 rounded-lg p-1">
									<div class="text-gray-400 mb-1 text-center">
										{get(LL).export.dimensionsColumn()}
									</div>
									<div class="text-white font-mono text-center">
										{exportation.videoDimensions.width}×{exportation.videoDimensions.height}
									</div>
								</div>

								<div class="bg-gray-800/50 rounded-lg p-1">
									<div class="text-gray-400 mb-1 text-center">
										{get(LL).export.durationColumn()}
									</div>
									<div class="text-white font-mono text-center">
										{formatDuration(exportation.videoLength)}
									</div>
								</div>

								<div class="bg-gray-800/50 rounded-lg p-1 col-span-2">
									<div class="text-gray-400 mb-1 text-center">{get(LL).export.versesColumn()}</div>
									<div class="text-white truncate text-center" title={exportation.verseRange}>
										{exportation.verseRange}
									</div>
								</div>
							</div>
						{/if}

						{#if !isTextExport(exportation)}
							<div
								class="mt-1 flex justify-end absolute end-2 bottom-2 gap-1 opacity-20 hover:opacity-100 transition-opacity"
							>
								<button
									type="button"
									class="relative flex size-7 items-center justify-center rounded-md border border-gray-700 bg-gray-800/40 text-gray-400 transition-colors hover:bg-gray-800 hover:text-cyan-300 cursor-pointer"
									onclick={() => openExportLogs(exportation.exportId)}
									title={monitorMessage('openExportLogs')}
									aria-label={monitorMessage('openExportLogs')}
								>
									<span class="material-icons text-[16px]">terminal</span>
								</button>
							</div>
						{/if}

						<!-- Error Message (if error) -->
						{#if exportation.currentState === ExportState.Error && exportation.errorLog}
							<div class="mt-2 p-1 bg-red-900/30 border border-red-700 rounded-lg">
								<div class="flex items-center justify-between text-red-400 text-sm mb-1">
									<div class="flex items-center gap-2">
										<span class="material-icons text-sm">error</span>
										<span class="font-medium">{get(LL).export.exportErrorTitle()}</span>
									</div>
									<button
										class="text-xs px-2 py-0.5 rounded border border-red-600 hover:bg-red-800/30 transition-colors cursor-pointer flex items-center gap-1"
										onclick={() => copyErrorLog(exportation.errorLog)}
										title={get(LL).export.copyExportError()}
									>
										<span class="material-icons text-[14px]">content_copy</span>
										{get(LL).export.copyErrorButton()}
									</button>
								</div>
								<div
									class="text-red-300 text-xs font-mono bg-red-950/50 p-1 rounded overflow-auto max-h-[100px]"
								>
									{#if exportation.errorLog.includes('allocate memory')}
										<p>
											It appears your computer cannot allocate enough memory for the export process.
											Try the following:
										</p>
										<ol class="ms-4 list-decimal text-sm">
											<li>Reduce the batch size.</li>
											<li>Lower the video resolution.</li>
											<li>Remove any background video.</li>
											<li>Close other applications to free up memory for the export.</li>
										</ol>
									{/if}

									{#if exportation.errorLog}
										{@const updateCommands = getFfmpegUpdateCommands(
											exportation.errorLog,
											globalThis.navigator?.userAgent ?? ''
										)}
										{#if updateCommands}
											<p class="mb-1 font-sans text-sm">
												{monitorMessage('ffmpegUpdateHelp')}
											</p>
											<pre class="mb-2 whitespace-pre-wrap break-words">{updateCommands}</pre>
										{/if}
									{/if}

									<pre class="whitespace-pre-wrap break-words">{formatTimelineError(
											exportation.errorLog,
											$touchTimeline
										)}</pre>
								</div>
							</div>
						{/if}

						<!-- Export Success Info (if completed) -->
						{#if exportation.currentState === ExportState.Exported}
							{@const publication = youtubePublications[exportation.exportId]}
							<div class="mt-2 p-1 bg-green-900/10 border border-green-600/30 rounded-lg">
								<div class="flex items-center gap-2 text-green-200 text-sm mb-1">
									<span class="material-icons text-sm">check_circle</span>
									<span class="font-medium">{get(LL).export.exportCompleted()}</span>
									{#if !isAndroid && exportation.exportKind === ExportKind.Video}
										{#if publication?.status === 'uploading'}
											<span class="ms-auto text-[11px] text-green-100/60">
												{monitorMessage('youtubePublishing')} · {publication.progress}%
											</span>
										{:else if publication?.status === 'published'}
											<button
												type="button"
												class="ms-auto rounded px-2 py-0.5 text-[11px] font-normal text-green-100/60 hover:bg-green-800/30 hover:text-green-100"
												onclick={() => publication.url && openUrl(publication.url)}
											>
												{monitorMessage('youtubePublished')}
											</button>
										{:else}
											<button
												type="button"
												class="ms-auto flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-normal text-green-100/60 hover:bg-green-800/30 hover:text-green-100"
												onclick={() => openYouTubeUpload(exportation)}
											>
												<span class="material-icons text-xs">upload</span>
												{publication?.status === 'failed'
													? monitorMessage('youtubeRetry')
													: monitorMessage('youtubePublish')}
											</button>
										{/if}
									{/if}
								</div>
								<div
									class="text-green-100/80 text-xs flex gap-x-2"
									title={exportation.finalFilePath}
								>
									{#if isAndroid}
										<button
											class="flex items-center gap-1 py-2"
											onclick={() => openExportedFile(exportation)}
										>
											<span class="material-icons text-base">open_in_new</span>{monitorMessage(
												'openFile'
											)}
										</button>
										<button
											class="flex items-center gap-1 py-2"
											onclick={() => openExportedFile(exportation, true)}
										>
											<span class="material-icons text-base">share</span>{monitorMessage(
												'shareFile'
											)}
										</button>
									{:else}
										📁<button
											class="select-text! truncate cursor-pointer"
											onclick={() => openExportedFile(exportation)}
										>
											{exportation.finalFilePath}</button
										>{/if}
								</div>
								{#if publication?.error}
									<p
										class="mt-1 text-xs"
										class:text-amber-300={publication.status === 'published'}
										class:text-red-300={publication.status === 'failed'}
									>
										{publication.error}
									</p>
								{/if}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{:else}
			<div class="p-3 text-center flex items-center flex-col py-10 gap-y-2">
				<span class="material-icons text-[30px]!">info</span>
				<p>{get(LL).export.noOngoingExports()}</p>
			</div>
		{/if}

		<!-- Footer Actions -->
		<div class="p-3 border-t border-gray-700 bg-gray-800/50">
			<div class="flex items-center justify-between">
				<div class="text-xs text-gray-400">
					{get(LL).export.inProgressCount({
						count: globalState.exportations.filter((e) => e.isOnGoing()).length
					})}
				</div>
				<div class="flex items-center gap-4">
					{#if !isAndroid}<button
							class="text-xs text-gray-400 hover:text-white transition-colors cursor-pointer disabled:cursor-default disabled:opacity-50"
							onclick={clearExportCache}
							disabled={clearingExportCache}
						>
							{$LL.exporterMonitor.clearExportCache()}
						</button>{/if}
					{#if globalState.exportations.some((e) => !e.isOnGoing())}
						<button
							class="text-xs text-gray-400 hover:text-white transition-colors cursor-pointer"
							onclick={() => {
								// Remove completed/error/canceled exports
								globalState.exportations = globalState.exportations.filter((e) => e.isOnGoing());
								void ExportService.saveExports();
							}}
						>
							{get(LL).export.clearCompleted()}
						</button>
					{/if}
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.scrollbar-thin {
		scrollbar-width: thin;
	}

	.scrollbar-track-gray-800 {
		scrollbar-color: #374151 #1f2937;
	}

	.scrollbar-thumb-gray-600 {
		scrollbar-color: #4b5563 #374151;
	}
</style>
