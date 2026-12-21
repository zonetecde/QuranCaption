<script lang="ts">
	import { androidBackButton } from '$lib/platform/android/back';
	import { isAndroid } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Exportation, { ExportKind, ExportState } from '$lib/classes/export/Exportation.svelte';
	import { exists, mkdir, readDir, stat } from '@tauri-apps/plugin-fs';
	import { invoke } from '@tauri-apps/api/core';
	import ModalManager from '../modals/ModalManager';
	import Icon from '../shared/Icon.svelte';
	import StyleToggle from '../projectEditor/tabs/styleEditor/controls/StyleToggle.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { clock } from '$lib/components/projectEditor/tabs/subtitlesEditor/desk';
	import { onMount, onDestroy } from 'svelte';
	import toast from 'svelte-5-french-toast';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { formatTimelineError, touchTimeline } from '$lib/i18n/touchTimeline';
	import { get } from 'svelte/store';
	import { join } from '@tauri-apps/api/path';
	import { openPath, openUrl } from '@tauri-apps/plugin-opener';
	import { getFfmpegUpdateCommands } from '$lib/services/media/FfmpegUpdateHelp';
	import ExportQueue from '$lib/services/export/ExportQueue';
	import ExportService, { getExportStateLabels } from '$lib/services/export/ExportService';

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
	 * Ouvre la destination des fichiers exportés.
	 * @returns {Promise<void>} Promesse résolue après l'ouverture.
	 */
	async function openExportFolder(): Promise<void> {
		try {
			const directoryPath = await ExportService.getExportFolder();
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
		return state === ExportState.Initializing ? 1 : state === ExportState.CreatingVideo ? 2 : null;
	}

	/**
	 * Crée/actualise le snapshot temporel d'un export pour stabiliser
	 * le chrono global et les transitions entre étapes.
	 */
	function getTimingSnapshot(exportation: Exportation, now: number): ExportTimingSnapshot {
		let snapshot = exportTimingSnapshots.get(exportation.exportId);
		const stepIndex = getStepIndex(exportation.currentState);

		if (!snapshot) {
			const startMs = parseDateMs(exportation.renderStartedAt || exportation.date, now);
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

	function getFileExtension(fileName: string): string {
		const trimmed = (fileName || '').trim();
		const dotIndex = trimmed.lastIndexOf('.');
		if (dotIndex === -1 || dotIndex === trimmed.length - 1) {
			return 'FILE';
		}
		return trimmed.slice(dotIndex + 1).toUpperCase();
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
	 * @param {'open'|'share'|'reveal'} [action] Ouvre le résultat, le partage ou le montre dans son dossier.
	 * @returns {Promise<void>} Fin de la demande.
	 */
	async function openExportedFile(
		item: Exportation,
		action: 'open' | 'share' | 'reveal' = 'open'
	): Promise<void> {
		const filePath = item.finalFilePath;
		try {
			if (isAndroid) {
				if (
					await invoke<boolean>(
						action === 'share' ? 'share_android_export' : 'open_android_export',
						{
							uri: filePath,
							mimeType: getMimeType(item.finalFileName)
						}
					)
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
	onMount(() => {
		intervalId = setInterval(() => {
			currentTime = Date.now();
		}, 1000);
	});

	onDestroy(() => {
		// Nettoyer l'intervalle quand le composant est détruit
		if (intervalId) {
			clearInterval(intervalId);
		}
	});

	const jobs = $derived(globalState.exportations);
	const active = $derived(jobs.filter((job) => job.isOnGoing()));
	const finished = $derived(jobs.filter((job) => !job.isOnGoing()));
	let activeOnly = $state(false);
	let expanded = $state<number | null>(null);
	const visible = $derived(activeOnly ? active : [...active, ...finished]);
	$effect(() => {
		if (!globalState.uiState.showExportMonitor || !active.length) activeOnly = false;
		if (!globalState.uiState.showExportMonitor) expanded = null;
	});
	/** @param {Exportation} item Export à déplier ou replier. @returns {void} */
	function details(item: Exportation) {
		expanded = expanded === item.exportId ? null : item.exportId;
	}
	/** @param {Exportation} item Demande à retirer. @returns {Promise<void>} Annule le travail ou retire uniquement son historique. */
	async function dismiss(item: Exportation) {
		if (item.isOnGoing()) {
			if (
				!(await ModalManager.confirmModal(get(LL).exporterMonitor.cancelExportConfirm())) ||
				!item.isOnGoing()
			)
				return;
			await ExportQueue.cancel(item);
		} else {
			globalState.exportations = jobs.filter((job) => job !== item);
			exportTimingSnapshots.delete(item.exportId);
			if (expanded === item.exportId) expanded = null;
		}
		await ExportService.saveExports();
	}
</script>

{#if globalState.uiState.showExportMonitor}
	<div
		class="monitor"
		role="dialog"
		aria-labelledby="export-monitor-title"
		use:androidBackButton={() => (globalState.uiState.showExportMonitor = false)}
	>
		<div class="heading">
			<Icon name="ListChecks" size={20} />
			<h3 id="export-monitor-title">{$LL.exporterMonitor.exportsMonitor()}</h3>
			<span class="count">{jobs.length}</span>
			{#if !isAndroid}<button
					class="ms-auto"
					onclick={openExportFolder}
					title={$LL.export.exportFolder()}><Icon name="FolderOpen" /></button
				>{/if}
			<button
				class:ms-auto={isAndroid}
				aria-label={$LL.exporterMonitor.closeExportMonitor()}
				onclick={() => (globalState.uiState.showExportMonitor = false)}><Icon name="X" /></button
			>
		</div>
		{#if active.length}
			<div class="filters">
				<button aria-pressed={!activeOnly} onclick={() => (activeOnly = false)}
					>{$LL.export.desk.files()} · {jobs.length}</button
				><button aria-pressed={activeOnly} onclick={() => (activeOnly = true)}
					>{$LL.export.inProgressCount({ count: active.length })}</button
				>
			</div>
		{/if}
		<div class="jobs">
			{#each visible as exportation (exportation.exportId)}
				{@const pending = exportation.currentState === ExportState.WaitingForRecord}
				{@const done = exportation.currentState === ExportState.Exported}
				{@const elapsed = done ? getStoredTotalExportMs(exportation) : null}
				{@const failed = exportation.currentState === ExportState.Error}
				{@const ongoing = exportation.isOnGoing()}
				{@const video = exportation.exportKind === ExportKind.Video}
				{@const paused = ongoing && exportation.pausedAt != null}
				{@const automatic = paused && !exportation.manualPause}
				{@const renderTime = (exportation.pausedAt ?? currentTime) - exportation.pausedMs}
				{@const ext =
					exportation.exportKind === ExportKind.Image
						? 'PNG'
						: getFileExtension(exportation.finalFileName)}
				{@const open = expanded === exportation.exportId}
				{@const publication = youtubePublications[exportation.exportId]}
				{@const progress = clampProgress(exportation.percentageProgress)}
				<article class:ongoing class:done class:failed class:pending class:open>
					<div class="line">
						<div class="kind">
							<Icon
								name={video
									? 'Clapperboard'
									: exportation.exportKind === ExportKind.Image
										? 'Images'
										: 'List'}
								size={18}
							/><b>{ext}</b>
						</div>
						<div class="description">
							{#if done && ext !== 'QC'}
								<button
									class="filename"
									title={monitorMessage('openFile')}
									onclick={() => openExportedFile(exportation)}
								>
									<strong dir="auto">{exportation.finalFileName}</strong>
								</button>
							{:else}
								<strong title={exportation.finalFileName} dir="auto"
									>{exportation.finalFileName}</strong
								>
							{/if}
							<button class="summary" aria-expanded={open} onclick={() => details(exportation)}>
								<span class="meta">
									{#if !isTextExport(exportation)}{exportation.videoDimensions.width} × {exportation
											.videoDimensions.height}{#if video}{' · '}{exportation.fps} fps · {clock(
												exportation.videoLength
											)}{/if}
									{:else}{exportation.exportLabel || $LL.export.textExport()}{/if}</span
								>
								<span class="status"
									><span class="material-icons"
										>{paused ? 'pause_circle' : getStateIcon(exportation.currentState)}</span
									>{automatic
										? $LL.exporterMonitor.waitingForPrevious()
										: paused
											? $LL.exporterMonitor.paused()
											: stateLabels[exportation.currentState]}
									{#if elapsed !== null}{' · '}{formatDuration(elapsed)}{/if}
									{#if ongoing && !pending}{' · '}{Math.round(progress)}%{/if}
								</span></button
							>
						</div>
						{#if video && ongoing && !pending && !automatic}
							{@const action = paused
								? $LL.exporterMonitor.resumeVideo()
								: $LL.exporterMonitor.pauseVideo()}
							<button
								title={action}
								aria-label={action}
								onclick={() => {
									exportation.manualPause = !paused;
									void ExportQueue.processExportQueue();
								}}><span class="material-icons">{paused ? 'play_arrow' : 'pause'}</span></button
							>
						{/if}
						{#if done}<button
								class="reveal"
								title={isAndroid ? monitorMessage('openFile') : exportation.finalFilePath}
								aria-label={monitorMessage('openFile')}
								onclick={() => openExportedFile(exportation, isAndroid ? 'open' : 'reveal')}
								>{#if isAndroid && !video}<span class="material-icons">open_in_new</span>
								{:else}<Icon name={isAndroid ? 'Play' : 'FolderOpen'} />{/if}</button
							>
							{#if isAndroid}<button
									onclick={() => openExportedFile(exportation, 'share')}
									aria-label={monitorMessage('shareFile')}
									><span class="material-icons">share</span></button
								>{/if}{/if}
						<button
							aria-expanded={open}
							aria-label={exportation.finalFileName}
							onclick={() => details(exportation)}><Icon name="ChevronDown" /></button
						>
						<button
							class="dismiss"
							title={ongoing ? $LL.exporterMonitor.cancelExport() : $LL.common.remove()}
							disabled={publication?.status === 'uploading'}
							onclick={() => dismiss(exportation)}
							><span class="material-icons-outlined">{ongoing ? 'stop_circle' : 'close'}</span
							></button
						>
					</div>
					{#if ongoing && !pending}
						{@const eta = paused ? null : getEstimatedRemainingMs(exportation, renderTime)}
						<div class="meter">
							<progress value={progress} max="100" aria-label={$LL.export.progressLabel()}
							></progress>
							<div class="meta">
								<span
									>{formatCurrentTime(exportation.currentTreatedTime)} / {formatDuration(
										exportation.videoLength
									)}</span
								><span
									>{$LL.export.exportTime()}
									{formatDuration(
										getExportElapsedMs(exportation, renderTime)
									)}{#if eta !== null}{' · '}{formatDuration(eta)}
										{$LL.export.estimated()}{/if}</span
								>
							</div>
						</div>
					{/if}
					{#if open}
						<div class="info">
							<bdi>{new Date(exportation.date).toLocaleString($locale)}</bdi>
							{#if video && elapsed !== null}
								<span>{$LL.export.exportTime()} <bdi>{formatDuration(elapsed)}</bdi></span>
							{/if}
							{#if !isTextExport(exportation)}
								<bdi>
									{exportation.videoDimensions.width} × {exportation.videoDimensions
										.height}{#if video}{' · '}{exportation.fps} fps{/if}
								</bdi>
								<span
									>{exportation.outputCodec || ext}{#if exportation.audioKbps}
										· {ext === 'WEBM' ? 'Opus' : 'AAC'} {exportation.audioKbps} kbps{/if}</span
								>
								{#if exportation.verseRange && exportation.verseRange !== 'none'}
									<bdi class="verses">{exportation.verseRange}</bdi>
								{/if}
							{/if}
							<div class="path" dir="auto">{exportation.finalFilePath}</div>
							<div class="tools">
								{#if done}{#if !isAndroid && exportation.exportKind === ExportKind.Video}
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

									{#if publication?.error}<p>{publication.error}</p>{/if}{/if}
							</div>
						</div>
					{/if}
					{#if exportation.currentState === ExportState.Error && exportation.errorLog}
						<div class="mt-2 p-1 bg-red-900/30 border border-red-700 rounded-lg">
							<div class="flex items-center justify-between text-red-400 text-sm mb-1">
								<div class="flex items-center gap-2">
									<span class="material-icons text-sm">error</span>
									<span class="font-medium">{$LL.export.exportErrorTitle()}</span>
								</div>
								<button
									class="text-xs px-2 py-0.5 rounded border border-red-600 hover:bg-red-800/30 transition-colors cursor-pointer flex items-center gap-1"
									onclick={() => copyErrorLog(exportation.errorLog)}
									title={$LL.export.copyExportError()}
								>
									<span class="material-icons text-[14px]">content_copy</span>
									{$LL.export.copyErrorButton()}
								</button>
							</div>
							<div
								class="text-red-300 text-xs font-mono bg-red-950/50 p-1 rounded overflow-auto max-h-[100px]"
							>
								{#if exportation.errorLog.includes('allocate memory')}
									<p>{$LL.exporterMonitor.memoryHelp()}</p>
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
				</article>
			{:else}
				<div class="empty"><Icon name="ListChecks" size={32} />{$LL.export.noOngoingExports()}</div>
			{/each}
		</div>
		<div class="bottom">
			{#if !isAndroid && globalState.settings}
				{@const preferences = globalState.settings.exportSettings}
				<StyleToggle
					id="parallel-video-exports"
					label={$LL.exporterMonitor.parallelVideoExports()}
					checked={preferences.parallelVideoExports}
					mixed={false}
					onChange={(enabled) => {
						preferences.parallelVideoExports = enabled;
						void ExportQueue.processExportQueue();
						void Settings.save();
					}}
				/>
				<label class="cursor-pointer" for="parallel-video-exports">
					{$LL.exporterMonitor.parallelVideoExports()}
				</label>
			{/if}
			{#if finished.some((job) => youtubePublications[job.exportId]?.status !== 'uploading')}
				<button
					class="ms-auto"
					onclick={() => {
						globalState.exportations = jobs.filter(
							(item) =>
								item.isOnGoing() || youtubePublications[item.exportId]?.status === 'uploading'
						);
						exportTimingSnapshots.clear();
						void ExportService.saveExports().catch(console.error);
					}}>{$LL.export.clearCompleted()}</button
				>
			{/if}
		</div>
	</div>
{/if}

<style>
	.monitor {
		position: fixed;
		inset-block-start: calc(var(--titlebar-height, 56px) + 6px);
		inset-inline-end: 16px;
		z-index: 999;
		display: flex;
		flex-direction: column;
		width: min(560px, 96vw);
		max-height: min(78dvh, 740px);
		background: var(--bg-secondary);
		color: var(--text-primary);
		border-radius: 13px;
		border: 1px solid var(--border-color);
		box-shadow: 0 12px 55px #0006;
		overflow: hidden;
		font-size: 13px;
		--soft: color-mix(in srgb, var(--accent-primary) 12%, transparent);
	}
	.heading,
	.bottom,
	.line,
	.filters,
	.tools,
	.status,
	.meta,
	button,
	.kind,
	.empty {
		display: flex;
		align-items: center;
	}
	.heading,
	.bottom,
	.filters {
		padding: 10px 16px;
		gap: 9px;
		border-bottom: 1px solid var(--border-color);
		flex: none;
	}
	.heading {
		color: var(--accent-primary);
	}
	h3 {
		font-size: 15px;
		color: var(--text-primary);
		font-weight: 600;
	}
	.count {
		background: var(--soft);
		border-radius: 7px;
		padding: 2px 8px;
		font-size: 12px;
	}
	.filters {
		padding-block: 7px;
	}
	button {
		color: var(--text-secondary);
		border-radius: 7px;
		min-height: 32px;
		min-width: 32px;
		padding: 0 7px;
		justify-content: center;
		cursor: pointer;
		gap: 5px;
		font-size: 12px;
	}
	button:hover,
	.filters button[aria-pressed='true'],
	.reveal {
		color: var(--accent-primary);
		background: var(--soft);
	}
	.dismiss:hover,
	.ongoing .dismiss {
		color: #fa8383;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.jobs {
		overflow: auto;
		overscroll-behavior: contain;
	}
	article {
		padding: 14px 15px;
		border-bottom: 1px solid var(--border-color);
		--tone: var(--text-thirdly);
	}
	article:last-child {
		border-bottom: 0;
	}
	article.open {
		background: var(--bg-primary);
	}
	.ongoing {
		--tone: var(--accent-primary);
	}
	.done {
		--tone: #36bf99;
	}
	.failed {
		--tone: #ef7878;
	}
	.pending {
		--tone: #dfab52;
	}
	.line {
		gap: 4px;
	}
	.description {
		display: flex;
		min-width: 0;
		align-items: start;
		flex-direction: column;
		flex: 1;
		gap: 4px;
		text-align: start;
		padding-inline: 8px;
		color: var(--text-primary);
	}
	.description button {
		padding: 0;
		min-width: 0;
		min-height: 0;
		max-width: 100%;
		background: none;
		color: inherit;
	}
	.filename:hover,
	.filename:focus-visible {
		color: var(--accent-primary);
		text-decoration: underline;
	}
	.summary {
		flex-direction: column;
		align-items: start;
		gap: 4px;
	}
	strong {
		font-size: 13px;
	}
	.description strong,
	.description .meta {
		display: block;
		max-width: 100%;
		text-overflow: ellipsis;
		overflow: hidden;
		white-space: nowrap;
	}
	.meta {
		color: var(--text-thirdly);
		font-size: 12px;
		justify-content: space-between;
	}
	.status {
		color: var(--tone);
		font-weight: 500;
		gap: 4px;
	}
	.monitor .material-icons,
	.monitor .material-icons-outlined {
		font-size: 17px;
	}
	.status .material-icons {
		font-size: 14px;
	}
	.kind {
		width: 45px;
		height: 53px;
		justify-content: center;
		flex-direction: column;
		gap: 4px;
		font-size: 10px;
		letter-spacing: 0.3px;
		background: var(--soft);
		color: var(--accent-primary);
		border-radius: 8px;
	}
	button[aria-expanded='true']:not(.summary) {
		transform: rotate(180deg);
	}
	.meter {
		margin: 8px 7px 0 57px;
		font-variant-numeric: tabular-nums;
	}
	progress {
		display: block;
		appearance: none;
		width: 100%;
		height: 5px;
		border-radius: 4px;
		overflow: hidden;
		margin-bottom: 6px;
	}
	progress::-webkit-progress-bar {
		background: var(--border-color);
	}
	progress::-webkit-progress-value {
		background: var(--accent-primary);
		transition: width 0.25s;
	}
	.info {
		margin-top: 12px;
		padding: 12px;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 7px;
		background: var(--bg-secondary);
		border: 1px solid var(--border-color);
		border-radius: 9px;
		color: var(--text-secondary);
		font-size: 12px;
		overflow-wrap: anywhere;
	}
	.verses,
	.path,
	.tools {
		grid-column: 1/-1;
	}
	.path {
		user-select: text;
		color: var(--text-thirdly);
	}
	.tools {
		flex-wrap: wrap;
	}
	.tools button {
		color: var(--accent-primary);
	}
	.bottom {
		border-top: 1px solid var(--border-color);
		border-bottom: 0;
		padding-block: 6px;
	}
	.bottom:empty,
	.tools:empty {
		display: none;
	}
	.empty {
		flex-direction: column;
		gap: 12px;
		color: var(--text-thirdly);
		padding: 50px 10px;
	}
	@media (width<64rem) {
		.monitor {
			inset: auto 0 0;
			width: 100%;
			max-height: calc(var(--visible-height, 100dvh) - 70px);
			border-radius: 16px 16px 0 0;
			padding-bottom: env(safe-area-inset-bottom);
		}
		article {
			padding: 12px 9px;
		}
		.line {
			gap: 0;
		}
		.kind {
			width: 38px;
			height: 48px;
		}
		.meter {
			margin: 10px 5px 0;
		}
		.line > button {
			min-height: 40px;
		}
		.meta {
			font-size: 11px;
		}
		.description strong {
			font-size: 12.5px;
		}
		.heading {
			padding: 9px 14px;
		}
	}
</style>
