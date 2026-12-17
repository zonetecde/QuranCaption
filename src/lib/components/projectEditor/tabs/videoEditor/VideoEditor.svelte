<script lang="ts">
	import InspectorDock from '../../videoPreview/InspectorDock.svelte';
	import { untrack } from 'svelte';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { androidBackButton } from '$lib/platform/android/back';
	import ClipInspector from './ClipInspector.svelte';
	import {
		isSubtitleLayer,
		textSelection,
		textStyle
	} from '$lib/editor/selection/textSelection.svelte';
	import TransitionLibrary from './TransitionLibrary.svelte';
	import TransitionInspector from './TransitionInspector.svelte';
	import {
		inspector,
		inspectedMedia,
		inspectedTransition
	} from '../../timeline/timelineAssetClipboard.svelte';
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../../ResizableDivider.svelte';
	import AssetsManager from './assetsManager/AssetsManager.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		PROJECT_EDITOR_PANEL_WIDTHS,
		PROJECT_EDITOR_TIMELINE_HEIGHT
	} from '$lib/constants/projectEditor';

	const VIDEO_PANEL_WIDTHS = PROJECT_EDITOR_PANEL_WIDTHS.video;
	const compact = $derived(display.compact);
	const landscape = $derived(compact && display.orientation === 'landscape');
	const project = $derived(globalState.currentProject!);
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	let texts = $state(false);
	let timeline: ReturnType<typeof Timeline>;
	let mediaPanelHeight = $state(untrack(() => layout.upperSectionHeight));
	const splitKey = $derived(landscape ? 'videoPreviewWidthPercent' : 'videoPreviewHeightPercent');
	const split = $derived(Math.min(65, Math.max(30, layout[splitKey] ?? 46)));
	let mediaOpen = $state(untrack(() => globalState.currentProject?.content.assets.length === 0));
	const selected = $derived(inspectedMedia());
	const selectionState = $derived(project && textSelection(project));
	const studioLayer = $derived(
		['ayah-container', 'overlay', 'video-frame'].includes(selectionState?.layer ?? '')
	);
	const textLayer = $derived.by(() => {
		const layer = selectionState?.layer;
		if (!layer) return;
		if (studioLayer) return layer;
		const custom = layer.startsWith('custom:') && !isSubtitleLayer(project, layer);
		return textStyle(project, layer, custom ? 'text' : 'horizontal-position') ? layer : undefined;
	});
	$effect(() => {
		if (textLayer && !compact) {
			inspector.open = true;
			if (studioLayer) project.projectEditorState.stylesEditor.currentSelection = 'global';
		}
	});
	const selectedTransition = $derived(compact ? undefined : inspectedTransition());
	let workWidth = $state(0);
	const narrow = $derived(compact || workWidth < 630);
	const open = $derived(inspector.open ?? !narrow);
	const inspectorMax = $derived(Math.min(560, workWidth - 320));
	const inspectorWidth = $derived(
		Math.max(300, Math.min(inspectorMax, layout.inspectorWidth ?? 350))
	);
	$effect(() => {
		if (compact && open) mediaOpen = false;
	});

	let stockMediaOpen = $derived(globalState.stockMediaLibrary.libraryOpen);
	let videoPanelWidth = $derived(
		globalState.settings?.persistentUiState.projectEditorLayout.videoEditorPanelWidth ??
			VIDEO_PANEL_WIDTHS.default
	);
	let displayedVideoPanelWidth = $derived(
		Math.max(
			stockMediaOpen ? VIDEO_PANEL_WIDTHS.expandedMin : VIDEO_PANEL_WIDTHS.min,
			Math.min(VIDEO_PANEL_WIDTHS.max, videoPanelWidth)
		)
	);
	/** Ferme d'abord la banque de médias, puis le tiroir.
	 * @returns {void}
	 */
	function closeMedia(): void {
		if (stockMediaOpen) globalState.stockMediaLibrary.libraryOpen = false;
		else mediaOpen = false;
	}
</script>

<div
	class="video-editor flex-grow w-full max-w-full flex overflow-hidden h-full min-h-0"
	class:compact
	class:landscape
	style:--split={split / 100}
>
	<section
		class="assets flex-shrink-0 divide-color h-full min-h-0 overflow-hidden flex flex-col transition-[width] duration-200"
		class:divide-y-2={compact}
		class:expanded={compact && mediaOpen}
		style:width={compact ? undefined : displayedVideoPanelWidth + 'px'}
	>
		{#if compact}
			<div class="switch-bar flex">
				<button
					class="asset-switch min-w-0 flex w-full items-center gap-2 px-3 text-primary bg-secondary text-sm font-medium border-t border-color"
					type="button"
					aria-expanded={mediaOpen}
					aria-controls="video-assets"
					onclick={() => {
						if (open) inspector.open = false;
						mediaOpen = !mediaOpen;
					}}
				>
					<span class="material-icons text-accent">video_library</span>
					{$LL.editor.assets()} ({project.content.assets.length})
					{#if mediaOpen}
						<span
							class="material-icons ms-auto"
							aria-label={$touchTimeline.closeMedia()}
							use:androidBackButton={closeMedia}>expand_more</span
						>
					{:else}
						<span class="material-icons ms-auto">expand_less</span>
					{/if}
				</button>
				<button
					class="flex items-center gap-1 border-s border-color px-3 text-sm text-primary"
					type="button"
					aria-expanded={open}
					onclick={() => (inspector.open = !open)}
				>
					<span class="material-icons-outlined text-accent">tune</span>{$touchTimeline.inspector()}
				</button>
			</div>
		{/if}
		<div
			id="video-assets"
			class="min-h-0 flex-1"
			hidden={compact && !mediaOpen}
			style:flex={compact ? undefined : `0 0 ${mediaPanelHeight}%`}
		>
			<AssetsManager {stockMediaOpen} />
		</div>
		{#if !compact}
			<DiviseurRedimensionnable
				orientation="horizontal"
				bind:value={mediaPanelHeight}
				min={PROJECT_EDITOR_TIMELINE_HEIGHT.min}
				max={PROJECT_EDITOR_TIMELINE_HEIGHT.max}
				unit="percent"
				persist={false}
				dataTestId="video-panel-height-resizer"
			/>
			<div
				id="video-lower-panel"
				class="min-h-0 flex-1 overflow-hidden rounded-lg border border-color bg-secondary"
			>
				<TransitionLibrary
					bind:texts
					beginTextDrag={(event, item) => timeline.beginTextDrag(event, item)}
					beginTransitionDrag={(event, item) => timeline.beginTransitionDrag(event, item)}
				/>
			</div>
		{/if}
	</section>
	{#if !compact}
		<DiviseurRedimensionnable
			orientation="vertical"
			bind:value={layout.videoEditorPanelWidth}
			displayedValue={displayedVideoPanelWidth}
			min={stockMediaOpen ? VIDEO_PANEL_WIDTHS.expandedMin : VIDEO_PANEL_WIDTHS.min}
			max={VIDEO_PANEL_WIDTHS.max}
			dataTestId="video-panel-resizer"
		/>
	{/if}
	<section
		class="work-area relative flex-1 min-w-0 flex flex-col min-h-0"
		bind:clientWidth={workWidth}
	>
		<div
			class="preview-area flex min-w-0 min-h-0"
			style:height={compact ? undefined : layout.upperSectionHeight + '%'}
		>
			<div class="viewer flex flex-col min-w-0 min-h-0 flex-1">
				<VideoPreview showControls />
			</div>
			{#if open && !narrow}
				<DiviseurRedimensionnable
					orientation="vertical"
					reverse
					bind:value={layout.inspectorWidth}
					displayedValue={inspectorWidth}
					min={300}
					max={inspectorMax}
					dataTestId="inspector-resizer"
				/>
				<div class="shrink-0 min-h-0" style:width={inspectorWidth + 'px'}>
					<InspectorDock
						>{#if selectedTransition}<TransitionInspector selected={selectedTransition} />
						{:else}<ClipInspector
								{selected}
								{textLayer}
								studio={!compact && studioLayer}
							/>{/if}</InspectorDock
					>
				</div>
			{:else if !compact}
				<button
					type="button"
					class="inspector-rail bg-secondary text-secondary hover:text-accent"
					aria-expanded={open}
					title={$touchTimeline.inspector()}
					onclick={() => (inspector.open = !open)}
				>
					<span class="material-icons-outlined">tune</span><span>{$touchTimeline.inspector()}</span>
				</button>
			{/if}
		</div>
		{#if compact}
			<DiviseurRedimensionnable
				orientation={landscape ? 'vertical' : 'horizontal'}
				bind:value={layout[splitKey]}
				displayedValue={split}
				min={30}
				max={65}
				unit="percent"
				dataTestId="video-preview-resizer"
			/>
		{:else}
			<DiviseurRedimensionnable
				orientation="horizontal"
				bind:value={layout.upperSectionHeight}
				min={PROJECT_EDITOR_TIMELINE_HEIGHT.min}
				max={PROJECT_EDITOR_TIMELINE_HEIGHT.max}
				unit="percent"
			/>
		{/if}
		<Timeline
			bind:this={timeline}
			showTextTrack={texts && !compact}
			transitionsEnabled={!compact}
		/>
		{#if open && narrow}
			<div
				class="drawer"
				use:androidBackButton={() => (inspector.open = false)}
				style:--top={compact ? split + '%' : layout.upperSectionHeight + '%'}
			>
				<InspectorDock
					>{#if selectedTransition}<TransitionInspector selected={selectedTransition} />
					{:else}<ClipInspector
							{selected}
							{textLayer}
							studio={!compact && studioLayer}
						/>{/if}</InspectorDock
				>
			</div>
		{/if}
	</section>
</div>

<style>
	.viewer :global(#video-preview-section) {
		flex: 1;
	}
	.inspector-rail {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.65rem;
		width: 34px;
		padding-top: 0.75rem;
		font-size: 0.75rem;
		overflow: hidden;
	}
	.inspector-rail span:last-child {
		writing-mode: vertical-rl;
	}
	.drawer {
		position: absolute;
		z-index: 24;
		inset: calc(var(--top) + 8px) 0 0;
	}
	.compact .drawer {
		top: calc(var(--top) + 12px);
	}
	.landscape .drawer {
		top: 0;
		inset-inline-start: calc(var(--top) + 12px);
		bottom: var(--rail);
	}
	.compact {
		--rail: 44px;
		position: relative;
		padding-bottom: var(--rail);
	}
	.compact .preview-area {
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		flex: 0 0 calc(var(--split) * 100%);
	}
	.compact .work-area :global(.timeline-section) {
		height: auto !important;
	}
	.compact .assets {
		position: absolute;
		inset: auto 0 0;
		height: var(--rail);
		z-index: 25;
		transition: none;
		background: var(--bg-secondary);
	}
	.compact .assets.expanded {
		height: auto;
		top: calc((100% - var(--rail)) * var(--split) + 10px);
	}
	.switch-bar {
		flex: 0 0 var(--rail);
	}
	.compact .work-area :global(.resizable-divider.horizontal) {
		height: 12px;
	}
	.landscape {
		padding-bottom: 0;
	}
	.landscape .work-area {
		flex-direction: row;
	}
	.landscape .assets {
		inset-inline-start: calc(var(--split) * 100% + 12px);
	}
	.landscape .assets.expanded {
		top: 0;
	}
	.landscape .work-area :global(.resizable-divider.vertical) {
		width: 12px;
	}
	.landscape .work-area :global(.timeline-section) {
		margin-bottom: var(--rail);
	}
</style>
