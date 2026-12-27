<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import Select from '$lib/components/shared/Select.svelte';
	import { deleteMediaFile } from '$lib/platform/mediaRemoval';
	import { addToEditorTimeline } from './insertMedia';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { capabilities, isAndroid } from '$lib/platform/capabilities';
	import { display } from '$lib/runes/display.svelte';
	import { touchTimeline, workspaceMedia } from '$lib/i18n/touchTimeline';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { openPath } from '@tauri-apps/plugin-opener';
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
		onSelect,
		onToggleSelection
	}: {
		asset: Asset;
		grid?: boolean;
		selected?: boolean;
		onSelect: () => void;
		onToggleSelection: () => void;
	} = $props();

	let contextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let timelineContextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let isRedownloading = $state(false);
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

	let streams = $state('both');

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
		streams = 'both';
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
	 * Ajoute les flux choisis à la position demandée.
	 * @param {boolean} atCursor Insérer au curseur plutôt qu’en fin de piste.
	 * @returns {void}
	 */
	function addInTheTimelineButtonClick(atCursor: boolean): void {
		const video = asset.type !== AssetType.Audio && streams !== 'audio';
		const audio = asset.type !== AssetType.Image && streams !== 'video';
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
				atCursor ? globalState.getTimelineState.cursorPosition : undefined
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
				toast.success(get(LL).editor.redownloadSuccessful(), { id: toastId });
			}
		} catch (error) {
			AnalyticsService.diagnose('media_download', 'download', error);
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
			class:touch-none={selected && !display.compact}
			data-bin-asset={asset.id}
			draggable="false"
			aria-pressed={selected}
			onclick={(event) => (event.ctrlKey || event.metaKey ? onToggleSelection() : onSelect())}
		>
			{#key asset.filePath + asset.mediaReloadToken}
				<span class="thumb relative" use:thumbnail>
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
					{#if asset.type === AssetType.Audio && asset.metadata.recitationSubtitles}
						<span
							class="absolute bottom-0.5 right-0.5 rounded bg-black/80 p-0.5 text-white"
							title={$LL.editor.quaModeAudioSegments()}><Icon name="Subtitles" size={14} /></span
						>
					{/if}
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
			<button
				class="icon-button"
				type="button"
				aria-label={get(LL).editor.addToTimeline()}
				disabled={!asset.exists}
				title={$LL.editor.addToTimeline()}
				aria-haspopup="menu"
				onclick={openTimelineContextMenu}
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
</div>

<ContextMenu bind:this={timelineContextMenu}>
	{#if asset.type === AssetType.Video && asset.hasTimelineAudio()}
		<li role="presentation" class="p-2">
			<Select
				inMenu
				label={$LL.editor.addToTimeline()}
				class="w-full"
				bind:value={streams}
				options={[
					{ value: 'both', label: $LL.editor.videoAndAudio() },
					{ value: 'video', label: $LL.editor.videoOnly() },
					{ value: 'audio', label: $LL.editor.audioOnly() }
				] as const}
			/>
		</li>
	{/if}
	<Item onclick={() => addInTheTimelineButtonClick(false)}
		><span class="material-icons-outlined me-2">playlist_add</span>{$workspaceMedia.append()}</Item
	>
	<Item onclick={() => addInTheTimelineButtonClick(true)}
		><span class="material-icons-outlined me-2">my_location</span
		>{$touchTimeline.addAtCursor()}</Item
	>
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
		padding: 6px 3px;
		padding-inline-start: 8px;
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
	.asset:hover:not(.selected) {
		background: var(--bg-accent);
	}
	.selected {
		background: var(--active-surface);
		outline: 1px solid var(--accent-primary);
		outline-offset: -1px;
	}
	.primary:focus-visible {
		outline: none;
	}
	.asset:has(.primary:focus-visible):not(:global(.pointer-space *)) {
		outline: 2px solid var(--accent-primary);
		outline-offset: -2px;
	}
	.asset-row .icon-button {
		width: 25px;
	}
	.insert {
		opacity: 0;
		margin-inline-start: 4px;
		background: var(--bg-secondary);
		border-radius: 5px;
	}
	.asset:is(:hover, :focus-within) .insert {
		opacity: 1;
	}
	.insert .icon-button:is(:hover, :focus-visible) {
		background: var(--accent-primary);
		color: var(--bg-primary);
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
		margin-inline-start: 0;
		inset-inline-end: 30px;
	}
	@media (any-pointer: coarse), (width<64rem) {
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
			margin-inline-start: 0;
			position: relative;
			inset: auto;
		}
		.asset-row .icon-button {
			min-width: 40px;
			min-height: 44px;
			color: var(--accent-primary);
		}
		.tile .insert {
			inset-inline-end: 46px;
		}
		.thumb {
			width: 65px;
			height: 48px;
		}
	}
</style>
