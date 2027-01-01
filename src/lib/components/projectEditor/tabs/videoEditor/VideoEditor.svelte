<script lang="ts">
	import { workspaceWidths, previewSplit } from '$lib/constants/projectEditor';
	import TimelineRow from '../../TimelineRow.svelte';
	import {
		timelineAssetSelection,
		isSubtitleLayer,
		textSelection,
		textStyle
	} from '$lib/editor/selection/textSelection.svelte';
	import { workspaceMedia, transitionLabels, touchTimeline } from '$lib/i18n/touchTimeline';
	import InspectorDock from '../../videoPreview/InspectorDock.svelte';
	import { onMount, untrack } from 'svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { TrackType } from '$lib/classes/enums';
	import ProjectAssetSection from './assetsManager/ProjectAssetSection.svelte';
	import MobileSheetHeader from '$lib/components/shared/MobileSheetHeader.svelte';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import ClipInspector from './ClipInspector.svelte';
	import TransitionLibrary from './TransitionLibrary.svelte';
	import TransitionInspector from './TransitionInspector.svelte';
	import {
		inspector,
		inspectedMedia,
		inspectedTransition
	} from '../../timeline/timelineAssetClipboard.svelte';
	import { holdForDrag } from '../../timeline/timelineDrag';
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../../ResizableDivider.svelte';
	import { panelContext } from '../../panelContext.svelte';
	import type { Asset } from '$lib/classes/media/Asset.svelte';
	import AssetsManager from './assetsManager/AssetsManager.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';

	import CollapsedPanel from '../../CollapsedPanel.svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	$effect(() => {
		const keys = globalState.settings?.shortcuts.EDITING;
		if (compact || !keys) return;
		return ShortcutService.registerShortcuts([
			{
				key: keys.TOGGLE_STYLE_LIBRARY,
				onKeyDown: () => {
					inspector.libraryOpen = !inspector.libraryOpen;
				}
			},
			{
				key: keys.TOGGLE_STYLE_INSPECTOR,
				onKeyDown: () => {
					inspector.open = !right;
				}
			}
		]);
	});
	const compact = $derived(display.compact);
	const landscape = $derived(compact && display.orientation === 'landscape');
	const project = $derived(globalState.currentProject!);
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const grid = $derived(workspaceWidths(layout, display.width));
	const preferences = $derived(project.projectEditorState);
	let timeline: ReturnType<typeof Timeline>;
	let sheet = $state<'media' | 'library' | 'inspect'>();
	const mediaTitle = $derived(
		preferences.mediaSource === 'recitation'
			? $workspaceMedia.recitation()
			: preferences.mediaSource === 'stock'
				? $LL.editor.stockMedia()
				: $LL.batch.media()
	);
	let expanded = $state(false);
	let holdingText = $state(false);
	let sheetOffset = $state(0);
	let sources: ReturnType<typeof AssetsManager>;
	const splitKey = $derived(landscape ? 'videoPreviewWidthPercent' : 'videoPreviewHeightPercent');
	let height = $state(0);
	let width = $state(0);
	const stacked = $derived(compact && !landscape);
	const tray = $derived(stacked && !sheet);
	let tool = $state<'media' | 'tracks' | 'library'>('media');
	const activeTool = $derived(
		tool === 'library' ? (preferences.showTextLibrary ? 'text' : 'transition') : tool
	);
	const libraryOpen = $derived(compact && (sheet === 'library' || (tray && tool === 'library')));
	const tabs = $derived([
		['media', 'FolderOpen', $LL.batch.media()],
		['tracks', 'Clapperboard', $workspaceMedia.shortTrack()],
		['transition', 'Images', $transitionLabels.title()],
		['text', 'Type', $touchTimeline.texts()]
	] as const);
	let dock: HTMLDivElement;
	onMount(() => {
		// Android décide dès le premier contact si holdForDrag pourra annuler le défilement.
		if (compact) dock.addEventListener('touchmove', () => undefined, { passive: false });
	});
	// La timeline ignore le zoom de l’interface Android. Mesurer sa place en pixels tactiles.
	const screenHeight = $derived((height * display.width) / Math.max(1, width));
	// 194 px pour les poignées, les outils, la règle et une piste de chaque groupe.
	const timelineMin = $derived(Math.min(45, Math.max(26, (194 / Math.max(1, screenHeight)) * 100)));
	const mediaMax = $derived(100 - 28 - timelineMin);
	const mediaHeight = $derived(Math.max(26, Math.min(mediaMax, layout.videoMediaHeightPercent)));
	const previewMax = $derived(stacked ? 100 - timelineMin - 26 : 65);
	const split = $derived(
		Math.min(
			stacked ? 100 - timelineMin - mediaHeight : 65,
			previewSplit(layout[splitKey], display.width, stacked ? screenHeight : height)
		)
	);
	const selected = $derived(inspectedMedia(true));
	const selectionState = $derived(project && textSelection(project));
	const studioLayer = $derived(
		['ayah-container', 'overlay', 'video-frame', 'audio-visualizer'].includes(
			selectionState?.layer ?? ''
		)
	);
	const textLayer = $derived.by(() => {
		const layer = selectionState?.layer;
		if (!layer) return;
		if (studioLayer) return layer;
		const custom = layer.startsWith('custom:') && !isSubtitleLayer(project, layer);
		return textStyle(project, layer, custom ? 'text' : 'horizontal-position') ? layer : undefined;
	});

	const selectedTransition = $derived(inspectedTransition());
	// Seule l’identité de la sélection doit rouvrir l’inspecteur.
	const identity = $derived(
		selectedTransition
			? 'cut:' + selectedTransition.track.id + ':' + selectedTransition.transition.outgoingId
			: [
					textLayer,
					selectionState?.compositionId,
					timelineAssetSelection.current?.clipId,
					selected?.clip.id
				].join(':')
	);
	const editable = $derived(!!(selectedTransition || selected || textLayer));
	let previous: string | undefined;
	$effect(() => {
		if (previous === identity) return;
		const initial = previous === undefined;
		previous = identity;
		if (initial && untrack(() => preferences.videoPreview.showLayers || preferences.browseMedia))
			return;
		if (studioLayer) project.projectEditorState.stylesEditor.currentSelection = 'global';
		preferences.videoPreview.showLayers = false;
		preferences.browseMedia = false;
		if (editable) {
			if (!compact && !initial) inspector.open = true;
			else if (untrack(() => selectedTransition)) sheet = 'inspect';
		} else if (untrack(() => sheet) === 'inspect') sheet = undefined;
	});
	$effect(() => {
		if (compact && inspector.keyframe && selected) sheet = 'inspect';
		if (preferences.videoPreview.showLayers) {
			preferences.browseMedia = false;
			if (compact) sheet = 'inspect';
		}
		if (compact && sheet === 'inspect' && inspector.open === false) sheet = undefined;
	});
	const left = $derived(!compact && inspector.libraryOpen);
	const right = $derived(!compact && inspector.open !== false);
	const inspecting = $derived(
		!preferences.browseMedia && (editable || preferences.videoPreview.showLayers)
	);
	/** Affiche un tiroir tactile ou le referme. @param {'media'|'library'|'inspect'} [next] Contenu demandé. @returns {void} */
	function drawer(next?: 'media' | 'library' | 'inspect'): void {
		expanded = false;
		sheet = next;
		preferences.videoPreview.showLayers = false;
		preferences.browseMedia = false;
		if (next === 'media') sources.show(preferences.mediaSource);
		if (next === 'inspect') inspector.open = true;
	}
	/** @param {Asset} asset Média importé. @returns {void} Montre le média en tête de liste après un téléchargement mobile. */
	function finishImport(asset: Asset): void {
		if (!compact || sheet !== 'media' || !project.content.assets.includes(asset)) return;
		const context = panelContext(project, 'project-media');
		if (!asset.fileName.toLocaleLowerCase().includes(context.query.trim().toLocaleLowerCase()))
			context.query = '';
		if (preferences.assetFilter !== asset.type) preferences.assetFilter = '';
		context.scroll = 0;
		tool = 'media';
		if (stacked) drawer();
		else sources.show('project');
	}
	/**
	 * Laisse défiler la liste avant l'appui long, puis réserve le geste au dépôt.
	 * @param {PointerEvent} down Appui sur la ressource.
	 * @param {() => void} start Démarrage du placement dans la timeline.
	 * @returns {void}
	 */
	function holdForDrop(down: PointerEvent, start: () => void): void {
		if (!compact) return start();
		holdForDrag(
			down,
			() => {
				holdingText = sheet === 'library' && preferences.showTextLibrary;
				start();
				drawer();
			},
			() => (holdingText = false)
		);
	}

	$effect(() => {
		const panelRequest = globalState.uiState.searchPanel;
		if (stacked && (panelRequest === 'library' || panelRequest === 'tools')) {
			tool = panelRequest === 'library' ? 'library' : 'tracks';
			drawer();
			return;
		}
		if (compact && panelRequest === 'stockFilters') drawer('media');
		if (
			compact &&
			(panelRequest === 'media' || panelRequest === 'inspect' || panelRequest === 'library')
		)
			drawer(panelRequest);
	});
</script>

<div
	class="video-editor"
	class:compact
	class:landscape
	class:stacked
	bind:clientHeight={height}
	bind:clientWidth={width}
	style:--split={split + '%'}
>
	<section class="work-area" class:timeline-layout={!compact}>
		<div class="preview-area layout-contents">
			{#if !compact}
				<section class="assets panel-start" hidden={!left} style:width={grid.left + 'px'}>
					<div
						class="min-h-0"
						style:height={'calc(' + (100 - layout.libraryHeightPercent) + '% - 1px)'}
					>
						<ProjectAssetSection
							openSource={(source) => {
								sources.show(source);
								window.dispatchEvent(new Event('qc-reveal-media-panel'));
							}}
						/>
					</div>
					<DiviseurRedimensionnable
						orientation="horizontal"
						bind:value={layout.libraryHeightPercent}
						reverse
						unit="percent"
						min={15}
						max={75}
						dataTestId="video-panel-height-resizer"
					/>
					<div class="min-h-0 flex-1 overflow-hidden" id="video-lower-panel">
						{@render library()}
					</div>
				</section>
				{#if left}
					<DiviseurRedimensionnable
						orientation="vertical"
						onMinimize={() => (inspector.libraryOpen = false)}
						class="split-start"
						bind:value={() => grid.left, (value) => grid.setLeft(value)}
						min={220}
						max={grid.leftMax}
						dataTestId="video-panel-resizer"
					/>
				{:else}<CollapsedPanel
						icon="folder"
						label={$workspaceMedia.project()}
						onclick={() => (inspector.libraryOpen = true)}
					/>
				{/if}
			{/if}

			<div class="panel-center workspace-viewer viewer flex flex-col min-w-0 min-h-0 flex-1">
				<VideoPreview showControls />
			</div>
			{#if right}
				<DiviseurRedimensionnable
					orientation="vertical"
					onMinimize={() => (inspector.open = false)}
					reverse
					class="split-end"
					bind:value={() => grid.right, (value) => grid.setRight(value)}
					min={250}
					max={grid.rightMax}
					dataTestId="inspector-resizer"
				/>
			{:else if !compact}<CollapsedPanel
					right
					icon="tune"
					label={$touchTimeline.inspector()}
					onclick={() => (inspector.open = true)}
				/>
			{/if}
			<div
				bind:this={dock}
				class="dock panel-end"
				class:tray
				class:drawer={compact && !tray}
				class:mobile-editor-sheet={compact && !tray}
				style:height={tray ? mediaHeight + '%' : undefined}
				class:is-dragging={!!sheetOffset}
				hidden={compact ? !sheet && !tray : !right}
				class:expanded
				style:transform={compact && sheetOffset ? 'translateY(' + sheetOffset + 'px)' : undefined}
				style:width={compact ? undefined : grid.right + 'px'}
			>
				{#if compact && sheet}
					<MobileSheetHeader
						title={sheet === 'library'
							? preferences.showTextLibrary
								? $touchTimeline.texts()
								: $transitionLabels.title()
							: sheet === 'inspect'
								? $touchTimeline.inspector()
								: mediaTitle}
						close={() => drawer()}
						bind:expanded
						bind:sheetOffset
					/>
				{/if}
				{#if tray}
					<nav class="tools" use:choiceKeys aria-label={$LL.editor.timeline()}>
						{#each tabs as [key, icon, label]}
							<button
								data-video-tool={key}
								aria-pressed={activeTool === key}
								aria-label={key === 'tracks' ? $workspaceMedia.addTrack() : label}
								onclick={() => {
									if (key === 'text' || key === 'transition') {
										tool = 'library';
										preferences.showTextLibrary = key === 'text';
									} else tool = key;
								}}
							>
								<Icon name={icon} size={16} /><span>{label}</span>
							</button>
						{/each}
					</nav>
				{/if}
				{#if tray && tool === 'tracks'}
					<div class="track-options">
						<button onclick={() => timeline.addTrack(TrackType.Video)}>
							<Icon name="Video" size={23} />{$touchTimeline.videoTrack()}
						</button>
						<button onclick={() => timeline.addTrack(TrackType.Audio)}>
							<Icon name="AudioLines" size={23} />{$touchTimeline.audioTrack()}
						</button>
					</div>
				{:else if libraryOpen}
					<div class="flex-1 min-h-0">
						{@render library()}
					</div>
				{/if}
				<div class="flex-1 min-h-0" hidden={libraryOpen || (tray && tool === 'tracks')}>
					<AssetsManager
						bind:this={sources}
						onImported={finishImport}
						openFromTray={tray
							? (source) => {
									preferences.mediaSource = source;
									drawer('media');
								}
							: undefined}
						bind:browsing={preferences.browseMedia}
						{editable}
						inspecting={compact ? sheet === 'inspect' : right && !!inspecting}
						visible={compact ? sheet === 'media' : right}
					>
						<InspectorDock external={!compact}>
							{#if selectedTransition}<TransitionInspector selected={selectedTransition} />
							{:else}<ClipInspector {selected} {textLayer} studio={studioLayer} />{/if}
						</InspectorDock>
					</AssetsManager>
				</div>
			</div>
		</div>
		{#if compact}
			<DiviseurRedimensionnable
				orientation={landscape ? 'vertical' : 'horizontal'}
				bind:value={
					() => layout[splitKey],
					(value) => {
						layout[splitKey] = value;
						if (stacked && value + mediaHeight > 100 - timelineMin)
							layout.videoMediaHeightPercent = 100 - timelineMin - value;
					}
				}
				displayedValue={split}
				min={28}
				max={previewMax}
				unit="percent"
				dataTestId="video-preview-resizer"
			/>
		{/if}
		<TimelineRow
			><Timeline
				bind:this={timeline}
				showTextTrack={holdingText || (preferences.showTextLibrary && (!compact || libraryOpen))}
				transitionsEnabled
				mediaLayout={stacked}
				holdMedia={compact ? holdForDrop : undefined}
				mediaOpen={sheet === 'media'}
				openMedia={(stock) => {
					preferences.mediaSource = stock ? 'stock' : 'project';
					drawer('media');
				}}
				openInspector={editable ? () => drawer('inspect') : undefined}
				openLibrary={(value) => {
					preferences.showTextLibrary = value;
					drawer('library');
				}}
			/>
		</TimelineRow>
		{#if stacked}
			<DiviseurRedimensionnable
				orientation="horizontal"
				reverse
				unit="percent"
				bind:value={layout.videoMediaHeightPercent}
				displayedValue={mediaHeight}
				min={26}
				max={mediaMax}
				dataTestId="video-media-resizer"
			/>
			{#if sheet}
				<!-- Conserver les pistes à leur place pendant un glisser depuis le tiroir. -->
				<div class="shrink-0" style:height={mediaHeight + '%'}></div>
			{/if}
		{/if}
	</section>
</div>
{#snippet library()}
	<TransitionLibrary
		addSubtitleTrack={tray ? () => timeline.addTrack(TrackType.CustomClip) : undefined}
		bind:texts={preferences.showTextLibrary}
		beginTextDrag={(event, item) => {
			if (event) holdForDrop(event, () => timeline.beginTextDrag(event, item));
			else {
				timeline.beginTextDrag(undefined, item);
				if (compact) drawer();
			}
		}}
		beginTransitionDrag={(event, item) =>
			holdForDrop(event, () => timeline.beginTransitionDrag(event, item))}
	/>
{/snippet}

<style>
	.video-editor,
	.compact .work-area,
	.preview-area,
	.assets,
	.dock {
		display: flex;
		min-width: 0;
		min-height: 0;
	}
	.video-editor {
		flex: 1;
		height: 100%;
		width: 100%;
		position: relative;
		background: var(--bg-secondary);
		overflow: hidden;
	}
	.assets,
	.dock,
	.work-area {
		flex-direction: column;
	}
	.dock,
	.assets {
		flex-shrink: 0;
		overflow: hidden;
		background: var(--bg-secondary);
	}
	[hidden] {
		display: none;
	}
	.work-area {
		min-width: 0;
		min-height: 0;
		flex: 1;
	}
	.video-editor:not(.compact) .preview-area {
		flex: 1;
	}
	/* Les anciennes WebView Android ne prennent pas en charge scrollbar-width. */
	.compact :global(*) {
		scrollbar-width: none;
		scrollbar-gutter: auto;
	}
	.compact :global(*::-webkit-scrollbar) {
		display: none;
		width: 0;
		height: 0;
	}
	.compact .viewer {
		padding: 0;
	}
	.compact .viewer :global(.playback) {
		margin: 0;
		width: 100%;
	}
	.compact .viewer :global(.times) {
		display: flex;
		gap: 4px;
	}
	@container (width < 370px) {
		.compact .viewer :global(.transport) {
			position: absolute;
			transform: translateX(-50%);
		}
		.compact .viewer :global(.times) {
			flex-direction: column;
			gap: 0;
		}
	}
	.compact .preview-area,
	.stacked .viewer {
		flex: 0 0 var(--split);
	}
	.stacked .preview-area {
		display: contents;
	}
	.stacked .dock.tray {
		order: 1;
	}
	.stacked .work-area > :global(.resizable-divider.horizontal) {
		height: 15px;
		background: var(--bg-primary);
		border-block: 1px solid var(--border-color);
		display: grid;
		place-items: center;
	}
	.stacked .work-area > :global(.resizable-divider.horizontal)::after {
		content: '';
		width: 48px;
		height: 5px;
		border-radius: 5px;
		background: var(--text-secondary);
	}
	.stacked .work-area > :global(.resizable-divider.horizontal.active)::after {
		background: var(--accent-primary);
	}
	.tools,
	.track-options {
		display: flex;
		align-items: center;
	}
	.tools {
		height: 48px;
		flex: none;
		padding-inline: 6px;
		border-bottom: 1px solid var(--border-color);
	}
	.tools button,
	.track-options button {
		display: flex;
		align-items: center;
		justify-content: center;
		flex: 1;
		height: 100%;
		gap: 6px;
		font-weight: 600;
		font-size: 13px;
		color: var(--text-secondary);
	}
	.tools button {
		flex: 1 0 auto;
		padding: 0 5px;
		border-bottom: 2px solid transparent;
	}
	.tools button[aria-pressed='true'] {
		color: var(--accent-primary);
		border-color: currentColor;
	}
	.tools button:active,
	.track-options button:active {
		background: var(--active-surface);
	}
	@media (width < 375px) {
		.tools button {
			font-size: 12px;
			gap: 4px;
		}
	}
	@media (width < 350px) {
		.tools button :global(svg) {
			display: none;
		}
	}
	.track-options {
		flex: 1;
		min-height: 0;
		gap: 12px;
		padding: 12px;
	}
	.track-options button {
		flex-direction: column;
		max-height: 112px;
		border-radius: 12px;
		border: 1px solid var(--border-color);
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.track-options button :global(svg) {
		color: #43bf8a;
	}
	.track-options button + button :global(svg) {
		color: #a78bfa;
	}
	.video-editor.compact:has(.drawer:not([hidden])) {
		overflow: visible;
	}
	.compact .dock.drawer {
		position: absolute;
		inset: calc(var(--split) - var(--transport-height, 46px)) 0
			calc(-1 * var(--mobile-nav-height, 56px));
		z-index: 45;
		border-radius: 18px 18px 0 0;
		background: var(--bg-secondary);
		box-shadow: 0 -6px 25px #0004;
	}
	.compact .dock.expanded,
	.compact .dock.drawer:has(:global(.recitation-form input[type='text']:focus)) {
		top: 0;
	}
	/* Certaines WebView gardent la hauteur de l’écran entier quand le clavier s’ouvre. */
	.compact :global(.recitation-form:has(input[type='text']:focus)) {
		display: flex;
		flex-direction: column;
	}
	.compact :global(.recitation-form > div:has(input[type='text']:focus)) {
		order: -1;
	}
	.compact :global(.recitation-form input[type='text']:focus + div) {
		max-height: min(18rem, 27dvh);
	}
	.landscape .work-area {
		flex-direction: row;
	}
	.landscape .dock {
		top: 0;
		inset-inline-start: var(--split);
	}
	.landscape .dock.expanded {
		inset-inline-start: 0;
	}
</style>
