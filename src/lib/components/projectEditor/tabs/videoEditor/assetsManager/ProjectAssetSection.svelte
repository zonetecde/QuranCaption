<script lang="ts">
	import EmptySearch from '../../EmptySearch.svelte';
	import { panelContext, rememberScroll } from '../../../panelContext.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { workspaceMedia, touchTimeline } from '$lib/i18n/touchTimeline';
	import { deleteMediaFile } from '$lib/platform/mediaRemoval';
	import { addToEditorTimeline } from './insertMedia';
	import { importAsset } from './importAsset';
	import { display } from '$lib/runes/display.svelte';
	import { capabilities, isMobile } from '$lib/platform/capabilities';
	import { materializeSelectedFile } from '$lib/platform/files';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onMount } from 'svelte';
	import AssetViewer from './AssetViewer.svelte';
	import { getCurrentWebview } from '@tauri-apps/api/webview';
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

	let bin: HTMLDivElement;
	let dropping = $state(false);
	let {
		openSource,
		tray = false
	}: { openSource: (source: 'project' | 'recitation' | 'stock' | 'link') => void; tray?: boolean } =
		$props();
	let menu: ReturnType<typeof ContextMenu>;
	const context = $derived(panelContext(globalState.currentProject!, 'project-media'));
	let searching = $state(false);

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
				asset.fileName.toLocaleLowerCase().includes(context.query.trim().toLocaleLowerCase())
		)
	);

	let selectedTimelineContextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	const selected = $derived(new Set(context.selected));
	const matching = $derived(filtered.filter((a) => selected.has(a.id)).length);
	const allMatching = $derived(filtered.length > 0 && matching === filtered.length);
	const outside = $derived(selected.size - matching);
	const resultAction = $derived(
		filtered.length === assets.length
			? allMatching
				? $LL.common.deselectAll()
				: $LL.common.selectAll()
			: (allMatching ? $LL.common.deselectResults() : $LL.common.selectResults()) +
					' ' +
					filtered.length
	);
	/** @returns {void} Ajoute ou retire uniquement les médias correspondant au filtre. */
	function toggleResults(): void {
		const visible = new Set(filtered.map((a) => a.id));
		context.selected = allMatching
			? context.selected.filter((id) => !visible.has(id))
			: [...new Set([...context.selected, ...visible])];
	}

	let selectedAssets = $derived(
		globalState.currentProject!.content.assets.filter((asset) => selected.has(asset.id))
	);
	const available = $derived(selectedAssets.filter((asset) => asset.exists));
	let adding = $state(false);
	let areAllAssetsSelected = $derived(
		globalState.currentProject!.content.assets.length > 0 && selectedAssets.length === assets.length
	);
	let hasVideoCompatibleSelection = $derived(
		available.some((asset) => asset.type !== AssetType.Audio)
	);
	let hasAudioCompatibleSelection = $derived(
		available.some((asset) => asset.type !== AssetType.Image)
	);
	let emptyCopy = $derived(
		$LL.editor as unknown as {
			mediaEmptyTitle: () => string;
			mediaEmptyDescription: () => string;
			addRecitation: () => string;
			removeSelectedAssetsConfirm: (args: { count: number }) => string;
		}
	);

	onMount(() => {
		if (!capabilities.fileDrop) return;
		const stop = getCurrentWebview().onDragDropEvent(({ payload }) => {
			const project = globalState.currentProject;
			if (
				!project ||
				!bin?.isConnected ||
				globalState.uiState.isSettingsOpen ||
				payload.type === 'leave'
			) {
				dropping = false;
				return;
			}
			const { x, y } = payload.position.toLogical(window.devicePixelRatio);
			const inside = bin.contains(document.elementFromPoint(x, y));
			dropping = inside && payload.type !== 'drop';
			if (inside && payload.type === 'drop')
				for (const file of payload.paths) importAsset(project.content, file);
		});
		return () => void stop.then((off) => off());
	});

	$effect(() => {
		const assetIds = new Set(globalState.currentProject!.content.assets.map((asset) => asset.id));
		const validSelection = context.selected.filter((id) => assetIds.has(id));
		if (validSelection.length !== context.selected.length) context.selected = validSelection;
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
		context.selected = context.selected.includes(assetId)
			? context.selected.filter((id) => id !== assetId)
			: [...context.selected, assetId];
	}

	/**
	 * Sélectionne tous les assets ou vide la sélection courante.
	 * @returns {void}
	 */
	function toggleAllAssets(): void {
		context.selected = areAllAssetsSelected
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
			context.selected = [];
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
		if (!project || adding) return;
		const valid = projectTask(project);
		adding = true;
		try {
			const items = [];
			for (const asset of [...available]) {
				const asVideo = video && asset.type !== AssetType.Audio;
				const asAudio = audio && asset.type !== AssetType.Image;
				if ((asVideo || asAudio) && (await isAssetReady(asset)))
					items.push({ asset, asVideo, asAudio });
			}
			if (
				!valid() ||
				!items.length ||
				items.some(({ asset }) => !project.content.assets.includes(asset))
			)
				return;
			await addToEditorTimeline(project, items);
		} finally {
			adding = false;
		}
	}
</script>

<div class="bin" class:tray bind:this={bin}>
	{#if dropping}
		<div
			class="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-(--accent-primary) bg-secondary p-3 text-center"
		>
			<span class="text-accent-primary"><Icon name="Upload" size={26} /></span>
			<strong>{$LL.editor.dropFilesHere()}</strong>
		</div>
	{/if}
	{#if tray && !selectedAssets.length}
		<header class="sources">
			<button
				class="device"
				aria-label={$workspaceMedia.fromDevice()}
				onclick={addAssetButtonClick}
			>
				<Icon name="Plus" /><span>{$workspaceMedia.files()}</span>
			</button>
			{#if !speech}
				<button title={$workspaceMedia.recitation()} onclick={() => openSource('recitation')}>
					<Icon name="Mic" /><span>{$workspaceMedia.shortRecitation()}</span>
				</button>
			{/if}
			<button title={$LL.editor.stockMedia()} onclick={() => openSource('stock')}>
				<Icon name="Images" /><span>{$workspaceMedia.stock()}</span>
			</button>
			<button aria-label={$workspaceMedia.search()} onclick={() => openSource('project')}>
				<Icon name="Search" />
			</button>
		</header>
	{:else if !display.compact}
		<header>
			<span class="text-accent"><Icon name="FolderOpen" size={18} /></span>
			<strong class="truncate">{$workspaceMedia.project()}</strong>
			<small
				>{filtered.length === assets.length
					? assets.length
					: filtered.length + ' / ' + assets.length}</small
			>
			<button
				class="icon-button ms-auto"
				aria-label={$workspaceMedia.search()}
				aria-expanded={searching || !!context.query}
				onclick={() => {
					searching = !searching && !context.query;
					context.query = '';
				}}><Icon name="Search" /></button
			>
			<button
				class="icon-button"
				aria-label={$workspaceMedia.layout()}
				aria-pressed={context.grid}
				onclick={() => (context.grid = !context.grid)}
				><Icon name={context.grid ? 'List' : 'LayoutGrid'} /></button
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
	{#if !tray && (searching || context.query || display.compact)}
		<div class="flex items-center mt-3 gap-1">
			<input
				type="search"
				class="min-w-0 flex-1"
				bind:value={context.query}
				aria-label={$workspaceMedia.search()}
				placeholder={$workspaceMedia.search()}
			/>
			{#if display.compact || speech || filtered.length !== assets.length}<button
					class="icon-button"
					aria-label={resultAction}
					title={resultAction}
					aria-pressed={allMatching ? true : matching ? 'mixed' : false}
					disabled={!filtered.length}
					onclick={toggleResults}><span class="material-icons-outlined">checklist</span></button
				>{/if}
		</div>
	{/if}
	<nav use:choiceKeys data-sheet-tabs hidden={tray}>
		{#each filters as [type, label] (type)}<button
				aria-pressed={type === preferences.assetFilter}
				onclick={() => (preferences.assetFilter = type)}>{label}</button
			>{/each}
	</nav>
	<div class="files" use:rememberScroll={context} class:tiles={context.grid && filtered.length > 0}>
		{#each filtered as asset (asset.id)}
			<AssetViewer
				{asset}
				grid={context.grid}
				selected={selected.has(asset.id)}
				onSelect={() => (context.selected = [asset.id])}
				onToggleSelection={() => toggleAssetSelection(asset.id)}
			/>
		{:else}
			{#if !assets.length && tray}
				<p class="flex h-full items-center justify-center text-sm text-secondary">
					{speech ? $LL.editor.supportMediaTypes() : emptyCopy.mediaEmptyTitle()}
				</p>
			{:else if !assets.length}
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
						{#if isMobile && display.compact}
							<button
								class="flex min-h-10 items-center gap-1 text-sm font-semibold text-accent"
								onclick={addAssetButtonClick}
							>
								{$LL.editor.selectFromDevice()}
								<span class="rtl:rotate-180"><Icon name="ChevronRight" size={16} /></span>
							</button>
						{/if}
					{/if}
				</div>
			{:else}<EmptySearch
					filters
					clear={() => {
						context.query = '';
						preferences.assetFilter = '';
					}}
				/>{/if}
		{/each}
		{#if isMobile && display.compact && filtered.length && !tray}
			<p
				class="col-span-full flex items-center justify-center gap-2 px-3 py-3 text-xs text-thirdly"
			>
				<span class="material-icons-outlined text-[16px]!" aria-hidden="true">touch_app</span>
				{$workspaceMedia.dragToTimelineHint()}
			</p>
		{/if}
	</div>
	{#if display.compact && !tray}<button class="device" onclick={addAssetButtonClick}
			><Icon name="Plus" />{$workspaceMedia.fromDevice()}</button
		>{/if}
	{#if outside || (matching && allMatching && !areAllAssetsSelected)}
		<div class="flex flex-wrap gap-2 px-2 py-1 text-xs items-center" role="status">
			{#if outside}<span>{$LL.common.outsideSelection()} {outside}</span>{/if}
			{#if !areAllAssetsSelected}<button class="text-accent-primary" onclick={toggleAllAssets}
					>{$workspaceMedia.projectFiles()} ({assets.length})</button
				>{/if}
		</div>{/if}
	{#if selectedAssets.length}
		{#if available.length !== selectedAssets.length}<p
				role="status"
				class="text-xs text-secondary py-1"
			>
				{$LL.editor.fileNotFoundOnDiskLabel()}
				{selectedAssets.length - available.length}
			</p>{/if}
		<div class="flex shrink-0 items-center gap-1 border-t border-color py-2">
			<button
				class="btn flex items-center min-w-0 flex-1 gap-1 text-xs p-2"
				disabled={!available.length || adding}
				aria-busy={adding}
				aria-label={$LL.editor.addToTimeline() + ' ' + available.length}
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
				onclick={() => (context.selected = [])}><Icon name="X" /></button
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
	.sources {
		height: 54px;
		gap: 6px;
	}
	.sources button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-width: 0;
		height: 42px;
		padding: 0 9px;
		border-radius: 9px;
		font-size: 13px;
		font-weight: 600;
	}
	.sources button:not(.device) {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.sources button:not(:last-child) {
		flex: 1 1 auto;
	}
	.sources button:last-child {
		width: 42px;
		flex: none;
	}
	.sources span {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	@container (width < 380px) {
		.sources button {
			font-size: 12px;
			padding-inline: 5px;
			gap: 3px;
		}
	}
	nav[hidden] {
		display: none;
	}
	.bin {
		position: relative;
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
		margin-inline-start: -8px;
		padding: 3px 0 10px;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		align-content: start;
	}
	@media (any-pointer: coarse) {
		nav {
			min-height: 50px;
		}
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
			height: 44px;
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
