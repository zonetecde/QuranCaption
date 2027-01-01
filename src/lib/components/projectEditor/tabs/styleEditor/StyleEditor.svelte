<script lang="ts">
	import { setCardMenu, type CardActions } from '../cardPreview';

	import { workspaceWidths } from '$lib/constants/projectEditor';
	import TimelineRow from '../../TimelineRow.svelte';
	import PublishForm from './presets/components/PublishForm.svelte';
	import CollapsedPanel from '../../CollapsedPanel.svelte';
	import { StylesEditorState } from '$lib/classes/project/ProjectEditorState.svelte';
	import WordTools from './WordTools.svelte';
	import WordList from './WordList.svelte';
	import LibraryHeader from './LibraryHeader.svelte';
	import AnimationStack from '../animations/AnimationStack.svelte';
	import { wordEditor } from '$lib/editor/styles/wordStyles.svelte';

	import InspectorDock from '../../videoPreview/InspectorDock.svelte';
	import { editionLabel } from '$lib/i18n/languageOptions';
	import { chooseTarget } from './StyleTarget.svelte';
	import type { Lane } from '../../timeline/timelineLanes';
	import { clearSelection, selectAllSubtitles } from '$lib/editor/selection/selection';
	import { display } from '$lib/runes/display.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';

	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import LL from '$lib/i18n/i18n-svelte';
	import EnvironmentPanel from '../animations/EnvironmentPanel.svelte';
	import CameraPanel from '../animations/CameraPanel.svelte';
	import ScreenInspector from '../animations/ScreenInspector.svelte';
	import { studioFamily } from '../animations/animationUi.svelte';
	import AnimationLibrary from '../animations/AnimationLibrary.svelte';
	import AnimationInspector from '../animations/AnimationInspector.svelte';
	import StyleLibrary from './StyleLibrary.svelte';
	import ClipInspector from '../videoEditor/ClipInspector.svelte';
	import {
		inspector,
		textSelection,
		usesTimelineSelection,
		textClipIds,
		selectedTextLayers,
		timelineAssetSelection,
		isSubtitleLayer,
		lastSubtitleLayer,
		textStyle
	} from '$lib/editor/selection/textSelection.svelte';
	import TransitionInspector from '../videoEditor/TransitionInspector.svelte';

	import { inspectedMedia, studioInspector } from '../../timeline/timelineAssetClipboard.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { studioLabels } from './studioLabels';
	import { onMount, setContext, untrack } from 'svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../../ResizableDivider.svelte';
	import TextScope from '../videoEditor/TextScope.svelte';
	import StyleEditorSettings from './StyleEditorSettings.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectEditorTabs, TrackType, isStyleWorkspace } from '$lib/classes/enums';
	const project = $derived(globalState.currentProject);
	const styles = $derived(project?.projectEditorState.stylesEditor ?? new StylesEditorState());
	const animations = $derived(
		project?.projectEditorState.currentTab === ProjectEditorTabs.Animations
	);
	const screen = $derived(animations && styles.screenMode && styles.animationTab === 'animation');
	const compact = $derived(display.compact);
	const media = $derived(project && inspectedMedia(true));
	const inspected = $derived(studioInspector());
	const selection = $derived(project && textSelection(project));
	const layer = $derived(selection?.layer);
	const target = $derived(
		animations && (layer === 'global' || (!compact && !layer && (media || inspected)))
			? lastSubtitleLayer(project!)
			: compact
				? animations && layer && !isSubtitleLayer(project!, layer) && !layer.startsWith('custom:')
					? 'arabic'
					: (layer ?? 'arabic')
				: (layer ?? (media || inspected ? 'global' : 'arabic'))
	);
	const listKey = $derived(compact ? 'compactWordList' : 'wordList');
	let height = $state(0);
	const inspectorKey = $derived(animations ? 'compactAnimationInspector' : 'compactStyleInspector');
	const controls = $derived(styles[inspectorKey]);

	let cardMenu: ReturnType<typeof ContextMenu>;
	let actions = $state.raw<CardActions>();
	setCardMenu((event, next) => {
		actions = next;
		cardMenu.show(event);
	});
	const videoMotion = $derived(animations && project && studioFamily(project) < -1);
	const layers = $derived(!!project?.projectEditorState.videoPreview.showLayers);
	/** @returns {void} Retour au catalogue, sans modifier la sélection ou la portée des clips. */
	export function back(): void {
		if (!project) return;
		project.projectEditorState.videoPreview.showLayers = false;
		styles[inspectorKey] = false;
	}
	setContext('studio-back', back);

	/** @param {Lane} lane Piste touchée sur mobile.
	 * @returns {void} Cible toute la piste, indépendamment du dernier clip sélectionné. */
	function selectTrack({ track, edition }: Lane): void {
		if (!project) return;
		clearSelection(project);
		let id = edition?.name ?? 'arabic';
		if (track.type === TrackType.Video) id = 'global';
		else if (track.type === TrackType.CustomClip) {
			const clip =
				track.getCurrentClip(project.projectEditorState.timeline.cursorPosition) ?? track.clips[0];
			if (!clip) return;
			textSelection(project).localText = false;
			id = 'custom:' + clip.id;
		} else if (track.type !== TrackType.Subtitle) return;
		if (id === 'global' || layers || videoMotion || !isSubtitleLayer(project, target)) back();
		chooseTarget(id, target);
	}

	/** @returns {void} Affiche les calques près du lecteur, même si l’inspecteur était replié. */
	function toggleLayers(): void {
		if (!project) return;
		if (!compact) inspector.open = true;
		project.projectEditorState.videoPreview.showLayers = !layers;
	}
	const words = $derived(
		project &&
			!animations &&
			isSubtitleLayer(project, target) &&
			(!compact || controls) &&
			!layers &&
			styles.currentPanel === 'effect' &&
			styles.libraryTab === 'effects' &&
			styles.effectCategory === 'word-by-word-highlight'
			? wordEditor(project)
			: undefined
	);
	const publishing = $derived(globalState.presetLibrary.publishMode && !animations);
	const right = $derived(publishing || (inspector.open ?? true));
	const hiddenScope = $derived.by(() => {
		if (!project || right || inspector.libraryOpen || !isSubtitleLayer(project, target))
			return $touchTimeline.inspector();
		const count = textClipIds(project, target).length;
		return count ? $touchTimeline.selectedClips({ count }) : $touchTimeline.global();
	});

	let previousTarget: string | undefined;
	// Synchroniser la cible avant que le panneau ne valide la rubrique demandée.
	$effect.pre(() => {
		if (!project) return;
		const state = project.projectEditorState.stylesEditor;
		const subtitle = isSubtitleLayer(project, target);
		if (
			!compact &&
			previousTarget &&
			previousTarget !== target &&
			!animations &&
			target !== 'global' &&
			untrack(() => state.libraryTab) !== 'presets'
		)
			state.libraryTab = 'effects';
		previousTarget = target;
		inspector.effectKey = undefined;

		if (compact && !subtitle && state.selectedSubtitles.length) {
			textSelection(project).layer = 'arabic';
			return;
		}
		if (target.startsWith('custom:') && !textStyle(project, target, 'text')) {
			textSelection(project).layer = undefined;
			return;
		}
		if (subtitle) textSelection(project).lastSubtitleLayer = target;
		state.currentSelection = target === 'arabic' ? 'arabic' : subtitle ? 'translation' : 'global';
		if (subtitle && target !== 'arabic') state.currentSelectionTranslation = target;
		if (!subtitle && target !== 'global' && !untrack(() => state.scrollAndHighlight))
			state.scrollAndHighlight = target;
	});
	const landscape = $derived(compact && display.orientation === 'landscape');
	const splitKey = $derived(landscape ? 'videoPreviewWidthPercent' : 'videoPreviewHeightPercent');
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const grid = $derived(workspaceWidths(layout, display.width));
	$effect(() => {
		if (compact && !animations && styles.scrollAndHighlight) {
			styles.compactStyleInspector = true;
		}
	});
	let animationInspector = $state<ReturnType<typeof AnimationInspector>>();
	// Une sélection dans la timeline ramène au texte si les réglages ouverts concernent la vidéo.
	$effect.pre(() => {
		if (!compact || !project || !timelineAssetSelection.current?.layers) return;
		const motion = animations;
		untrack(() => {
			if (videoMotion) {
				styles.animationTab = 'timing';
				back();
			} else if (
				!motion &&
				['video', 'overlay', 'misc', 'elements'].includes(styles.currentPanel)
			) {
				styles.libraryTab = 'effects';
				styles.currentPanel = 'essentials';
				back();
			} else if (layers) back();
		});
	});
	const presetLibraryOpen = $derived(!animations && styles.libraryTab === 'presets');
	// Laisser deux pistes accessibles et de la place aux réglages, même sur un petit écran.
	const minTimeline = $derived(Math.min(landscape ? 46 : 27, (174 * 100) / Math.max(1, height)));
	const timelineKey = $derived(landscape ? 'styleLandscapeTimeline' : 'styleTimeline');
	const maxSplit = $derived(landscape ? 60 : 64 - minTimeline);
	const split = $derived(
		Math.min(maxSplit, Math.max(landscape ? 34 : 22, layout[splitKey] || (landscape ? 46 : 30)))
	);
	const maxTimeline = $derived(landscape ? 60 : 64 - split);
	const timelineSize = $derived(
		Math.min(maxTimeline, Math.max(minTimeline, layout[timelineKey] || (landscape ? 50 : 23)))
	);

	const scopeLayers = $derived(
		project && !videoMotion && isSubtitleLayer(project, target)
			? selectedTextLayers(project, target)
			: []
	);
	const count = $derived(
		scopeLayers.reduce((sum, id) => sum + textClipIds(project!, id).length, 0)
	);
	const scopeLabel = $derived.by(() => {
		if (!scopeLayers.length) return $LL.status.video();
		if (scopeLayers.length > 1)
			return scopeLayers.includes('arabic')
				? $LL.editor.subtitles() + ' + ' + $LL.editor.translations()
				: $LL.editor.translations();
		if (target === 'arabic')
			return project?.kind === 'recitation' ? $LL.editor.arabic() : $LL.editor.subtitles();
		const editions = globalState.getProjectTranslation.addedTranslationEditions;
		const edition = editions.find((item) => item.name === target);
		if (!edition) return $LL.editor.translation();
		const duplicate = editions.some(
			(item) => item !== edition && item.language === edition.language
		);
		return duplicate
			? editionLabel(edition.language, edition.author)
			: edition.language || edition.author;
	});
	/** Ouvre la librairie de presets. */
	function openPresetLibrary() {
		styles.libraryTab = 'presets';
		styles.compactStyleInspector = true;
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

<ContextMenu bind:this={cardMenu}>
	{#if actions}
		<Item disabled={!actions.remove} onclick={actions.remove}>
			<span class="material-icons-outlined" aria-hidden="true">remove_circle_outline</span>
			{$LL.common.remove()}
		</Item>
		<Item onclick={actions.inspect}>
			<Icon name="SlidersHorizontal" />
			{$touchTimeline.inspector()}
		</Item>
	{/if}
</ContextMenu>

{#snippet properties(mobile: boolean)}
	<InspectorDock external>
		{#if inspected}
			{#if 'transition' in inspected}
				<TransitionInspector selected={inspected} />
			{:else}
				<ClipInspector studio selected={inspected} />
			{/if}
		{:else if animations && (videoMotion || mobile || !['overlay', 'video-frame', 'audio-visualizer'].includes(target))}
			<div class="motion-detail">
				<AnimationInspector bind:this={animationInspector} layer={target}>
					{#snippet children(hasResults, editing, hasChoice, name)}
						{#if !editing}
							{#key project && studioFamily(project)}
								<AnimationLibrary layer={target} {hasResults} {hasChoice} {name} />
							{/key}
						{:else if styles.animationTab === 'camera' && styles.environmentTab}
							<EnvironmentPanel controls />
						{:else if styles.animationTab === 'cameraMotion'}
							<CameraPanel layer={target} controls />
						{:else if screen}<ScreenInspector />{/if}
					{/snippet}
				</AnimationInspector>
			</div>
		{:else if presetLibraryOpen || (styles.libraryTab === 'elements' && styles.currentPanel === 'elements' && target === 'global')}
			<StyleLibrary layer={target} />
		{:else if mobile && project}
			<StyleEditorSettings
				layer={target}
				presetLibraryOpen={false}
				{openPresetLibrary}
				{closePresetLibrary}
			/>
		{:else}
			<ClipInspector studio textLayer={target} />
		{/if}
	</InspectorDock>
{/snippet}

<div
	class="style-editor flex-col h-full flex-grow w-full max-w-full flex overflow-hidden min-h-0"
	class:timeline-layout={!compact}
	class:h-full={compact}
	class:flex-1={!compact}
	bind:clientHeight={height}
	class:compact
	class:landscape
	style:--preview-height={split + '%'}
	style:--timeline-size={timelineSize + '%'}
>
	{#snippet returnButton()}
		<button
			type="button"
			class="mode"
			title={$LL.common.back()}
			aria-label={$LL.common.back()}
			onclick={back}
			use:androidBackButton={back}
		>
			<span class="material-icons-outlined rtl:rotate-180">arrow_back</span>
		</button>
	{/snippet}
	{#snippet modes()}
		<div class="modes" class:inlineModes={compact}>
			{#if compact && layers}
				{@render returnButton()}
			{:else}
				<button
					type="button"
					class="mode layers"
					data-command="TOGGLE_LAYERS"
					onclick={toggleLayers}
					aria-pressed={layers}
					title={shortcutTitle(
						$LL.settings.shortcutAction.TOGGLE_LAYERS(),
						globalState.settings?.shortcuts.VIDEO_PREVIEW.TOGGLE_LAYERS.keys
					)}
					aria-label={$LL.settings.shortcutAction.TOGGLE_LAYERS()}
				>
					<span class="material-icons-outlined">layers</span>
					{#if !compact}<span>{$LL.settings.shortcutAction.TOGGLE_LAYERS()}</span>{/if}
				</button>
			{/if}
		</div>
	{/snippet}
	<div class="contents">
		{#if compact || inspector.libraryOpen}
			<section
				class="panel-start settings flex-shrink-0 h-full min-h-0 min-w-0 overflow-hidden flex flex-col"
				style:width={compact ? undefined : grid.left + 'px'}
			>
				{#if project && animations}
					<LibraryHeader
						layer={target}
						animations
						modes={compact ? modes : undefined}
						openFirst={animationInspector?.openFirst}
					/>
				{:else if project}
					<StyleEditorSettings
						navigation
						modes={compact ? modes : undefined}
						layer={target}
						presetLibraryOpen={false}
						{openPresetLibrary}
						{closePresetLibrary}
					/>
				{/if}
				{#if compact && (controls || layers) && project}
					{#if !layers}<span use:androidBackButton={back}></span>{/if}
					{@render properties(true)}
				{/if}
			</section>
			{#if !compact}
				<DiviseurRedimensionnable
					orientation="vertical"
					onMinimize={() => (inspector.libraryOpen = false)}
					class="split-start"
					bind:value={() => grid.left, (value) => grid.setLeft(value)}
					min={220}
					max={grid.leftMax}
					dataTestId="style-panel-resizer"
				/>
			{/if}
		{:else}
			<CollapsedPanel
				icon="grid_view"
				label={$studioLabels.library()}
				title={shortcutTitle(
					presetLibraryOpen ? $studioLabels.library() : $studioLabels.seeEffects(),
					shortcuts.TOGGLE_STYLE_LIBRARY.keys
				)}
				onclick={() => (inspector.libraryOpen = true)}
			/>
		{/if}
		<section class="panel-center work-area relative flex-1 min-w-0 flex flex-col min-h-0">
			{#if !compact}
				<nav class="style-tools text-primary" aria-label={$touchTimeline.inspector()}>
					{#if !videoMotion && !layers && project && usesTimelineSelection(project)}
						<TextScope layer={target} />
					{/if}
					{@render modes()}
				</nav>
			{/if}
			<div
				class="preview-area workspace-viewer relative"
				class:editing-words={!!words}
				class:listing={!!words && styles[listKey]}
			>
				{#if words}
					<div
						class="word-overlay"
						style:height={compact ? undefined : styles[listKey] ? '100%' : 'calc(100% - 76px)'}
					>
						<WordTools {listKey} />
						{#if styles[listKey]}<WordList />{/if}
					</div>
				{/if}
				<VideoPreview showControls={!(compact && words && styles[listKey])} />
			</div>
			{#if project && (animations || target !== 'global')}
				<AnimationStack layer={target} {animations} />
			{/if}
		</section>
		{#if !compact && project}
			{#if right}
				<DiviseurRedimensionnable
					orientation="vertical"
					onMinimize={publishing ? undefined : () => (inspector.open = false)}
					reverse
					class="split-end"
					bind:value={() => grid.right, (value) => grid.setRight(value)}
					min={250}
					max={grid.rightMax}
					dataTestId="inspector-resizer"
				/>
				<div class="panel-end shrink-0 min-h-0 bg-secondary" style:width={grid.right + 'px'}>
					{#if publishing}<PublishForm />{/if}
					<div class="h-full" hidden={publishing}>
						{@render properties(false)}
					</div>
				</div>
			{:else}
				<CollapsedPanel
					right
					icon="tune"
					label={hiddenScope}
					title={shortcutTitle($touchTimeline.inspector(), shortcuts.TOGGLE_STYLE_INSPECTOR.keys)}
					onclick={() => (inspector.open = true)}
				/>
			{/if}
		{/if}
	</div>
	{#if compact}
		<DiviseurRedimensionnable
			orientation={landscape ? 'vertical' : 'horizontal'}
			bind:value={layout[splitKey]}
			displayedValue={split}
			min={landscape ? 34 : 22}
			max={maxSplit}
			unit="percent"
			dataTestId="style-preview-resizer"
		/>
		<DiviseurRedimensionnable
			orientation="horizontal"
			reverse={landscape}
			bind:value={layout[timelineKey]}
			displayedValue={timelineSize}
			min={minTimeline}
			max={maxTimeline}
			unit="percent"
			dataTestId="style-timeline-resizer"
		/>
	{/if}
	{#snippet studioScope()}
		{#if target.startsWith('custom:') && !videoMotion}
			<TextScope layer={target} />
		{:else}
			<div class="studio-scope" aria-live="polite">
				<span class="material-icons-outlined" aria-hidden="true"
					>{!scopeLayers.length
						? 'videocam'
						: target === 'arabic'
							? 'subtitles'
							: 'translate'}</span
				>
				<bdi class="truncate">{scopeLabel}</bdi>
				{#if count > 0}<strong>{$touchTimeline.selectedClips({ count })}</strong>{/if}
			</div>
		{/if}
	{/snippet}
	<TimelineRow>
		<div class="timeline-area">
			<Timeline
				transitionsEnabled={!compact}
				studioScope={compact ? studioScope : undefined}
				onTrackSelect={compact ? selectTrack : undefined}
			/>
		</div>
	</TimelineRow>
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
		inset: 14px 0 auto;
		pointer-events: none;
	}
	.compact .preview-area:not(.listing) .word-overlay {
		inset: 0;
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
		:global(.style-control-direct:is(.style-control-number, .inspector .inline-field)) {
		display: grid;
		grid-template-columns: minmax(0, 1.1fr) minmax(98px, 1.4fr) auto;
		align-items: center;
		gap: 3px;
	}
	.style-editor:not(.compact)
		:global(
			.style-control-direct:is(.style-control-number, .inspector .inline-field) > .style-heading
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

	.timeline-area,
	.compact .work-area {
		display: contents;
	}
	.compact {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: var(--preview-height) 14px var(--timeline-size) 14px minmax(0, 1fr) auto;
		grid-template-areas: 'preview' 'divider' 'timeline' 'resizer' 'editor' 'stack';
	}
	.compact.landscape {
		grid-template-columns: var(--preview-height) 14px minmax(0, 1fr);
		grid-template-rows: calc(100% - var(--timeline-size) - 14px) 14px minmax(0, 1fr) auto;
		grid-template-areas: 'preview divider editor' 'resizer divider editor' 'timeline divider editor' 'timeline divider stack';
	}
	.compact :global([data-testid='style-preview-resizer']) {
		grid-area: divider;
	}
	.compact :global([data-testid='style-timeline-resizer']) {
		grid-area: resizer;
	}
	.compact > :global(.resizable-divider) {
		display: grid;
		place-items: center;
		width: 100%;
		height: 100%;
		background: var(--bg-primary);
		border-block: 1px solid var(--border-color);
	}
	.compact > :global(.resizable-divider::after) {
		content: '';
		width: 48px;
		height: 5px;
		border-radius: 8px;
		background: var(--text-thirdly);
	}
	.compact > :global(.resizable-divider:is(.active, :focus-visible)::after) {
		background: var(--accent-primary);
	}
	.compact.landscape > :global(.resizable-divider.vertical::after) {
		width: 5px;
		height: 40px;
	}
	.studio-scope {
		display: flex;
		flex: 1;
		align-items: center;
		min-width: 0;
		gap: 6px;
		padding-inline: 5px;
		font-size: 13px;
		font-weight: 600;
		color: var(--text-primary);
	}
	.studio-scope span {
		font-size: 18px;
	}
	.studio-scope strong {
		border-radius: var(--ui-radius);
		padding: 4px 8px;
		font-size: 12px;
		color: var(--accent-primary);
		background: color-mix(in srgb, currentColor 14%, transparent);
		white-space: nowrap;
	}
	@media (max-width: 360px) {
		.studio-scope span {
			display: none;
		}
		.studio-scope strong {
			padding-inline: 5px;
			font-size: 11px;
		}
	}
	.compact .settings {
		position: relative;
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
	.compact .settings :global(.inspector),
	.compact .settings :global(.library) {
		overflow-y: auto;
	}
	.compact .settings :global(.library > :is(.categories, .timing, nav, footer)) {
		flex-shrink: 0;
	}
	.compact .settings :global(.library > .overflow-y-auto),
	.compact .settings :global(.library > .scope + .contents > .overflow-y-auto) {
		flex: none;
		overflow: visible;
	}
	.compact .settings :global(.library .style-control-list) {
		scroll-margin-top: 85px;
	}
	.compact
		.settings
		:global(
			:is(.style-control-number, .inline-field):is(
				.style-control-direct-overridden,
				.style-control-direct-mixed
			)
		) {
		grid-template-columns: minmax(0, 1fr);
		row-gap: 0;
		padding-block-end: 8px;
	}
	.compact
		.settings
		:global(:is(.style-control-direct-overridden, .style-control-direct-mixed) .style-heading) {
		flex-wrap: wrap;
	}
	.compact .settings :global(.style-control-direct button.reset) {
		width: 2.25rem;
		height: 2.25rem;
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
	.compact .settings :global(.catalogue > header) {
		padding-block: 5px 0;
		gap: 5px;
	}
	.compact .settings :global(.catalogue .targets) {
		padding-bottom: 5px;
	}
	.compact .settings :global(.targets .switcher) {
		padding: 2px;
	}
	.compact .settings :global(.targets .target) {
		min-height: 32px;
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
		min-height: 40px;
		display: flex;
		align-items: center;
		gap: 4px;
		padding-inline: 10px;
		min-width: 0;
		background: var(--bg-secondary);
		border-block-end: 1px solid var(--border-color);
		flex: none;
	}
	.mode {
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		min-height: 36px;
		min-width: 36px;
		padding: 4px 8px;
		gap: 6px;
		border-radius: 6px;
		font-size: 12px;
	}
	.style-editor:not(.compact) .mode:hover,
	.mode[aria-pressed='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	.modes {
		display: flex;
		gap: 4px;
		margin-inline-start: auto;
	}
	.modes .material-icons-outlined {
		font-size: 19px;
	}
	.style-tools :global(.scope) {
		min-width: 0;
		margin: 3px 0;
	}
	.style-tools :global(.scope button) {
		font-size: 12px;
		line-height: 1.2;
		min-height: 27px;
	}
	.modes.inlineModes .mode {
		width: 38px;
		height: 36px;
		background: var(--bg-accent);
		border: 1px solid var(--border-color);
		border-radius: var(--ui-radius);
	}
	.style-editor {
		--studio-pad: clamp(12px, 4.7cqw, 19px);
	}
	.panel-end {
		container-type: size;
	}
	.style-editor :global(.studio-search) {
		padding: var(--studio-pad) var(--studio-pad) 4px;
		flex: none;
	}
	.style-editor :global(.studio-search input) {
		text-overflow: ellipsis;
	}
	.compact :global(.studio-search) {
		padding-block-start: 9px;
	}

	.style-editor :global(.studio-presets) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding-bottom: 11px;
		font-size: 13px;
		line-height: 18px;
		font-weight: 600;
	}
	.style-editor :global(.library .cards:not(.mixes) :is(.card .truncate, .tile .caption)) {
		min-height: 28px;
		align-content: center;
		line-height: 14px;
		padding: 4px;
	}
	@container (width < 330px) {
		.style-editor :global(.library .cards:not(.mixes) :is(.card .truncate, .tile .caption)) {
			min-height: 36px;
		}
	}
	@container (width < 310px) {
		.style-editor :global(.library .cards:not(.mixes) :is(.card .truncate, .tile .caption)) {
			padding-inline: 2px;
			font-size: 11px;
		}
	}
	/* Les deux inspecteurs réservent la même largeur de défilement, recherche comprise. */
	.style-editor:not(.compact) :global(.studio .studio-search) {
		overflow: hidden;
		scrollbar-width: thin;
	}
	.style-editor:not(.compact) .motion-detail,
	.style-editor:not(.compact) :global(.studio .studio-search) {
		scrollbar-gutter: stable;
	}
	.motion-detail :global(.studio-search) {
		position: sticky;
		top: 0;
		z-index: 4;
		background: var(--bg-secondary);
	}
	.motion-detail {
		height: 100%;
		scroll-padding-top: calc(var(--studio-pad) + 38px);
		overflow-y: auto;
		overflow-x: hidden;
		overscroll-behavior: contain;
		scrollbar-width: thin;
	}
	/* Seul le panneau défile pour que la recherche et le titre restent ancrés. */
	.compact .motion-detail :global(.library),
	.compact .motion-detail :global(.inspector),
	.motion-detail :global(.h-full),
	.motion-detail :global(.screen-inspector) {
		height: auto;
		max-height: none;
		overflow: visible;
	}
	.motion-detail :global(.inspector > [data-slot]),
	.motion-detail :global(.camera > .overflow-y-auto),
	.motion-detail :global(.library .overflow-y-auto) {
		flex: none;
		overflow: visible;
	}
	.motion-detail :global(.library .cards) {
		margin-block-end: 0;
	}
	.motion-detail :global(.library .tile) {
		min-width: 0;
	}
	.motion-detail :global(.library .tile button.sample) {
		touch-action: manipulation;
	}
	.motion-detail :global(.camera .grid.grid-cols-2),
	.motion-detail :global(.library section .grid.grid-cols-2) {
		grid-template-columns: repeat(auto-fill, minmax(min(103px, 100%), 1fr));
	}
	.compact .settings {
		grid-area: editor;
	}
	.compact .timeline-area {
		grid-area: timeline;
		min-width: 0;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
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
