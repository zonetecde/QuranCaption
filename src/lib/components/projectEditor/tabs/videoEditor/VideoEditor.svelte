<script lang="ts">
	import { untrack } from 'svelte';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { androidBackButton } from '$lib/platform/android/back';
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../DiviseurRedimensionnable.svelte';
	import AssetsManager from './assetsManager/AssetsManager.svelte';
	import { globalState } from '$lib/runes/main.svelte';
	import {
		PROJECT_EDITOR_PANEL_WIDTHS,
		PROJECT_EDITOR_TIMELINE_HEIGHT
	} from '$lib/constants/projectEditor';

	const VIDEO_PANEL_WIDTHS = PROJECT_EDITOR_PANEL_WIDTHS.video;

	const compact = $derived(display.mode === 'compact');
	const landscape = $derived(compact && display.orientation === 'landscape');
	const project = $derived(globalState.currentProject!);
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const splitKey = $derived(landscape ? 'videoPreviewWidthPercent' : 'videoPreviewHeightPercent');
	const split = $derived(Math.min(65, Math.max(30, layout[splitKey] ?? 46)));
	let mediaOpen = $state(untrack(() => globalState.currentProject?.content.assets.length === 0));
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
		class="assets flex-shrink-0 divide-y-2 divide-color h-full min-h-0 overflow-hidden flex flex-col transition-[width] duration-200"
		class:expanded={compact && mediaOpen}
		style:width={compact ? undefined : displayedVideoPanelWidth + 'px'}
	>
		{#if compact}
			<button
				class="asset-switch flex w-full items-center gap-2 px-3 text-primary bg-secondary text-sm font-medium border-t border-color"
				type="button"
				aria-expanded={mediaOpen}
				aria-controls="video-assets"
				onclick={() => (mediaOpen = !mediaOpen)}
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
		{/if}
		<div id="video-assets" class="min-h-0 flex-1" hidden={compact && !mediaOpen}>
			<AssetsManager {stockMediaOpen} />
		</div>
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
	<section class="work-area flex-1 min-w-0 flex flex-col min-h-0">
		<div class="preview-area">
			<VideoPreview showControls />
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
		<Timeline />
	</section>
</div>

<style>
	.preview-area {
		display: contents;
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
	.compact .preview-area :global(#video-preview-section) {
		flex: 1;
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
	.asset-switch {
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
