<script lang="ts">
	import { clearSelection, selectAllSubtitles } from '$lib/editor/selection/selection';
	import { display } from '$lib/runes/display.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import LL from '$lib/i18n/i18n-svelte';
	import StyleLibrary from './StyleLibrary.svelte';
	import ClipInspector from '../videoEditor/ClipInspector.svelte';
	import {
		inspector,
		textSelection,
		isSubtitleLayer,
		textStyle
	} from '$lib/editor/selection/textSelection.svelte';
	import TransitionInspector from '../videoEditor/TransitionInspector.svelte';
	import StyleTarget from './StyleTarget.svelte';
	import {
		inspectedMedia,
		inspectedTransition
	} from '../../timeline/timelineAssetClipboard.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { studioLabels } from './studioLabels';
	import { onMount, untrack } from 'svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../../ResizableDivider.svelte';
	import StyleEditorSettings from './StyleEditorSettings.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import {
		DEFAULT_STYLE_PANEL_WIDTH,
		PROJECT_EDITOR_STYLE_SECTION_HEIGHTS,
		PROJECT_EDITOR_PANEL_WIDTHS,
		PROJECT_EDITOR_TIMELINE_HEIGHT
	} from '$lib/constants/projectEditor';

	const project = $derived(globalState.currentProject);
	const compact = $derived(display.compact);
	const media = $derived(project && inspectedMedia());
	const transition = $derived(project && !compact && inspectedTransition());
	const layer = $derived(project && textSelection(project).layer);
	const target = $derived(
		layer === 'ayah' ? 'ayah-container' : (layer ?? (media || transition ? 'global' : 'arabic'))
	);
	let width = $state(0);
	const right = $derived(inspector.open ?? true);

	$effect(() => {
		if (!project || compact) return;
		const state = project.projectEditorState.stylesEditor;
		const subtitle = isSubtitleLayer(project, target);
		if (target.startsWith('custom:') && !textStyle(project, target, 'text')) {
			textSelection(project).layer = undefined;
			return;
		}
		state.currentSelection = target === 'arabic' ? 'arabic' : subtitle ? 'translation' : 'global';
		if (subtitle && target !== 'arabic') state.currentSelectionTranslation = target;
		if (!subtitle && target !== 'global' && !untrack(() => state.scrollAndHighlight))
			state.scrollAndHighlight = target;
	});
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
	const libraryMax = $derived(
		Math.max(stylePanelMinWidth, Math.min(STYLE_PANEL_WIDTHS.max, width - (right ? 760 : 350)))
	);
	let displayedStylePanelWidth = $derived(
		Math.max(stylePanelMinWidth, Math.min(libraryMax, stylePanelWidth))
	);

	const inspectorMax = $derived(
		Math.max(
			300,
			Math.min(560, width - (inspector.libraryOpen ? displayedStylePanelWidth : 32) - 330)
		)
	);
	const inspectorWidth = $derived(Math.max(300, Math.min(layout.inspectorWidth, inspectorMax)));

	/** Ouvre la librairie de presets. */
	function openPresetLibrary() {
		globalState.presetLibrary.libraryOpen = true;
	}

	/** Ferme la librairie de presets. */
	function closePresetLibrary() {
		globalState.presetLibrary.libraryOpen = false;
	}

	const shortcuts = $derived(globalState.settings!.shortcuts.EDITING);
	onMount(() => {
		/** @returns {boolean} Only handle editing shortcuts in the active tab. */
		const enabled = () =>
			globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.Style;
		return ShortcutService.registerShortcuts([
			{
				key: shortcuts.SELECT_ALL_SUBTITLES,
				enabled,
				onKeyDown: () => selectAllSubtitles(globalState.currentProject!)
			},
			{
				key: shortcuts.TOGGLE_STYLE_LIBRARY,
				enabled: () => !compact && enabled(),
				onKeyDown: () => {
					inspector.libraryOpen = !inspector.libraryOpen;
				}
			},
			{
				key: shortcuts.TOGGLE_STYLE_INSPECTOR,
				enabled: () => !compact && enabled(),
				onKeyDown: () => {
					inspector.open = !right;
				}
			}
		]);
	});
</script>

<div
	class="style-editor flex-grow w-full max-w-full flex overflow-hidden h-full min-h-0"
	bind:clientWidth={width}
	class:compact
	class:landscape
	style:--preview-height={layout.stylePreviewHeight + '%'}
>
	{#if compact || inspector.libraryOpen}
		<section
			class="settings flex-shrink-0 h-full min-h-0 min-w-0 overflow-hidden flex flex-col lg:transition-[width] duration-200"
			style:width={compact ? undefined : displayedStylePanelWidth + 'px'}
			class:invisible={showingTimeline}
			inert={showingTimeline}
		>
			{#if compact}
				<StyleEditorSettings
					revealSettings={() => (timelineOpen = false)}
					{presetLibraryOpen}
					{openPresetLibrary}
					{closePresetLibrary}
				/>{:else if project}<StyleLibrary layer={target} />{/if}
		</section>
		{#if !compact}
			<DiviseurRedimensionnable
				orientation="vertical"
				bind:value={layout.stylePanelWidth}
				displayedValue={displayedStylePanelWidth}
				min={stylePanelMinWidth}
				max={libraryMax}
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
	{:else}
		<button
			class="rail"
			type="button"
			title={shortcutTitle($studioLabels.library(), shortcuts.TOGGLE_STYLE_LIBRARY.keys)}
			onclick={() => (inspector.libraryOpen = true)}
			><span class="material-icons-outlined">grid_view</span><span>{$studioLabels.library()}</span
			></button
		>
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
						onclick={() => selectAllSubtitles(globalState.currentProject!)}>select_all</button
					>
					<button
						type="button"
						class="material-icons size-11"
						aria-label={$LL.editor.clearSelection()}
						use:androidBackButton={() => (timelineOpen = false)}
						onclick={() => clearSelection(globalState.currentProject!)}>deselect</button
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
			<Timeline transitionsEnabled={!compact} />
		</div>
	</section>
	{#if !compact && project}
		{#if right}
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
				{#if transition}
					<TransitionInspector selected={transition}
						><StyleTarget layer="transition" /></TransitionInspector
					>
				{:else}<ClipInspector
						studio
						textLayer={target}
						selected={media && !layer ? media : undefined}
					/>{/if}
			</div>
		{:else}
			<button
				class="rail"
				type="button"
				title={shortcutTitle($touchTimeline.inspector(), shortcuts.TOGGLE_STYLE_INSPECTOR.keys)}
				onclick={() => (inspector.open = true)}
				><span class="material-icons-outlined">tune</span><span>{$touchTimeline.inspector()}</span
				></button
			>
		{/if}
	{/if}
</div>

<style>
	.rail {
		display: flex;
		flex-direction: column;
		align-items: center;
		width: 32px;
		padding-top: 10px;
		gap: 8px;
		color: var(--text-secondary);
		background: var(--bg-secondary);
		font-size: 12px;
	}
	.rail:hover {
		color: var(--accent-primary);
	}
	.rail span:last-child {
		writing-mode: vertical-rl;
	}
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
