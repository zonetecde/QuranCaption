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
		selected = false,
		onToggleSelection
	}: {
		asset: Asset;
		selected?: boolean;
		onToggleSelection: () => void;
	} = $props();

	let contextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let timelineContextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let isPreviewOpen = $state(false);
	let isRedownloading = $state(false);
	let mediaKey = $state(0);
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
		if (event.ctrlKey || event.metaKey) {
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
	class={`group select-none rounded-md border bg-secondary transition-colors ${
		selected
			? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 shadow-[0_0_0_1px_var(--accent-primary)]'
			: 'border-color hover:border-[var(--accent-primary)]/50 hover:bg-black/10'
	}`}
	oncontextmenu={openContextMenu}
>
	<div class="flex min-w-0 items-center gap-1 p-1.5">
		{#if display.touchControls}
			<button
				type="button"
				class="shrink-0 size-9 material-icons-outlined"
				class:text-accent={selected}
				aria-label={$touchTimeline.selectMedia()}
				aria-pressed={selected}
				onclick={onToggleSelection}
			>
				{selected ? 'check_box' : 'check_box_outline_blank'}
			</button>
		{/if}
		<button
			class="flex min-w-0 flex-1 items-center gap-2 rounded-sm px-1.5 py-1 text-start outline-none transition-colors hover:bg-white/5 focus-visible:ring-1 focus-visible:ring-[var(--accent-primary)]"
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
			<span
				class="hidden lg:flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-black/20"
			>
				<span class="material-icons text-lg! text-thirdly">
					{asset.type === AssetType.Video
						? 'video_library'
						: asset.type === AssetType.Audio
							? 'music_note'
							: 'image'}
				</span>
			</span>
			<span class="min-w-0 flex-1">
				<span class="block truncate text-sm font-medium text-primary">{asset.fileName}</span>
				<span class="mt-0.5 flex items-center gap-1 truncate text-[11px] text-thirdly">
					{assetTypeLabel(asset.type)}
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
		<div class="relative flex shrink-0">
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
				class="btn-accent flex max-lg:size-10 h-8 w-8 items-center justify-center rounded-md outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-40"
				type="button"
				aria-label={get(LL).editor.addToTimeline()}
				disabled={!asset.exists}
				aria-haspopup={asset.type !== AssetType.Audio || display.touchControls ? 'menu' : undefined}
				onclick={(event) =>
					asset.type === AssetType.Audio && !display.touchControls
						? addInTheTimelineButtonClick(false, true, event)
						: openTimelineContextMenu(event)}
			>
				<span class="material-icons text-lg!">add_to_queue</span>
			</button>
		</div>
		<button
			class="btn flex max-lg:size-10 h-8 w-8 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent-primary)]"
			type="button"
			title={get(LL).common.actions()}
			aria-label={get(LL).common.actions()}
			aria-haspopup="menu"
			onclick={openContextMenu}
		>
			<span class="material-icons text-lg!">more_horiz</span>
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
