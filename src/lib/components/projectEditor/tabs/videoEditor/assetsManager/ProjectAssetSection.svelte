<script lang="ts">
	import { workspaceMedia, touchTimeline } from '$lib/i18n/touchTimeline';
	import { deleteMediaFile } from '$lib/platform/mediaRemoval';
	import { addToEditorTimeline } from './insertMedia';
	import { importAsset } from './importAsset';
	import { display } from '$lib/runes/display.svelte';
	import { capabilities, isMobile } from '$lib/platform/capabilities';
	import { materializeSelectedFile } from '$lib/platform/files';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { mount, onDestroy, onMount } from 'svelte';
	import AssetViewer from './AssetViewer.svelte';
	import { getCurrentWebview } from '@tauri-apps/api/webview';
	import DropOverlay from './DropOverlay.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { open } from '@tauri-apps/plugin-dialog';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import { AssetType, SourceType } from '$lib/classes/enums';
	import { Asset } from '$lib/classes/media/Asset.svelte';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { projectTask } from '$lib/services/providers/projectTask';
	import toast from 'svelte-5-french-toast';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';

	let unlisten: () => void;
	let { openSource }: { openSource: (source: 'recitation' | 'link') => void } = $props();
	let menu: ReturnType<typeof ContextMenu>;
	let query = $state('');
	let searching = $state(false);
	let grid = $state(false);
	const preferences = $derived(globalState.currentProject!.projectEditorState);
	const speech = $derived(globalState.currentProject?.kind === 'speech');
	const assets = $derived(globalState.currentProject!.content.assets);
	const filters = $derived([
		['', $LL.common.all()],
		[AssetType.Video, $LL.editor.videos()],
		[AssetType.Audio, $LL.status.audio()],
		[AssetType.Image, $LL.editor.images()]
	]);
	const filtered = $derived(
		assets.filter(
			(asset) =>
				(!preferences.assetFilter || asset.type === preferences.assetFilter) &&
				asset.fileName.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
		)
	);

	let selectedTimelineContextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let selectedAssetIds: number[] = $state([]);

	let selectedAssets = $derived(
		globalState.currentProject!.content.assets.filter((asset) =>
			selectedAssetIds.includes(asset.id)
		)
	);
	let areAllAssetsSelected = $derived(
		globalState.currentProject!.content.assets.length > 0 &&
			selectedAssetIds.length === globalState.currentProject!.content.assets.length
	);
	let hasVideoCompatibleSelection = $derived(
		selectedAssets.some((asset) => asset.type !== AssetType.Audio)
	);
	let hasAudioCompatibleSelection = $derived(
		selectedAssets.some((asset) => asset.type !== AssetType.Image)
	);
	let emptyCopy = $derived(
		$LL.editor as unknown as {
			mediaEmptyTitle: () => string;
			mediaEmptyDescription: () => string;
			addRecitation: () => string;
			removeSelectedAssetsConfirm: (args: { count: number }) => string;
		}
	);

	onMount(async () => {
		if (!capabilities.fileDrop) return;
		unlisten = await getCurrentWebview().onDragDropEvent((event) => {
			if (globalState.uiState.isSettingsOpen) return;
			if (event.payload.type === 'over') {
				if (!globalState.currentProject!.projectEditorState.showDropScreen)
					globalState.currentProject!.projectEditorState.showDropScreen = true;
			} else if (event.payload.type === 'drop') {
				if (globalState.currentProject!.projectEditorState.showDropScreen) {
					globalState.currentProject!.projectEditorState.showDropScreen = false;
					// Ajoute le(s) fichier(s) au projet
					for (const file of event.payload.paths) {
						if (globalState.currentProject) importAsset(globalState.currentProject.content, file);
					}
				}
			} else {
				if (globalState.currentProject!.projectEditorState.showDropScreen)
					globalState.currentProject!.projectEditorState.showDropScreen = false;
			}
		});
	});

	$effect(() => {
		if (globalState.currentProject!.projectEditorState.showDropScreen) {
			const container = document.createElement('div');
			container.id = 'drop-overlay-container';
			document.body.appendChild(container);

			// Monter le composant Svelte 5
			mount(DropOverlay, {
				target: container
			});

			return () => {
				container.remove();
			};
		}
	});

	$effect(() => {
		const assetIds = new Set(globalState.currentProject!.content.assets.map((asset) => asset.id));
		const validSelection = selectedAssetIds.filter((id) => assetIds.has(id));
		if (validSelection.length !== selectedAssetIds.length) selectedAssetIds = validSelection;
	});

	onDestroy(() => {
		if (unlisten) unlisten();
	});

	async function addAssetButtonClick() {
		// Open a dialog
		const project = globalState.currentProject;
		if (!project) return;
		const files = await open({
			multiple: true,
			directory: false
		});

		if (!files) return;

		for (let i = 0; i < files.length; i++) {
			const element = await materializeSelectedFile(files[i], project.detail.id);
			if (globalState.currentProject !== project) return;
			importAsset(project.content, element);
		}
	}

	/**
	 * Ajoute ou retire un asset de la sélection multiple.
	 * @param {number} assetId Identifiant de l'asset à basculer.
	 * @returns {void}
	 */
	function toggleAssetSelection(assetId: number): void {
		selectedAssetIds = selectedAssetIds.includes(assetId)
			? selectedAssetIds.filter((id) => id !== assetId)
			: [...selectedAssetIds, assetId];
	}

	/**
	 * Sélectionne tous les assets ou vide la sélection courante.
	 * @returns {void}
	 */
	function toggleAllAssets(): void {
		selectedAssetIds = areAllAssetsSelected
			? []
			: globalState.currentProject!.content.assets.map((asset) => asset.id);
	}

	/**
	 * Confirme puis retire du projet tous les assets sélectionnés.
	 * @returns {Promise<void>}
	 */
	async function removeSelectedAssets(): Promise<void> {
		const project = globalState.currentProject;
		if (!project) return;
		const valid = projectTask(project);
		const assets = [...selectedAssets];
		const result = await ModalManager.deleteConfirmationModal(
			emptyCopy.removeSelectedAssetsConfirm({ count: assets.length }),
			assets.some((asset) => asset.sourceType !== SourceType.Local)
		);
		if (!result.confirmed || !valid()) return;

		const { history } = getProjectSession(project);
		history.begin('remove selected assets');
		try {
			for (const asset of assets) {
				if (!project.content.removeAsset(asset)) {
					history.cancel();
					toast.error(get(touchTimeline).blocked());
					return;
				}
			}
			history.commit();
			selectedAssetIds = [];
		} catch (error) {
			history.cancel();
			throw error;
		}

		if (result.deleteFile) {
			for (const asset of assets.filter((asset) => asset.sourceType !== SourceType.Local)) {
				try {
					await deleteMediaFile(asset.filePath);
				} catch (error) {
					const errorMessage = error instanceof Error ? error.message : String(error);
					toast.error(get(LL).editor.failedToDeleteFile({ error: errorMessage }));
				}
			}
		}
	}

	/**
	 * Ouvre ou ferme les modes d'ajout à la timeline pour la sélection courante.
	 * @param {MouseEvent} event Événement utilisé pour positionner le menu.
	 * @returns {void}
	 */
	function openSelectedTimelineContextMenu(event: MouseEvent): void {
		event.preventDefault();
		event.stopPropagation();
		selectedTimelineContextMenu?.show(event);
	}

	/**
	 * Vérifie qu'un asset média peut être ajouté à la timeline.
	 * @param {Asset} asset Asset à contrôler.
	 * @returns {Promise<boolean>} Vrai si l'asset est prêt pour l'ajout.
	 */
	async function isAssetReady(asset: Asset): Promise<boolean> {
		if (!asset.exists) return false;
		if (asset.type === AssetType.Image) return true;

		await asset.ensureDurationLoaded();
		if (asset.hasDurationLoadError()) {
			toast.error(asset.getDurationLoadErrorMessage() || get(LL).editor.unableToAnalyzeMedia());
			return false;
		}
		if (asset.duration.isNull()) {
			toast.error(get(LL).editor.unableToLoadDuration());
			return false;
		}
		return true;
	}

	/**
	 * Ajoute les assets sélectionnés dans les pistes compatibles avec le mode demandé.
	 * @param {boolean} video Ajouter les flux vidéo compatibles.
	 * @param {boolean} audio Ajouter les flux audio compatibles.
	 * @returns {Promise<void>}
	 */
	async function addSelectedAssets(video: boolean, audio: boolean): Promise<void> {
		const project = globalState.currentProject;
		if (!project) return;
		const items = [];
		for (const asset of [...selectedAssets]) {
			const asVideo = video && asset.type !== AssetType.Audio;
			const asAudio = audio && asset.type !== AssetType.Image;
			if ((asVideo || asAudio) && (await isAssetReady(asset)))
				items.push({ asset, asVideo, asAudio });
		}
		if (items.some(({ asset }) => !project.content.assets.includes(asset))) return;
		await addToEditorTimeline(project, items);
	}
</script>

<div class="bin">
	{#if !display.compact}
		<header>
			<span class="text-accent"><Icon name="FolderOpen" size={18} /></span>
			<strong class="truncate">{$workspaceMedia.project()}</strong>
			<small>{assets.length}</small>
			<button
				class="icon-button ms-auto"
				aria-label={$workspaceMedia.search()}
				aria-pressed={searching}
				onclick={() => {
					searching = !searching;
					query = '';
				}}><Icon name="Search" /></button
			>
			<button
				class="icon-button"
				aria-label={$workspaceMedia.layout()}
				aria-pressed={grid}
				onclick={() => (grid = !grid)}><Icon name={grid ? 'List' : 'LayoutGrid'} /></button
			>
		</header>
		<div class="import">
			<button class="grow" onclick={addAssetButtonClick}
				><Icon name="Plus" />{$LL.batch.importMedia()}</button
			>
			<button
				aria-haspopup="menu"
				aria-label={$LL.common.actions()}
				onclick={(event) => menu.show(event)}><Icon name="ChevronDown" size={15} /></button
			>
		</div>
	{/if}
	{#if searching || display.compact}
		<div class="flex items-center mt-3 gap-1">
			<input
				type="search"
				class="min-w-0 flex-1"
				bind:value={query}
				placeholder={$workspaceMedia.search()}
			/>
			{#if display.compact || speech}<button
					class="icon-button"
					title={$LL.common.selectAll()}
					onclick={toggleAllAssets}><span class="material-icons-outlined">checklist</span></button
				>{/if}
		</div>
	{/if}
	<nav>
		{#each filters as [type, label] (type)}<button
				aria-pressed={type === preferences.assetFilter}
				onclick={() => (preferences.assetFilter = type)}>{label}</button
			>{/each}
	</nav>
	<div class="files" class:tiles={grid && filtered.length > 0}>
		{#each filtered as asset (asset.id)}
			<AssetViewer
				{asset}
				{grid}
				selected={selectedAssetIds.includes(asset.id)}
				onSelect={() => (selectedAssetIds = [asset.id])}
				onToggleSelection={() => toggleAssetSelection(asset.id)}
			/>
		{:else}
			{#if !assets.length}
				<div class="media-empty-preferences">
					<span class="media-empty-icon material-icons-outlined">graphic_eq</span>
					<p class="text-sm font-semibold text-primary">
						{speech ? $LL.editor.dropFilesHere() : emptyCopy.mediaEmptyTitle()}
					</p>
					<p class="text-xs leading-relaxed text-thirdly">
						{speech ? $LL.editor.supportMediaTypes() : emptyCopy.mediaEmptyDescription()}
					</p>
					{#if !speech}
						<button class="text-accent text-sm" onclick={() => openSource('recitation')}>
							{#if isMobile && display.compact}
								<span class="flex min-h-10 items-center gap-1 font-semibold">
									{$LL.editor.selectRecitation()}
									<span class="rtl:rotate-180"><Icon name="ChevronRight" size={16} /></span>
								</span>
							{:else}
								{emptyCopy.addRecitation()}
							{/if}
						</button>
					{/if}
				</div>
			{:else}<p class="text-center text-sm text-thirdly p-4">
					{$LL.editor.noStockMediaResults()}
				</p>{/if}
		{/each}
		{#if isMobile && display.compact && filtered.length}
			<p
				class="col-span-full flex items-center justify-center gap-2 px-3 py-3 text-xs text-thirdly"
			>
				<span class="material-icons-outlined text-[16px]!" aria-hidden="true">touch_app</span>
				{$workspaceMedia.dragToTimelineHint()}
			</p>
		{/if}
	</div>
	{#if display.compact}<button class="device" onclick={addAssetButtonClick}
			><Icon name="Plus" />{$workspaceMedia.fromDevice()}</button
		>{/if}
	{#if selectedAssets.length}
		<div class="flex shrink-0 items-center gap-1 border-t border-color py-2">
			<button
				class="btn flex items-center min-w-0 flex-1 gap-1 text-xs p-2"
				title={$LL.editor.addToTimeline()}
				onclick={openSelectedTimelineContextMenu}
				><span class="material-icons-outlined">add_to_queue</span><span class="truncate"
					>{$LL.editor.selectedCount({ count: selectedAssets.length })}</span
				></button
			>
			<button class="icon-button" title={$LL.editor.deleteSelected()} onclick={removeSelectedAssets}
				><Icon name="Trash2" /></button
			>
			<button
				class="icon-button"
				title={$LL.editor.clearSelection()}
				onclick={() => (selectedAssetIds = [])}><Icon name="X" /></button
			>
		</div>
	{/if}
</div>
<ContextMenu bind:this={menu}>
	<Item onclick={addAssetButtonClick}><Icon name="FolderOpen" />{$workspaceMedia.files()}</Item>
	{#if !speech}<Item onclick={() => openSource('recitation')}
			><Icon name="Mic" />{$workspaceMedia.recitation()}</Item
		>{/if}
	{#if capabilities.youtubeDownload}<Item onclick={() => openSource('link')}
			><Icon name="Link2" />{$workspaceMedia.link()}</Item
		>{/if}
	{#if !speech}
		<hr />
		<Item onclick={toggleAllAssets} disabled={!assets.length}
			><Icon name="Check" />{areAllAssetsSelected
				? $LL.common.deselectAll()
				: $workspaceMedia.projectFiles()}</Item
		>{/if}
</ContextMenu>
<ContextMenu bind:this={selectedTimelineContextMenu}>
	<li class="pointer-events-none px-2 py-1 text-xs font-medium text-thirdly" role="presentation">
		{get(LL).editor.addToTimeline()}
	</li>
	<Item onclick={() => addSelectedAssets(true, true)}>
		<div class="btn-icon">
			<span class="material-icons-outlined me-1 text-sm">video_library</span>
			{get(LL).editor.videoAndAudio()}
		</div>
	</Item>
	{#if hasVideoCompatibleSelection}
		<Item onclick={() => addSelectedAssets(true, false)}>
			<div class="btn-icon">
				<span class="material-icons-outlined me-1 text-sm">videocam</span>
				{get(LL).editor.videoOnly()}
			</div>
		</Item>
	{/if}
	{#if hasAudioCompatibleSelection}
		<Item onclick={() => addSelectedAssets(false, true)}>
			<div class="btn-icon">
				<span class="material-icons-outlined me-1 text-sm">music_note</span>
				{get(LL).editor.audioOnly()}
			</div>
		</Item>
	{/if}
</ContextMenu>

<style>
	.bin {
		min-height: 0;
		display: flex;
		height: 100%;
		flex-direction: column;
		padding: 0 var(--panel-pad);
		container-type: inline-size;
	}
	header,
	nav,
	.import,
	.import button,
	.device {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-shrink: 0;
	}
	header {
		height: var(--panel-header);
		font-size: 15px;
		letter-spacing: -0.35px;
	}
	header .icon-button {
		width: 24px;
	}
	@container (width<235px) {
		header {
			font-size: 13px;
			gap: 4px;
		}
		header .icon-button {
			width: 20px;
		}
	}
	small {
		border-radius: 5px;
		background: var(--bg-accent);
		padding: 1px 6px;
		font-size: 12px;
		color: var(--text-thirdly);
	}
	.import {
		height: 36px;
		border-radius: 7px;
		overflow: hidden;
		border: 1px solid #315785;
		background: #1a3352;
		gap: 0;
	}
	.import button {
		height: 100%;
		justify-content: center;
		color: #83c1ff;
		font-weight: 500;
	}
	.import button:last-child {
		width: 35px;
		border-inline-start: 1px solid #315785;
	}
	.import button:hover {
		background: #244366;
	}
	nav {
		gap: clamp(7px, 6cqw, 17px);
		margin: 6px 0 4px;
		height: 38px;
		border-bottom: 1px solid var(--border-color);
		overflow-x: auto;
		scrollbar-width: none;
	}
	nav button {
		height: 100%;
		font-size: 13px;
		color: var(--text-thirdly);
		border-bottom: 2px solid transparent;
	}
	nav button[aria-pressed='true'] {
		color: var(--accent-primary);
		border-color: currentColor;
	}
	nav button:hover {
		color: var(--accent-primary);
	}
	.files {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overflow-x: hidden;
		overscroll-behavior: contain;
		margin-inline: -8px;
		padding: 3px 0 10px;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		align-content: start;
	}
	@media (width<64rem) {
		nav {
			border: 0;
			border-radius: 10px;
			padding: 3px;
			background: var(--bg-primary);
			gap: 0;
			margin: 12px 0 6px;
		}
		nav button {
			flex: 1;
			border: 0;
			border-radius: 7px;
			font-size: 12px;
			color: var(--text-secondary);
		}
		nav button[aria-pressed='true'] {
			background: var(--bg-accent);
			color: var(--text-primary);
		}
		.device {
			background: var(--accent-primary);
			color: var(--text-on-accent);
			font-weight: 650;
			font-size: 13px;
			border-radius: 10px;
			height: 40px;
			justify-content: center;
			margin: 9px 0;
		}
	}

	.media-empty-preferences {
		display: flex;
		min-height: 12rem;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;

		border-radius: 0.75rem;
		padding: 1rem;
		background: transparent;
		text-align: center;
	}

	.media-empty-icon {
		display: flex;
		height: 3rem;
		width: 3rem;
		align-items: center;
		justify-content: center;
		border-radius: 0.9rem;
		background: color-mix(in srgb, var(--accent-primary) 14%, var(--bg-primary));
		color: var(--accent-primary);
	}
</style>
