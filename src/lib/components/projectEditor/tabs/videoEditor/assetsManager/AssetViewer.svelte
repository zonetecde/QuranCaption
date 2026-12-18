<script lang="ts">
	import { deleteMediaFile } from '$lib/platform/mediaRemoval';
	import { addToEditorTimeline } from './insertMedia';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { capabilities, isAndroid } from '$lib/platform/capabilities';
	import { display } from '$lib/runes/display.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { openPath } from '@tauri-apps/plugin-opener';
	import { playableLocalVideo } from '$lib/platform/android/PlayableLocalVideo';
	import { materializeSelectedFile } from '$lib/platform/files';
	import { AssetType, SourceType } from '$lib/classes/enums';
	import { type Asset } from '$lib/classes/media/Asset.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { convertFileSrc, invoke } from '@tauri-apps/api/core';
	import { onMount } from 'svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { join } from '@tauri-apps/api/path';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';
	import { open } from '@tauri-apps/plugin-dialog';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';

	let {
		asset = $bindable(),
		grid = false,
		selected = false,
		onToggleSelection
	}: {
		asset: Asset;
		grid?: boolean;
		selected?: boolean;
		onToggleSelection: () => void;
	} = $props();

	let contextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let timelineContextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let isPreviewOpen = $state(false);
	let isRedownloading = $state(false);
	let mediaKey = $state(0);
	import { WaveformService } from '$lib/services/media/WaveformService.svelte';
	import { loadTimelineVideoThumbnailPaths } from '../../../timeline/track/timelineVideoThumbnails';
	import Icon from '$lib/components/shared/Icon.svelte';
	let cover = $state('');
	let peaks = $state<number[]>([]);
	/** Charge uniquement les vignettes visibles de la bibliothèque. @param {HTMLElement} node Ligne de média. @returns {{destroy:()=>void}} Nettoyage. */
	function thumbnail(node: HTMLElement) {
		const observer = new IntersectionObserver((entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return;
			observer.disconnect();
			const path = asset.filePath;
			if (!asset.exists) return;
			if (asset.type === AssetType.Audio) {
				void WaveformService.getPeaks(path)
					.then((samples) => {
						peaks = Array.from({ length: 44 }, (_, i) =>
							Math.min(
								36,
								Math.max(2, Math.abs(samples[Math.floor((i * samples.length) / 44)] || 0) * 42)
							)
						);
					})
					.catch(() => {
						peaks = [];
					});
			} else if (asset.type === AssetType.Video) {
				void loadTimelineVideoThumbnailPaths(path, [0], asset.mediaReloadToken)
					.then((paths) => {
						const file = paths.get(0);
						cover = file ? convertFileSrc(file) : '';
					})
					.catch(() => {
						cover = '';
					});
			} else cover = convertFileSrc(path);
		});
		observer.observe(node);
		return { destroy: () => observer.disconnect() };
	}

	let atCursor = $state(false);

	/** @returns {Promise<void>} Ouvre le dossier du média. */
	async function openParentDirectory() {
		let parentDir = asset.getParentDirectory();
		const userAgent = navigator?.userAgent?.toLowerCase() ?? '';
		// Windows Explorer handles paths with forward slashes incorrectly when opening a directory via the opener plugin.
		// It often defaults to the Documents folder or times out.
		// We force backslashes for Windows to ensure the correct directory opens immediately.
		if (userAgent.includes('win')) {
			parentDir = parentDir.replace(/\//g, '\\');
		}
		await openPath(parentDir);
	}

	function assetTypeLabel(type: string): string {
		const ll = get(LL);
		if (type === 'video') return ll.editor.videoAssetLabel();
		if (type === 'audio') return ll.editor.audioAssetLabel();
		return ll.editor.imageAssetLabel();
	}

	onMount(async () => {
		await asset.checkExistence();
		if (asset.exists && asset.type === AssetType.Video && asset.durationLoadState !== 'loading')
			void asset.loadTimelineStreams().catch(console.error);
	});

	/**
	 * Sélectionne l'asset avec Ctrl/Cmd ou ouvre son aperçu avec un clic simple.
	 * @param {MouseEvent} event Clic sur la zone principale de l'asset.
	 * @returns {void}
	 */
	function handlePrimaryClick(event: MouseEvent): void {
		if (event.ctrlKey || event.metaKey || (display.compact && selected)) {
			onToggleSelection();
			return;
		}
		isPreviewOpen = !isPreviewOpen;
	}

	/**
	 * Ouvre ou ferme le menu d'actions de l'asset.
	 * @param {MouseEvent} event Événement utilisé pour positionner le menu.
	 * @returns {void}
	 */
	function openContextMenu(event: MouseEvent): void {
		event.preventDefault();
		event.stopPropagation();
		contextMenu?.show(event);
	}

	/**
	 * Ouvre ou ferme les modes d'ajout à la timeline de l'asset.
	 * @param {MouseEvent} event Événement utilisé pour positionner le menu.
	 * @returns {void}
	 */
	function openTimelineContextMenu(event: MouseEvent): void {
		event.preventDefault();
		event.stopPropagation();
		atCursor = false;
		timelineContextMenu?.show(event);
	}

	/**
	 * Partage une copie lisible via le fournisseur de fichiers Android.
	 * @returns {Promise<void>} Transmission au sélecteur système.
	 */
	async function shareMedia(): Promise<void> {
		try {
			const mimeType =
				asset.type === AssetType.Audio
					? 'audio/*'
					: asset.type === AssetType.Video
						? 'video/*'
						: 'image/*';
			await invoke('share_android_export', { uri: asset.filePath, mimeType });
		} catch (error) {
			toast.error(String(error));
		}
	}
	function trimAsset() {
		if (asset.type === AssetType.Image) {
			toast.error(get(LL).editor.trimAssetError());
			return;
		}
		ModalManager.audioCutterModal(asset.id);
	}

	async function relocateAsset() {
		const project = globalState.currentProject;
		if (!project) return;
		const valid = projectTask(project);
		const target = asset;
		// Open a dialog
		const file = await open({
			directory: false
		});

		if (!file || !valid()) return;
		const element = await materializeSelectedFile(file, project.detail.id);
		if (valid() && asset === target)
			getProjectSession(project).history.track('relocate media', () =>
				asset.updateFilePath(element)
			);
	}

	/**
	 * Ajoute l'asset à la suite ou au curseur lorsque Ctrl est maintenu.
	 * @param {boolean} video Ajouter le flux vidéo.
	 * @param {boolean} audio Ajouter le flux audio.
	 * @param {MouseEvent} event Clic sur l'option d'ajout.
	 * @returns {void}
	 */
	function addInTheTimelineButtonClick(video: boolean, audio: boolean, event: MouseEvent) {
		if (asset.type !== AssetType.Image && asset.isDurationLoading()) {
			toast(get(LL).editor.waitForAssetLoad(), {
				duration: 5000
			});
			return;
		}

		if (asset.type !== AssetType.Image && asset.hasDurationLoadError()) {
			toast.error(asset.getDurationLoadErrorMessage() || get(LL).editor.unableToAnalyzeMedia(), {
				duration: 7000
			});
			return;
		}

		if (asset.duration.isNull() && asset.type !== AssetType.Image) {
			toast.error(get(LL).editor.unableToLoadDuration(), {
				duration: 5000
			});
			return;
		}

		if (globalState.currentProject)
			void addToEditorTimeline(
				globalState.currentProject,
				[{ asset, asVideo: video, asAudio: audio }],
				event.ctrlKey || event.metaKey || (display.touchControls && atCursor)
					? globalState.getTimelineState.cursorPosition
					: undefined
			);
	}

	async function redownloadAsset() {
		const project = globalState.currentProject;
		if (!asset.sourceUrl || !project) return;
		const valid = projectTask(project);
		const target = asset;

		isRedownloading = true;
		let toastId: string | undefined;

		try {
			const downloadPath = await ProjectService.getAssetFolderForProject(project.detail.id);

			if (!valid() || asset !== target) return;
			if (asset.sourceType === SourceType.YouTube) {
				// Re-download from an online source using yt-dlp
				const type = asset.type === AssetType.Video ? 'video' : 'audio';

				toastId = toast.loading(get(LL).editor.redownloading());

				const result: string = await invoke('download_from_youtube', {
					url: asset.sourceUrl,
					type: asset.metadata.youtubeDownloadType ?? type,
					downloadPath: downloadPath,
					options: asset.metadata.youtubeDownloadOptions
				});

				if (!valid() || asset !== target) {
					if (toastId) toast.dismiss(toastId);
					return;
				}
				getProjectSession(project).history.track('redownload media', () =>
					asset.updateFilePath(result)
				);
				mediaKey++; // Force re-render of audio/video element
				toast.success(get(LL).editor.redownloadSuccessful(), { id: toastId });
			} else if (
				asset.sourceType === SourceType.Mp3Quran ||
				asset.sourceType === SourceType.QuranFoundation
			) {
				// Re-download from a Quran audio catalog source.
				const fullPath = await join(downloadPath, asset.fileName);

				toastId = toast.loading(
					asset.sourceType === SourceType.QuranFoundation
						? get(LL).editor.redownloadingFromQuranCom()
						: get(LL).editor.redownloadingFromMp3Quran()
				);

				await invoke('download_file', {
					url: asset.sourceUrl,
					path: fullPath
				});

				if (!valid() || asset !== target) {
					if (toastId) toast.dismiss(toastId);
					return;
				}
				getProjectSession(project).history.track('redownload media', () =>
					asset.updateFilePath(fullPath)
				);
				mediaKey++; // Force re-render of audio/video element
				toast.success(get(LL).editor.redownloadSuccessful(), { id: toastId });
			}
		} catch (error) {
			console.error('Re-download error:', error);
			toast.error(get(LL).editor.errorRedownloading({ error: String(error) }), {
				id: toastId,
				duration: 5000
			});
		} finally {
			isRedownloading = false;
		}
	}

	/**
	 * Confirme puis retire l'asset du projet et éventuellement du disque.
	 * @returns {Promise<void>}
	 */
	async function removeAsset(): Promise<void> {
		const project = globalState.currentProject;
		if (!project) return;
		const valid = projectTask(project);
		const target = asset;
		const result = await ModalManager.deleteConfirmationModal(
			get(LL).editor.removeAssetConfirm(),
			asset.sourceType !== SourceType.Local
		);
		if (!result.confirmed || !valid()) return;

		if (!project.content.removeAsset(target)) {
			toast.error($touchTimeline.blocked());
			return;
		}
		if (result.deleteFile) {
			try {
				await deleteMediaFile(target.filePath);
			} catch (error) {
				const errorMessage = error instanceof Error ? error.message : String(error);
				toast.error(get(LL).editor.failedToDeleteFile({ error: errorMessage }));
			}
		}
	}
</script>

<div
	class="asset group select-none"
	class:tile={grid}
	class:selected
	oncontextmenu={openContextMenu}
>
	<div class="asset-row">
		{#if display.touchControls}
			<button
				type="button"
				class="check shrink-0 size-9 material-icons-outlined"
				class:text-accent={selected}
				aria-label={$touchTimeline.selectMedia()}
				aria-pressed={selected}
				onclick={onToggleSelection}
			>
				{selected ? 'check_box' : 'check_box_outline_blank'}
			</button>
		{/if}
		<button
			class="primary"
			type="button"
			title={shortcutTitle(
				asset.fileName,
				globalState.settings?.shortcuts.MONTAGE.INSERT_ASSET.keys
			)}
			class:touch-none={selected}
			data-bin-asset={asset.id}
			draggable="false"
			onclick={handlePrimaryClick}
		>
			{#key asset.filePath + asset.mediaReloadToken}
				<span class="thumb" use:thumbnail>
					{#if asset.type === AssetType.Audio && peaks.length}
						<svg viewBox="0 0 88 40" aria-hidden="true"
							>{#each peaks as h, i (i)}<path
									d={'M' + (2 * i + 1) + ' ' + (20 - h / 2) + 'v' + h}
									stroke="#bfa6ff"
									stroke-width="1.4"
								/>{/each}</svg
						>
					{:else if cover}<img src={cover} alt="" />{:else}<Icon
							name={asset.type === AssetType.Audio
								? 'AudioLines'
								: asset.type === AssetType.Video
									? 'Video'
									: 'Image'}
						/>{/if}
				</span>
			{/key}
			<span class="min-w-0 flex-1">
				<span dir="auto" class="block truncate text-[13px] font-medium text-primary"
					>{asset.fileName}</span
				>
				<span class="mt-0.5 flex items-center gap-1 truncate text-[12px] text-thirdly">
					<Icon
						name={asset.type === AssetType.Audio
							? 'AudioLines'
							: asset.type === AssetType.Video
								? 'Video'
								: 'Image'}
						size={13}
					/>
					{asset.duration.ms ? asset.duration.getFormattedTime(false) : assetTypeLabel(asset.type)}
					{#if !asset.exists}
						<span
							class="material-icons text-sm text-red-400"
							title={get(LL).editor.fileNotFoundOnDiskLabel()}>warning</span
						>
					{/if}
				</span>
			</span>
			{#if selected && !display.touchControls}
				<span class="material-icons shrink-0 text-lg! text-accent">check_circle</span>
			{/if}
		</button>
		<div class="insert relative flex shrink-0">
			<span
				class="pointer-events-none absolute bottom-full start-1/2 z-20 mb-2 -translate-x-1/2 whitespace-nowrap rounded border border-[var(--text-on-accent)]/40 bg-[var(--accent-primary)] px-2 py-1 text-xs text-[var(--text-on-accent)] opacity-0 shadow-md transition-opacity group-hover:opacity-100 max-lg:hidden [@media(any-pointer:coarse)]:hidden"
				role="tooltip"
			>
				{get(LL).editor.addToTimeline()}
				<span
					class="absolute -bottom-1 start-1/2 h-2 w-2 -translate-x-1/2 rotate-45 border-b border-e border-[var(--text-on-accent)]/40 bg-[var(--accent-primary)]"
				></span>
			</span>
			<button
				data-tour-id="asset-timeline-actions"
				class="icon-button"
				type="button"
				aria-label={get(LL).editor.addToTimeline()}
				disabled={!asset.exists}
				aria-haspopup={asset.type !== AssetType.Audio || display.touchControls ? 'menu' : undefined}
				onclick={(event) =>
					asset.type === AssetType.Audio && !display.touchControls
						? addInTheTimelineButtonClick(false, true, event)
						: openTimelineContextMenu(event)}
			>
				<Icon name="Plus" />
			</button>
		</div>
		<button
			class="icon-button more"
			type="button"
			title={get(LL).common.actions()}
			aria-label={get(LL).common.actions()}
			aria-haspopup="menu"
			onclick={openContextMenu}
		>
			<Icon name="Ellipsis" />
		</button>
	</div>

	{#if isPreviewOpen && asset.exists}
		<div class="border-t border-color p-1.5">
			{#if asset.type === AssetType.Audio}
				{#key mediaKey}
					<audio class="h-8 w-full opacity-80" controls>
						<source
							src={`${convertFileSrc(asset.filePath)}?v=${asset.mediaReloadToken}`}
							type="audio/mp3"
						/>
						{get(LL).editor.browserNoAudioSupport()}
					</audio>
				{/key}
			{:else if asset.type === AssetType.Video}
				{#key mediaKey}
					<video
						class="h-[350px] max-lg:h-auto max-lg:max-h-[38dvh] w-full rounded-sm object-cover max-lg:object-contain"
						controls
						use:playableLocalVideo={{
							filePath: asset.filePath,
							reloadToken: asset.mediaReloadToken
						}}
					>
						<track kind="captions" />
						{get(LL).editor.browserNoVideoSupport()}
					</video>
				{/key}
			{:else}
				<img
					class="h-32 w-full rounded-sm object-contain"
					src={`${convertFileSrc(asset.filePath)}?v=${asset.mediaReloadToken}`}
					alt={asset.fileName}
				/>
			{/if}
		</div>
	{/if}
</div>

<ContextMenu bind:this={timelineContextMenu}>
	{#if display.touchControls}
		<li role="presentation">
			<label class="flex gap-2 items-center px-3 py-3 text-sm text-primary">
				<input
					type="checkbox"
					class="size-5"
					bind:checked={atCursor}
				/>{$touchTimeline.addAtCursor()}
			</label>
		</li>
	{/if}
	<li class="pointer-events-none px-2 py-1 text-xs font-medium text-thirdly" role="presentation">
		{get(LL).editor.addToTimeline()}
	</li>
	{#if asset.type === AssetType.Video}
		{#if asset.hasTimelineAudio()}<Item
				onclick={(event) => addInTheTimelineButtonClick(true, true, event)}
			>
				<div class="btn-icon">
					<span class="material-icons-outlined me-1 text-sm">video_library</span>
					{get(LL).editor.videoAndAudio()}
				</div>
			</Item>{/if}
		<Item onclick={(event) => addInTheTimelineButtonClick(true, false, event)}>
			<div class="btn-icon">
				<span class="material-icons-outlined me-1 text-sm">videocam</span>
				{get(LL).editor.videoOnly()}
			</div>
		</Item>
		{#if asset.hasTimelineAudio()}<Item
				onclick={(event) => addInTheTimelineButtonClick(false, true, event)}
			>
				<div class="btn-icon">
					<span class="material-icons-outlined me-1 text-sm">music_note</span>
					{get(LL).editor.audioOnly()}
				</div>
			</Item>{/if}
	{:else if asset.type === AssetType.Audio}
		<Item onclick={(event) => addInTheTimelineButtonClick(false, true, event)}>
			<div class="btn-icon">
				<span class="material-icons-outlined me-1 text-sm">music_note</span>
				{get(LL).editor.audioOnly()}
			</div>
		</Item>
	{:else}
		<Item onclick={(event) => addInTheTimelineButtonClick(true, false, event)}>
			<div class="btn-icon">
				<span class="material-icons-outlined me-1 text-sm">image</span>
				{!atCursor && globalState.getVideoTrack.clips.length === 0
					? get(LL).editor.setAsBackground()
					: get(LL).editor.addToTimeline()}
			</div>
		</Item>
	{/if}
	{#if !display.touchControls}
		<hr />
		<li
			class="pointer-events-none max-w-64 px-2 py-1 text-xs whitespace-normal text-thirdly"
			role="presentation"
		>
			{get(LL).editor.addAtCursorHint()}
		</li>
	{/if}
</ContextMenu>

<ContextMenu bind:this={contextMenu}>
	<Item onclick={onToggleSelection}><Icon name="Check" />{$touchTimeline.selectMedia()}</Item>
	{#if asset.exists}
		{#if capabilities.desktopFileManager}<Item onclick={() => openParentDirectory()}>
				<div class="btn-icon">
					<span class="material-icons-outlined me-1 text-sm">folder_open</span>
					{get(LL).editor.openDirectoryLabel()}
				</div>
			</Item>
		{:else if isAndroid}
			<Item onclick={shareMedia}
				><div class="btn-icon">
					<span class="material-icons-outlined me-1">share</span>{$LL.exporterMonitor.shareFile()}
				</div></Item
			>
		{/if}
		{#if asset.type !== AssetType.Image}
			<Item onclick={trimAsset}>
				<div class="btn-icon">
					<span class="material-icons-outlined me-1 text-sm">content_cut</span>
					{get(LL).editor.trimLabel()}
				</div>
			</Item>
		{/if}
	{:else}
		<Item onclick={relocateAsset}>
			<div class="btn-icon">
				<span class="material-icons-outlined me-1 text-sm">folder_open</span>
				{get(LL).editor.relocateLabel()}
			</div>
		</Item>
		{#if asset.sourceUrl && ((capabilities.youtubeDownload && asset.sourceType === SourceType.YouTube) || asset.sourceType === SourceType.Mp3Quran || asset.sourceType === SourceType.QuranFoundation)}
			<Item onclick={redownloadAsset}>
				<div class="btn-icon">
					<span class="material-icons-outlined me-1 text-sm">cloud_download</span>
					{isRedownloading ? get(LL).editor.downloadingLabel() : get(LL).editor.redownloadLabel()}
				</div>
			</Item>
		{/if}
	{/if}
	<hr />
	<Item onclick={removeAsset}>
		<div class="btn-icon danger-color">
			<span class="material-icons-outlined me-1 text-sm">delete</span>
			{get(LL).common.remove()}
		</div>
	</Item>
</ContextMenu>

<style>
	.asset {
		border-radius: 7px;
		margin: 1px 0;
		min-width: 0;
		position: relative;
	}
	.asset-row,
	.primary {
		display: flex;
		align-items: center;
		min-width: 0;
	}
	.asset-row {
		padding: 6px 3px 6px 8px;
	}
	.primary {
		text-align: start;
		gap: 11px;
		flex: 1;
		cursor: grab;
	}
	.thumb {
		width: clamp(55px, 30cqw, 76px);
		aspect-ratio: 16/9;
		display: grid;
		place-items: center;
		flex: none;
		border-radius: 5px;
		overflow: hidden;
		background: #302749;
		color: #c3afff;
	}
	.thumb img {
		height: 100%;
		width: 100%;
		object-fit: cover;
		min-height: 0;
	}
	.thumb svg {
		width: 92%;
	}
	.asset:hover {
		background: var(--bg-accent);
	}
	.selected {
		background: var(--active-surface);
		outline: 1px solid var(--accent-primary);
	}
	.asset-row .icon-button {
		width: 25px;
	}
	.insert {
		opacity: 0;
		position: absolute;
		inset-inline-end: 30px;
		background: var(--bg-secondary);
		border-radius: 5px;
	}
	.asset:is(:hover, :focus-within) .insert {
		opacity: 1;
	}
	.tile .asset-row,
	.tile .primary {
		flex-direction: column;
		align-items: stretch;
		gap: 4px;
	}
	.tile .thumb {
		width: 100%;
	}
	.tile .more,
	.tile .insert {
		position: absolute;
		inset-block-start: 6px;
		inset-inline-end: 3px;
		background: #111b;
		color: white;
	}
	.tile .insert {
		inset-inline-end: 30px;
	}
	@media (pointer: coarse), (width<64rem) {
		.check {
			position: absolute;
			inset-inline-start: 6px;
			top: 3px;
			z-index: 1;
			background: #0009;
			border-radius: 4px;
			width: 24px;
			height: 24px;
			font-size: 16px !important;
		}
		.asset-row {
			min-height: 62px;
			border-bottom: 1px solid var(--border-color);
		}
		.insert {
			opacity: 1;
			position: relative;
			inset: auto;
		}
		.asset-row .icon-button {
			width: 34px;
			color: var(--accent-primary);
		}
		.thumb {
			width: 65px;
			height: 48px;
		}
	}
</style>
