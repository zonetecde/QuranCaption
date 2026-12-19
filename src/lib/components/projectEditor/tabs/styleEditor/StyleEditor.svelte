<script lang="ts">
	import { StylesEditorState } from '$lib/classes/project/ProjectEditorState.svelte';
	import WordTools from './WordTools.svelte';
	import WordList from './WordList.svelte';
	import WordInspector from './WordInspector.svelte';
	import { wordEditor } from '$lib/editor/styles/wordStyles.svelte';
	import { animationLabels } from '../animations/animationLabels';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import InspectorDock from '../../videoPreview/InspectorDock.svelte';
	import { clearSelection, selectAllSubtitles } from '$lib/editor/selection/selection';
	import { display } from '$lib/runes/display.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import LL from '$lib/i18n/i18n-svelte';
	import AnimationLibrary from '../animations/AnimationLibrary.svelte';
	import AnimationInspector from '../animations/AnimationInspector.svelte';
	import StyleLibrary from './StyleLibrary.svelte';
	import ClipInspector from '../videoEditor/ClipInspector.svelte';
	import {
		inspector,
		textSelection,
		textClipIds,
		isSubtitleLayer,
		textStyle
	} from '$lib/editor/selection/textSelection.svelte';
	import TransitionInspector from '../videoEditor/TransitionInspector.svelte';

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
	import { ProjectEditorTabs, isStyleWorkspace } from '$lib/classes/enums';
	import {
		DEFAULT_STYLE_PANEL_WIDTH,
		PROJECT_EDITOR_STYLE_SECTION_HEIGHTS,
		PROJECT_EDITOR_PANEL_WIDTHS,
		PROJECT_EDITOR_TIMELINE_HEIGHT
	} from '$lib/constants/projectEditor';

	const project = $derived(globalState.currentProject);
	const styles = $derived(project?.projectEditorState.stylesEditor ?? new StylesEditorState());
	const animations = $derived(
		project?.projectEditorState.currentTab === ProjectEditorTabs.Animations
	);
	const compact = $derived(display.compact);
	const media = $derived(project && inspectedMedia());
	const transition = $derived(project && !compact && inspectedTransition());
	const selection = $derived(project && textSelection(project));
	const layer = $derived(selection?.layer);
	const target = $derived(
		compact
			? animations && layer && ['global', 'overlay', 'video-frame'].includes(layer)
				? 'arabic'
				: (layer ?? 'arabic')
			: animations && layer === 'global'
				? 'arabic'
				: (layer ?? (media || transition ? 'global' : 'arabic'))
	);
	const listKey = $derived(compact ? 'compactWordList' : 'wordList');
	let width = $state(0);
	const inspectorKey = $derived(animations ? 'compactAnimationInspector' : 'compactStyleInspector');
	const controls = $derived(styles[inspectorKey]);
	const timelineKey = $derived(animations ? 'compactAnimationTimeline' : 'compactStyleTimeline');
	const timelineOpen = $derived(styles[timelineKey]);
	const words = $derived(
		project &&
			!animations &&
			isSubtitleLayer(project, target) &&
			(!compact || (!controls && !timelineOpen)) &&
			styles.libraryTab === 'effects' &&
			styles.effectCategory === 'word-by-word-highlight' &&
			!inspector.effectSearch
			? wordEditor(project)
			: undefined
	);
	const right = $derived(inspector.open ?? true);
	const hiddenScope = $derived.by(() => {
		if (!project || right || inspector.libraryOpen || !isSubtitleLayer(project, target))
			return $touchTimeline.inspector();
		const count = textClipIds(project, target).length;
		return count ? $touchTimeline.selectedClips({ count }) : $touchTimeline.global();
	});

	let previousTarget: string | undefined;
	$effect(() => {
		if (!project) return;
		const state = project.projectEditorState.stylesEditor;
		const subtitle = isSubtitleLayer(project, target);
		if (
			!compact &&
			previousTarget &&
			previousTarget !== target &&
			!animations &&
			!['overlay', 'surah-name', 'reciter-name'].includes(target) &&
			untrack(() => state.libraryTab) !== 'presets'
		)
			state.libraryTab = subtitle || target.startsWith('custom:') ? 'effects' : 'elements';
		previousTarget = target;
		inspector.effectKey = undefined;
		inspector.effectSearch = '';
		if (compact && !subtitle && state.selectedSubtitles.length) {
			textSelection(project).layer = 'arabic';
			return;
		}
		if (target.startsWith('custom:') && !textStyle(project, target, 'text')) {
			textSelection(project).layer = undefined;
			return;
		}
		state.currentSelection = target === 'arabic' ? 'arabic' : subtitle ? 'translation' : 'global';
		if (subtitle && target !== 'arabic') state.currentSelectionTranslation = target;
		if (!compact && !subtitle && target !== 'global' && !untrack(() => state.scrollAndHighlight))
			state.scrollAndHighlight = target;
	});
	const landscape = $derived(compact && display.orientation === 'landscape');
	const preview = PROJECT_EDITOR_STYLE_SECTION_HEIGHTS.preview;
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	$effect(() => {
		if (compact && !animations && styles.scrollAndHighlight) {
			styles.compactStyleTimeline = false;
			styles.compactStyleInspector = true;
		}
	});
	const showingTimeline = $derived(compact && timelineOpen);
	const STYLE_PANEL_WIDTHS = PROJECT_EDITOR_PANEL_WIDTHS.style;

	/** Ouverture de la librairie de presets. */
	let presetLibraryOpen = $derived(!animations && styles.libraryTab === 'presets');
	let stylePanelWidth = $derived(
		globalState.settings?.persistentUiState.projectEditorLayout.stylePanelWidth ??
			DEFAULT_STYLE_PANEL_WIDTH
	);
	let stylePanelMinWidth = $derived(
		presetLibraryOpen ? STYLE_PANEL_WIDTHS.expandedMin : STYLE_PANEL_WIDTHS.min
	);
	const libraryMax = $derived(
		Math.max(stylePanelMinWidth, Math.min(STYLE_PANEL_WIDTHS.max, width - (right ? 710 : 350)))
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
	const inspectorWidth = $derived(
		Math.max(300, Math.min(layout.inspectorWidth || width * 0.23, inspectorMax))
	);

	/** Ouvre la librairie de presets. */
	function openPresetLibrary() {
		styles.libraryTab = 'presets';
		styles.compactStyleInspector = false;
	}

	/** Ferme la librairie de presets. */
	function closePresetLibrary() {
		styles.libraryTab = 'effects';
	}

	const shortcuts = $derived(globalState.settings!.shortcuts.EDITING);
	onMount(() => {
		/** @returns {boolean} Only handle editing shortcuts in the active tab. */
		const enabled = () =>
			isStyleWorkspace(globalState.currentProject?.projectEditorState.currentTab);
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

<div class={compact ? 'contents' : 'flex flex-col min-h-0 flex-1 h-full w-full'}>
	<div
		class="style-editor flex-grow w-full max-w-full flex overflow-hidden min-h-0"
		class:h-full={compact}
		class:flex-1={!compact}
		bind:clientWidth={width}
		class:compact
		class:landscape
		style:--preview-height={layout.stylePreviewHeight + '%'}
	>
		{#if compact || inspector.libraryOpen}
			<section
				class="settings flex-shrink-0 h-full min-h-0 min-w-0 overflow-hidden flex flex-col"
				style:width={compact ? undefined : displayedStylePanelWidth + 'px'}
				class:invisible={showingTimeline}
				inert={showingTimeline ||
					(!compact &&
						(animations || styles.libraryTab !== 'elements') &&
						!!project &&
						!!layerFlags(project.content, target).locked)}
			>
				{#if compact && controls && project}
					{#if animations}
						<AnimationInspector layer={target} />
					{:else}
						<StyleEditorSettings
							layer={target}
							presetLibraryOpen={false}
							{openPresetLibrary}
							{closePresetLibrary}
						/>
					{/if}
				{:else if project && animations}<AnimationLibrary
						layer={target}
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
				title={shortcutTitle(
					presetLibraryOpen ? $studioLabels.library() : $studioLabels.seeEffects(),
					shortcuts.TOGGLE_STYLE_LIBRARY.keys
				)}
				onclick={() => (inspector.libraryOpen = true)}
				><span class="material-icons-outlined">grid_view</span><span>{$studioLabels.library()}</span
				></button
			>
		{/if}
		<section class="work-area relative flex-1 min-w-0 flex flex-col min-h-0">
			<div
				class="preview-area"
				class:editing-words={!!words}
				class:listing={!!words && styles[listKey]}
			>
				{#if words}
					<div
						class="word-overlay"
						style:height={compact ? undefined : layout.upperSectionHeight + '%'}
					>
						<WordTools {listKey} />
						{#if styles[listKey]}<WordList />{/if}
					</div>
				{/if}
				<VideoPreview showControls={!(compact && words && styles[listKey])} />
			</div>
			{#if compact}
				<nav class="style-tools flex items-center bg-secondary text-primary border-y border-color">
					<button
						type="button"
						class="mode"
						aria-pressed={!timelineOpen && !controls}
						onclick={() => {
							styles[timelineKey] = false;
							styles[inspectorKey] = false;
						}}
					>
						<span class="material-icons text-lg">tune</span>{animations
							? $animationLabels.title()
							: $LL.editor.style()}
					</button>
					<button
						type="button"
						class="mode"
						aria-pressed={!timelineOpen && controls}
						onclick={() => {
							styles[timelineKey] = false;
							styles[inspectorKey] = true;
						}}>{$touchTimeline.inspector()}</button
					>
					<button
						type="button"
						class="mode"
						aria-pressed={timelineOpen}
						onclick={() => (styles[timelineKey] = true)}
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
							use:androidBackButton={() => (styles[timelineKey] = false)}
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
					<InspectorDock
						>{#if words}<WordInspector
							/>{:else if animations && !media && target !== 'overlay' && target !== 'video-frame'}<AnimationInspector
								layer={target}
							/>{:else if transition}
							<TransitionInspector selected={transition} />
						{:else}<ClipInspector
								studio
								textLayer={target}
								selected={media && !layer ? media : undefined}
							/>{/if}</InspectorDock
					>
				</div>
			{:else}
				<button
					class="rail"
					type="button"
					title={shortcutTitle($touchTimeline.inspector(), shortcuts.TOGGLE_STYLE_INSPECTOR.keys)}
					onclick={() => (inspector.open = true)}
					><span class="material-icons-outlined">tune</span><span>{hiddenScope}</span></button
				>
			{/if}
		{/if}
	</div>
</div>

<style>
	.word-overlay {
		position: relative;
		display: flex;
		flex-direction: column;
		min-height: 0;
		z-index: 1;
	}
	.preview-area:not(.listing) .word-overlay {
		position: absolute;
		inset: 0 0 auto;
		pointer-events: none;
	}
	.compact .preview-area.editing-words {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
	}
	.compact .preview-area .word-overlay,
	.compact .editing-words :global(#video-preview-section) {
		position: relative;
		grid-area: 1 / 1;
		height: 100% !important;
	}
	.listing :global(#video-preview-section) {
		display: none;
	}

	:global(html:has(.style-editor:not(.compact))) {
		overflow-y: hidden;
	}
	.style-editor:not(.compact) :global(aside) {
		:global(:is(.overflow-y-auto, .overflow-x-auto, .scroll, .elements)) {
			&::-webkit-scrollbar {
				width: 4px;
				height: 3px;
			}
			&:hover {
				--panel-thumb: var(--text-thirdly);
			}
			&::-webkit-scrollbar-thumb {
				background-color: var(--panel-thumb, transparent);
			}
			&::-webkit-scrollbar-track {
				background-color: transparent;
			}
		}
	}

	.style-editor:not(.compact) .settings {
		container-type: size;
	}
	@container (width <= 365px) {
		.style-editor:not(.compact)
			:global(.library .style-control.style-control-number.style-control-direct) {
			display: flex;
			align-items: stretch;
		}
		.style-editor:not(.compact)
			:global(.library .style-control.style-control-number.style-control-direct > .style-heading) {
			display: flex;
		}
	}
	.style-editor:not(.compact) :global(.style-control-direct) {
		padding: 4px 0;
	}
	.style-editor:not(.compact) :global(.style-control-direct-header) {
		padding: 0;
		min-height: 23px;
	}

	.style-editor:not(.compact) :global(.style-control-direct-header > div) {
		gap: 3px;
		min-width: 0;
	}
	.style-editor:not(.compact) :global(.style-control-direct-header > div:first-child) {
		flex: 1;
	}
	.style-editor:not(.compact) :global(.style-control-direct-header span) {
		overflow-wrap: anywhere;
	}
	.style-editor:not(.compact) :global(.style-control-direct .style-info-trigger) {
		min-width: 14px;
		min-height: 16px;
		width: 14px;
		opacity: 0.6;
	}
	.style-editor:not(.compact) :global(.style-control-direct input[type='number']) {
		width: 62px;
		flex-shrink: 0;
		border: 1px solid var(--border-color);
		border-radius: 4px;
		background: var(--bg-primary);
		padding-inline: 5px;
	}
	.style-editor:not(.compact) {
		--inspector-action-width: 18px;
	}
	.style-editor:not(.compact) :global(button.reset),
	.style-editor:not(.compact) :global(.keyframe-controls button) {
		min-width: var(--inspector-action-width);
		min-height: 20px;
		width: var(--inspector-action-width);
		height: 20px;
	}
	.style-editor:not(.compact) :global(.keyframe-controls) {
		padding: 0;
		border: 0;
		background: transparent;
	}
	.style-editor:not(.compact) :global(.style-control-direct .style-control-direct-header) {
		padding: 0;
		min-height: 24px;
	}
	.style-editor:not(.compact) :global(.style-control-number .style-control-direct-body) {
		padding: 0;
	}
	.style-editor:not(.compact)
		:global(
			:is(.style-control-number, .inspector .inline-field):not(
				.style-control-direct-mixed,
				.style-control-direct-overridden
			)
		) {
		display: grid;
		grid-template-columns: minmax(0, 1.1fr) minmax(98px, 1.4fr) auto;
		align-items: center;
		gap: 3px;
	}
	.style-editor:not(.compact)
		:global(
			:is(.style-control-number, .inspector .inline-field):not(
					.style-control-direct-mixed,
					.style-control-direct-overridden
				)
				> .style-heading
		) {
		display: contents;
	}
	.style-editor:not(.compact)
		:global(:is(.style-control-number, .inline-field) > .style-heading > div:last-child) {
		order: 1;
	}
	.style-editor:not(.compact) :global(.style-control-direct-body .style-color-picker) {
		min-width: 0;
	}
	.style-editor:not(.compact) :global(.style-control-direct input[data-custom-dimension]) {
		width: 40%;
	}
	.style-editor:not(.compact) :global(.style-control-direct select) {
		min-width: 0;
	}

	.style-editor:not(.compact)
		:global(.style-control-direct-header > div:first-child > span:first-child) {
		display: none;
	}
	.style-editor:not(.compact) :global(.style-control-direct-header .text-sm) {
		font-size: 12px;
	}
	.style-editor:not(.compact) :global(.style-control-direct-body) {
		padding: 0;
		margin: 0;
	}
	.style-editor:not(.compact)
		:global(
			.style-control-direct-body input:not([type='range'], [type='checkbox'], [type='color'])
		),
	.style-editor:not(.compact) :global(.style-control-direct-body select) {
		height: 27px;
		font-size: 12px;
		padding-block: 2px;
	}
	.style-editor:not(.compact) :global(.style-control-direct-body p) {
		padding: 3px 0;
	}
	.style-editor:not(.compact) :global(.style-control-groups) {
		gap: 0;
	}
	.style-editor:not(.compact) :global(.style-control-group-heading) {
		padding-top: 5px;
	}

	.style-editor:not(.compact) :global(.style-control:not(:hover, :focus-within) button.reset),
	.style-editor:not(.compact)
		:global(.style-control:not(:hover, :focus-within) .style-info-trigger),
	.style-editor:not(.compact) :global(.property:not(:hover, :focus-within) .reset),
	.style-editor:not(.compact) :global(summary:not(:hover, :focus-within) .reset),
	.style-editor:not(.compact)
		:global(.library section > div:first-child:not(:hover, :focus-within) .reset) {
		opacity: 0;
	}
	.style-editor:not(.compact) :global(.style-control-direct) {
		border: 0;
	}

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
	.compact .settings {
		container-type: size;
		background: var(--bg-secondary);
	}
	.compact :global([data-word-tools]) {
		padding-block: 4px;
	}
	.compact :global([data-word-tools] button) {
		min-width: 38px;
		min-height: 36px;
		justify-content: center;
	}
	.compact :global([data-word-list]),
	.compact :global([data-word-list] article) {
		padding: 4px 8px;
	}
	.compact :global([data-word-list] header) {
		margin-bottom: 0;
	}
	.compact :global([data-word-list] button[data-word]) {
		touch-action: pan-y;
	}
	.compact .settings :global(.section-title:disabled) {
		opacity: 1;
	}
	.compact .settings :global(.inspector > [data-slot]) {
		flex: none;
		overflow: visible;
	}
	.compact .settings :global(.inspector > .lanes) {
		flex-shrink: 0;
		max-height: 135px;
	}
	.compact .settings :global(.inspector) {
		overflow-x: hidden;
	}
	.compact .settings :global(.inspector [data-slot] button.material-icons-outlined),
	.compact .settings :global(.library .chip) {
		min-height: 36px;
		min-width: 36px;
	}
	.compact .settings :global([data-word-inspector]) {
		padding-inline: 0;
	}
	.compact .settings :global(.inspector),
	.compact .settings :global(.library) {
		overflow-y: auto;
	}
	.compact .settings :global(.library > :is(.categories, .timing, nav, footer)) {
		flex-shrink: 0;
	}
	.compact .settings :global(.library > .overflow-y-auto) {
		flex: none;
		overflow: visible;
	}
	.compact .settings :global(.library .style-control-list) {
		scroll-margin-top: 85px;
	}
	.compact .settings :global(.library > nav) {
		position: sticky;
		top: 0;
		z-index: 4;
		margin-block-start: 6px;
		box-shadow: 0 0 0 6px var(--bg-secondary);
	}
	.compact .settings :global(.library > nav button),
	.compact .settings :global(.timing button),
	.compact .settings :global(.categories button) {
		min-height: 38px;
		font-size: 12px;
	}
	.compact .settings :global(.library > .categories) {
		padding: 6px 8px;
		gap: 4px;
	}
	.compact .settings :global(.library .categories button) {
		background: var(--bg-primary);
		border-radius: 7px;
	}
	.compact .settings :global(.library .categories button[aria-pressed='true']) {
		background: var(--bg-accent);
	}
	.compact .settings :global(.targets :is(select, .composition)) {
		height: 38px;
	}
	.compact .settings :global(.library :is(button.card, button.sample)) {
		user-select: none;
		touch-action: pan-y;
	}
	.compact .settings :global(.library :is(button.card, button.sample) img) {
		pointer-events: none;
	}
	.compact .settings :global(.library .star) {
		opacity: 1;
		width: 27px;
		height: 27px;
	}
	.compact .settings :global(.library .manage) {
		position: static;
		opacity: 1;
		justify-content: space-around;
	}
	.compact .settings :global(.library .relative:has(.manage) .card) {
		height: auto;
	}
	.compact .settings :global(.library .icon) {
		min-height: 36px;
	}
	.compact .settings :global(.elements) {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
		padding: 8px;
		font-size: 12px;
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
		min-width: 0;
		overflow-wrap: anywhere;
	}
	@container (365px < width < 395px) {
		.compact .settings :global(.library [data-effect-group] .cards:not(.many)) {
			grid-template-columns: repeat(5, minmax(0, 1fr));
		}
	}
	@container (height < 310px) {
		.compact .settings :global(.library > nav) {
			position: static;
		}
	}
	.compact .style-tools:has([aria-label]) .mode span {
		display: none;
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

	.style-editor:not(.compact) :global(.inspector .style-control-list) {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 6px 0 16px;
	}
	.style-editor:not(.compact) :global(.inspector .style-control-direct-header .text-sm) {
		font-size: 13px;
		font-weight: 400;
		color: var(--text-secondary);
	}
	.style-editor:not(.compact) :global(.inspector .style-control-direct) {
		padding: 0;
		min-height: 34px;
	}
	.style-editor:not(.compact) :global(.inspector .style-control-direct-body) {
		min-width: 0;
	}
	.style-editor:not(.compact)
		:global(
			.inspector
				.style-control-direct-body
				:is(select, input:not([type='range'], [type='checkbox']))
		) {
		height: 33px;
		font-size: 13px;
		border-radius: 6px;
	}
	.style-editor:not(.compact)
		:global(.inspector .style-control-direct-header .style-info-trigger:not(:focus-visible)) {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.style-editor:not(.compact)
		:global(
			.style-control-direct:not(:hover, :focus-within)
				.keyframe-controls:not(:has(.keyframe-nav, [aria-pressed='true']))
		) {
		opacity: 0.25;
	}
	.style-editor:not(.compact) :global(.inspector .embedded > details) {
		margin-inline: 16px;
	}
	.style-editor:not(.compact) :global(.inspector .embedded > details:first-child) {
		border-top: 0;
	}
	.style-editor:not(.compact) :global(.inspector .embedded .row-actions) {
		margin-inline-start: 0;
	}
	.style-editor:not(.compact) :global(.inspector .embedded .row-actions:empty) {
		width: calc(2 * var(--inspector-action-width));
	}
	.style-editor:not(.compact) :global(.inspector .embedded .number) {
		min-height: 33px;
		width: 62px;
	}
	.style-editor:not(.compact) :global(.inspector .embedded .caption) {
		width: 32%;
	}
	.style-editor:not(.compact) :global(.inspector .embedded :is(.property, .options)) {
		min-height: 44px;
		padding-inline: 0;
		font-size: 13px;
	}
	.style-editor:not(.compact) :global(.inspector .embedded .property:has(.alignment) .caption) {
		width: 40%;
	}
	.style-editor:not(.compact) :global(.inspector summary) {
		min-height: 46px;
		font-size: 14px;
	}
	.style-editor:not(.compact) :global(.inspector .style-control-groups > details:first-child) {
		border-top: 0;
	}
	.style-editor:not(.compact)
		:global(
			.inspector .style-control-groups > .style-control-group:only-child .style-control-list
		) {
		padding-block: 10px;
	}
	.style-editor:not(.compact) :global(.inspector .style-control-direct-body input[type='color']) {
		border-radius: 50%;
		width: 30px;
		flex: none;
		overflow: hidden;
		padding: 0;
	}
	.style-editor:not(.compact)
		:global(
			.inspector .style-control-direct-body input[type='color']::-webkit-color-swatch-wrapper
		) {
		padding: 0;
	}
	.style-editor:not(.compact)
		:global(.inspector .style-control-direct-body input[type='color']::-webkit-color-swatch) {
		border: 0;
	}
</style>
