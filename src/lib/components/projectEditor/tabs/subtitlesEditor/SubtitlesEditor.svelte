<script lang="ts">
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import PanelRails from '../../PanelRails.svelte';
	import { workspaceWidths } from '$lib/constants/projectEditor';
	import TimelineRow from '../../TimelineRow.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import { display } from '$lib/runes/display.svelte';
	import { capabilities, isAndroid } from '$lib/platform/capabilities';
	import { getCurrentWebview } from '@tauri-apps/api/webview';
	import { readTextFile } from '@tauri-apps/plugin-fs';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { mount, onDestroy, onMount } from 'svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../../ResizableDivider.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import DropOverlay from '../videoEditor/assetsManager/DropOverlay.svelte';
	import SubtitlesEditorSettings from './SubtitlesEditorSettings.svelte';
	import SubtitlesList from './SubtitlesList.svelte';
	import SubtitlesWorkspace from './SubtitlesWorkspace.svelte';
	import { getDroppedJsonPath } from './drop';
	import {
		PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT,
		PROJECT_EDITOR_TIMELINE_HEIGHT
	} from '$lib/constants/projectEditor';
	import LL from '$lib/i18n/i18n-svelte';
	import { runAutoSegmentationFromImportedJson } from '$lib/services/segmentation/run-imported';
	import { fade } from 'svelte/transition';

	const compact = $derived(display.compact);
	const showTransport = $derived(
		!compact && !globalState.settings!.persistentUiState.subtitlesPlaybackControlsCollapsed
	);

	import { panelSheet } from '../../panelSheet';
	import Transport from './SubtitleTransport.svelte';
	import { desk } from './desk';
	import Icon from '$lib/components/shared/Icon.svelte';
	import WordTimings from './WordTimings.svelte';
	import { pendingReview } from './guidedReview';
	import ModalManager from '$lib/components/modals/ModalManager';

	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const grid = $derived(workspaceWidths(layout, display.width));
	let centerHeight = $state(0);
	const previewHeight = $derived(
		compact || !centerHeight
			? layout.subtitlesEditorPreviewHeight + '%'
			: (centerHeight * layout.subtitlesEditorPreviewHeight) / 100 + 'px'
	);

	const editor = $derived(globalState.getSubtitlesEditorState);
	const welcome = $derived(!globalState.getRecitationTrack.clips.length && !editor.workflowChosen);
	const count = $derived(pendingReview().length);
	const fullscreen = $derived(globalState.getVideoPreviewState.isFullscreen);
	let panel = $state<'settings' | 'list' | null>(null);
	let workspace = $state<ReturnType<typeof SubtitlesWorkspace>>();
	let preview = $state(false);
	const lifetime = new AbortController();
	onDestroy(() => lifetime.abort());
	let openingTool = false;

	$effect(() => {
		if (globalState.getRecitationTrack.clips.length || editor.markedSubtitleStart != null)
			editor.workflowChosen = true;
		if (!compact || globalState.shared.wbwEdit.active) panel = null;
	});
	/** @param {boolean} tools Ouvrir les outils ou l’inspecteur. @returns {void} Affiche le tiroir mobile. */
	function openSettings(tools: boolean): void {
		editor.showTools = tools;
		panel = 'settings';
	}
	/** @returns {void} Referme le tiroir actif. */
	function closePanel(): void {
		panel = null;
	}
	/** @param {'auto' | 'intro'} kind Outil demandé. @returns {Promise<void>} Attend sa fermeture. */
	async function openTool(kind: 'auto' | 'intro'): Promise<void> {
		if (openingTool) return;
		closePanel();
		openingTool = true;
		try {
			await ModalManager.recitationTool(kind, lifetime.signal);
		} finally {
			openingTool = false;
		}
	}
	/** @returns {void} Ouvre le tutoriel vidéo. */
	function guide(): void {
		closePanel();
		walkthroughOpen = true;
	}
	let unlistenDrop: (() => void) | null = null;
	let walkthroughOpen = $state(false);
	/**
	 * Applique au projet un export JSON Quranic Universal Aligner déposé.
	 *
	 * @param {string[]} paths Chemins déposés dans la fenêtre Tauri.
	 * @returns {Promise<void>} Promise résolue après le traitement du dépôt.
	 */
	async function importDroppedJson(paths: string[]): Promise<void> {
		const filePath = getDroppedJsonPath(paths, Boolean(globalState.shared.autoSegmentationOpen));
		if (!filePath) {
			if (globalState.shared.autoSegmentationOpen) return;
			toast.error(get(LL).editor.dragAndDropJsonFile());
			return;
		}

		try {
			const project = globalState.currentProject;
			const payload = await readTextFile(filePath);
			if (!project || project !== globalState.currentProject) return;
			const response = await runAutoSegmentationFromImportedJson(project, payload);
			if (response?.status === 'completed') {
				if (response.warning) toast(response.warning);
				toast.success(get(LL).editor.aiSegmentationFinished());
			} else if (response?.status === 'failed') {
				toast.error(response.message);
			}
		} catch (error) {
			toast.error(error instanceof Error ? error.message : String(error));
		}
	}

	/**
	 * Enregistre la gestion du glisser-déposer du Subtitles Editor.
	 *
	 * @returns {Promise<void>} Promise résolue quand l'écouteur Tauri est enregistré.
	 */
	async function setupDragDrop(): Promise<void> {
		unlistenDrop = await getCurrentWebview().onDragDropEvent((event) => {
			if (globalState.uiState.isSettingsOpen) return;
			if (globalState.shared.autoSegmentationOpen) return;
			if (event.payload.type === 'over') return;
			if (event.payload.type === 'enter') {
				globalState.currentProject!.projectEditorState.showDropScreen = !!getDroppedJsonPath(
					event.payload.paths
				);
				return;
			}

			globalState.currentProject!.projectEditorState.showDropScreen = false;
			if (event.payload.type === 'drop' && getDroppedJsonPath(event.payload.paths))
				void importDroppedJson(event.payload.paths);
		});
	}

	/**
	 * Retire la gestion du glisser-déposer du Subtitles Editor.
	 *
	 * @returns {void}
	 */
	function cleanupDragDrop(): void {
		unlistenDrop?.();
		unlistenDrop = null;
		if (globalState.currentProject) {
			globalState.currentProject.projectEditorState.showDropScreen = false;
		}
	}

	onMount(() => {
		if (capabilities.fileDrop) void setupDragDrop();
	});
	onDestroy(cleanupDragDrop);

	$effect(() => {
		if (globalState.currentProject!.projectEditorState.showDropScreen) {
			const container = document.createElement('div');
			container.id = 'drop-overlay-container';
			document.body.appendChild(container);
			mount(DropOverlay, {
				target: container,
				props: {
					title: get(LL).editor.importMultiAlignerJson(),
					subtitle: get(LL).editor.dragAndDropJsonFile()
				}
			});

			return () => container.remove();
		}
	});

	$effect(() => {
		const panelRequest = globalState.uiState.searchPanel;
		if (panelRequest === 'display' || panelRequest === 'words') {
			closePanel();
			preview = false;
		}
		if (compact && (panelRequest === 'settings' || panelRequest === 'list')) panel = panelRequest;
	});
</script>

{#snippet list()}
	<SubtitlesList
		onAddWords={() => workspace?.addSubtitle()}
		{compact}
		onPick={() => {
			closePanel();
			preview = false;
			editor.showTools = false;
		}}
	/>
{/snippet}
{#snippet settings()}
	<SubtitlesEditorSettings
		{compact}
		bind:tools={editor.showTools}
		onDone={closePanel}
		segment={() => openTool('auto')}
		intro={() => openTool('intro')}
		{guide}
	/>
{/snippet}
{#snippet mobileActions()}
	<button class="launcher" class:android-list={isAndroid} onclick={() => (panel = 'list')}
		><Icon name={isAndroid ? 'List' : 'Subtitles'} size={16} />
		{isAndroid ? $desk.list() : $LL.editor.subtitles()}{#if count}<b>{count}</b>{/if}</button
	>
	{#if !isAndroid || welcome || preview || globalState.shared.guidedReviewId !== null}
		<button class="launcher" onclick={() => openSettings(true)}
			><span class="material-icons-outlined">tune</span>{$desk.tools()}</button
		>
	{/if}
{/snippet}
{#if globalState.shared.wbwEdit.active}
	<WordTimings {list} />
{:else}
	<div
		inert={!!panel}
		class:timeline-layout={!compact}
		class="desk flex flex-col w-full h-full min-h-0 overflow-hidden"
		class:compact
	>
		{#if !compact}<PanelRails />{/if}
		<div
			class="layout-contents upper flex flex-col"
			class:flex-1={!compact}
			style:height={compact ? layout.captionsHeight + '%' : undefined}
		>
			<div
				class="layout-contents panels flex relative min-h-0 flex-1"
				class:watching={compact && preview}
			>
				{#if !compact}
					<aside class="panel-start" style:width={grid.left + 'px'}>{@render list()}</aside>
					<DiviseurRedimensionnable
						orientation="vertical"
						onMinimize={() => (inspector.libraryOpen = false)}
						class="split-start"
						bind:value={() => grid.left, (value) => grid.setLeft(value)}
						min={220}
						max={grid.leftMax}
						dataTestId="subtitles-left-panel-resizer"
					/>
				{/if}
				<section
					bind:clientHeight={centerHeight}
					class="panel-center flex flex-col flex-1 min-w-0 bg-primary"
					inert={fullscreen}
				>
					<SubtitlesWorkspace
						bind:this={workspace}
						{compact}
						reviewCount={count}
						showPlaybackControls={compact}
						{welcome}
						bind:preview
						segment={() => openTool('auto')}
						onPanel={openSettings}
						onGuide={guide}
					/>
				</section>
				{#if !compact}
					<DiviseurRedimensionnable
						orientation="vertical"
						onMinimize={() => (inspector.open = false)}
						class="split-end"
						bind:value={() => grid.right, (value) => grid.setRight(value)}
						min={250}
						max={grid.rightMax}
						reverse
						dataTestId="subtitles-right-panel-resizer"
					/>
				{/if}
				<aside
					class="right panel-end"
					class:resting={!preview && !fullscreen}
					style:width={grid.right + 'px'}
				>
					<div
						class="subtitles-preview"
						inert={!preview && !fullscreen}
						style:height={previewHeight}
					>
						<VideoPreview />
					</div>
					{#if !compact}
						{#if preview}<DiviseurRedimensionnable
								orientation="horizontal"
								referenceSize={compact ? undefined : centerHeight}
								bind:value={layout.subtitlesEditorPreviewHeight}
								min={PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT.min}
								max={PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT.max}
								unit="percent"
								dataTestId="subtitles-preview-resizer"
							/>{/if}
						{@render settings()}
					{/if}
				</aside>
			</div>
			{#if showTransport}<Transport {compact} bind:preview />{/if}
		</div>
		{#if compact}
			<DiviseurRedimensionnable
				orientation="horizontal"
				bind:value={layout.captionsHeight}
				min={35}
				max={PROJECT_EDITOR_TIMELINE_HEIGHT.max}
				unit="percent"
				dataTestId="subtitles-words-resizer"
			/>
			<Timeline subtitleActions={mobileActions} />{:else}<TimelineRow><Timeline /></TimelineRow
			>{/if}
	</div>
	{#if compact && panel}
		<div class="modal-wrapper">
			<button
				tabindex="-1"
				class="absolute inset-0"
				aria-label={$LL.common.close()}
				onclick={closePanel}
			></button>
			<div
				class="drawer"
				role="dialog"
				aria-label={panel === 'list'
					? $LL.editor.subtitles()
					: editor.showTools
						? $desk.tools()
						: $desk.inspector()}
				use:panelSheet={closePanel}
			>
				<div class="handle" aria-hidden="true"></div>
				{#if panel === 'list'}{@render list()}{:else}{@render settings()}{/if}
			</div>
		</div>
	{/if}
{/if}
{#if walkthroughOpen}
	<div
		class="modal-wrapper walkthrough-backdrop"
		use:androidBackButton={() => (walkthroughOpen = false)}
		transition:fade
	>
		<section
			class="modal-surface walkthrough-dialog"
			aria-label={$LL.editor.subtitlesEditorWalkthrough()}
		>
			<ModalHeader
				icon="play_circle"
				title={$LL.editor.needVisualWalkthrough()}
				subtitle={$LL.editor.walkthroughDescription()}
				close={() => (walkthroughOpen = false)}
			/>
			<iframe
				src="https://www.youtube.com/embed/vCRUjzATRDk?start=35"
				title={$LL.editor.subtitlesEditorWalkthrough()}
				allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
				allowfullscreen
			></iframe>
		</section>
	</div>
{/if}

<style>
	.upper {
		flex: 1;
		min-height: 0;
	}
	.compact .upper {
		flex: none;
	}
	aside,
	.drawer {
		display: flex;
		flex-direction: column;
		background: var(--bg-secondary);
		min-height: 0;
	}
	aside {
		flex: none;
	}
	.subtitles-preview {
		display: flex;
		flex-direction: column;
	}
	.subtitles-preview :global(#video-preview-section) {
		flex: 1;
	}
	/* La surface vidéo Android se trouve sous la WebView. */
	.watching > section,
	.watching :global(.subtitles-workspace) {
		background: transparent;
	}
	.compact .right {
		position: absolute;
		inset: 48px 0;
		width: 100% !important;
		max-width: none;
	}
	.compact .subtitles-preview {
		height: 100% !important;
	}
	/* Le lecteur natif conserve une surface mesurable pendant la lecture audio seule. */
	.resting .subtitles-preview,
	.compact .right.resting {
		position: absolute;
		visibility: hidden;
		width: 80px !important;
		height: 120px !important;
		pointer-events: none;
	}
	.desk :global(.timeline-section) {
		height: auto !important;
		flex: 1;
		min-height: 0;
	}
	.drawer {
		height: min(77dvh, 100%) !important;
		position: relative;
		overflow: hidden !important;
	}
	.drawer .handle {
		flex: 0 0 18px;
		touch-action: none;
	}
	.launcher {
		display: flex;
		gap: 4px;
		align-items: center;
		font-size: 12px;
		padding: 0 6px;
		min-height: 36px;
		border-radius: 6px;
		white-space: nowrap;
	}
	.launcher.android-list {
		color: var(--text-secondary);
		background: var(--bg-accent);
	}
	.launcher:first-child:not(.android-list) {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 14%, var(--bg-secondary));
	}
	.launcher b {
		color: #f5bc50;
		font-size: 11px;
	}
	@media (width<370px) {
		.launcher {
			padding: 0 3px;
			gap: 2px;
		}
		.launcher :global(svg) {
			display: none;
		}
	}
	.launcher span {
		font-size: 17px;
	}
	.walkthrough-backdrop {
		background: rgb(0 0 0 / 68%);
	}
	.walkthrough-dialog {
		display: flex;
		width: min(52rem, 100%);
		max-height: 100%;
		overflow-y: auto;
		flex-direction: column;
	}
	.walkthrough-dialog iframe {
		width: 100%;
		aspect-ratio: 16 / 9;
		border: 0;
		border-radius: 0.75rem;
	}
	:global(.subtitles-preview #video-preview-section) {
		height: 100%;
	}
</style>
