<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import LL from '$lib/i18n/i18n-svelte';
	import { onDestroy, onMount } from 'svelte';
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../DiviseurRedimensionnable.svelte';
	import StyleEditorSettings from './StyleEditorSettings.svelte';
	import { globalState } from '$lib/runes/main.svelte';
	import { ProjectEditorTabs } from '$lib/classes';
	import {
		DEFAULT_STYLE_PANEL_WIDTH,
		PROJECT_EDITOR_STYLE_SECTION_HEIGHTS,
		PROJECT_EDITOR_PANEL_WIDTHS,
		PROJECT_EDITOR_TIMELINE_HEIGHT
	} from '$lib/constants/projectEditor';

	const compact = $derived(display.compact);
	const landscape = $derived(compact && display.orientation === 'landscape');
	const preview = PROJECT_EDITOR_STYLE_SECTION_HEIGHTS.preview;
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	let timelineOpen = $state(false);
	const showingTimeline = $derived(compact && timelineOpen);
	const STYLE_PANEL_WIDTHS = PROJECT_EDITOR_PANEL_WIDTHS.style;

	/** Ouverture de la librairie de presets (état géré dans globalState). */
	let presetLibraryOpen = $derived(globalState.presetLibrary.libraryOpen);
	let stylePanelWidth = $derived(
		globalState.settings?.persistentUiState.projectEditorLayout.stylePanelWidth ??
			DEFAULT_STYLE_PANEL_WIDTH
	);
	let stylePanelMinWidth = $derived(
		presetLibraryOpen ? STYLE_PANEL_WIDTHS.expandedMin : STYLE_PANEL_WIDTHS.min
	);
	let displayedStylePanelWidth = $derived(
		Math.max(stylePanelMinWidth, Math.min(STYLE_PANEL_WIDTHS.max, stylePanelWidth))
	);

	/** Ouvre la librairie de presets. */
	function openPresetLibrary() {
		globalState.presetLibrary.libraryOpen = true;
	}

	/** Ferme la librairie de presets. */
	function closePresetLibrary() {
		globalState.presetLibrary.libraryOpen = false;
	}

	/**
	 * Handle the keyboard shortcut for selecting all subtitles.
	 * @param event The keyboard event
	 */
	function handleSelectAllSubtitlesShortcut(event: KeyboardEvent) {
		if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'a') return;
		if (globalState.currentProject?.projectEditorState.currentTab !== ProjectEditorTabs.Style)
			return;

		// Vérifie qu'on ne cible pas un champ de saisie
		const target = event.target;
		if (
			target instanceof HTMLInputElement ||
			target instanceof HTMLTextAreaElement ||
			target instanceof HTMLSelectElement ||
			(target instanceof HTMLElement && target.isContentEditable)
		) {
			return;
		}

		event.preventDefault();
		globalState.getStylesState.selectAllSubtitles();
	}

	onMount(() => {
		document.addEventListener('keydown', handleSelectAllSubtitlesShortcut, true);
	});

	onDestroy(() => {
		document.removeEventListener('keydown', handleSelectAllSubtitlesShortcut, true);
	});
</script>

<div
	class="style-editor flex-grow w-full max-w-full flex overflow-hidden h-full min-h-0"
	class:compact
	class:landscape
	style:--preview-height={layout.stylePreviewHeight + '%'}
>
	<section
		class="settings flex-shrink-0 h-full min-h-0 min-w-0 overflow-hidden flex flex-col lg:transition-[width] duration-200"
		style:width={compact ? undefined : displayedStylePanelWidth + 'px'}
		class:invisible={showingTimeline}
		inert={showingTimeline}
	>
		<StyleEditorSettings
			revealSettings={() => (timelineOpen = false)}
			{presetLibraryOpen}
			{openPresetLibrary}
			{closePresetLibrary}
		/>
	</section>
	{#if !compact}
		<DiviseurRedimensionnable
			orientation="vertical"
			bind:value={layout.stylePanelWidth}
			displayedValue={displayedStylePanelWidth}
			min={stylePanelMinWidth}
			max={STYLE_PANEL_WIDTHS.max}
			dataTestId="style-panel-resizer"
		/>
	{:else if !landscape}
		<DiviseurRedimensionnable
			orientation="horizontal"
			bind:value={layout.stylePreviewHeight}
			min={preview.min}
			max={preview.max}
			unit="percent"
			dataTestId="style-preview-resizer"
		/>
	{/if}
	<section class="work-area flex-1 min-w-0 flex flex-col min-h-0">
		<div class="preview-area">
			<VideoPreview showControls />
		</div>
		{#if compact}
			<nav class="style-tools flex items-center bg-secondary text-primary border-y border-color">
				<button
					type="button"
					class="mode"
					aria-pressed={!timelineOpen}
					onclick={() => (timelineOpen = false)}
				>
					<span class="material-icons text-lg">tune</span>{$LL.editor.style()}
				</button>
				<button
					type="button"
					class="mode"
					aria-pressed={timelineOpen}
					onclick={() => (timelineOpen = true)}
				>
					<span class="material-icons text-lg">view_timeline</span>{$LL.editor.timeline()}
				</button>
				{#if timelineOpen}
					<button
						type="button"
						class="material-icons size-11"
						aria-label={$LL.common.selectAll()}
						onclick={() => globalState.getStylesState.selectAllSubtitles()}>select_all</button
					>
					<button
						type="button"
						class="material-icons size-11"
						aria-label={$LL.editor.clearSelection()}
						use:androidBackButton={() => (timelineOpen = false)}
						onclick={() => globalState.getStylesState.clearSelection()}>deselect</button
					>
				{/if}
			</nav>
		{:else}
			<DiviseurRedimensionnable
				orientation="horizontal"
				bind:value={layout.upperSectionHeight}
				min={PROJECT_EDITOR_TIMELINE_HEIGHT.min}
				max={PROJECT_EDITOR_TIMELINE_HEIGHT.max}
				unit="percent"
			/>
		{/if}
		<div
			class="timeline-area"
			class:invisible={compact && !timelineOpen}
			inert={compact && !timelineOpen}
		>
			<Timeline />
		</div>
	</section>
</div>

<style>
	.preview-area,
	.timeline-area,
	.compact .work-area {
		display: contents;
	}
	.compact {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: var(--preview-height) auto auto minmax(0, 1fr);
		grid-template-areas: 'preview' 'divider' 'tools' 'editor';
	}
	.compact.landscape {
		grid-template-columns: minmax(0, 4fr) minmax(0, 5fr);
		grid-template-rows: auto minmax(0, 1fr);
		grid-template-areas: 'preview tools' 'preview editor';
	}
	.compact .preview-area {
		grid-area: preview;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	.compact .preview-area :global(#video-preview-section) {
		flex: 1;
	}
	.style-tools {
		grid-area: tools;
	}
	.mode {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		min-height: 2.75rem;
		font-size: 0.8rem;
	}
	.mode[aria-pressed='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	.compact .settings,
	.compact .timeline-area {
		grid-area: editor;
		min-width: 0;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	/* Les deux panneaux gardent leur géométrie même pendant la rotation. */
	.compact .timeline-area :global(.timeline-section) {
		height: auto !important;
	}
</style>
