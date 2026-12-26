<script lang="ts">
	import PanelRails from '../../PanelRails.svelte';
	import { workspaceWidths } from '$lib/constants/projectEditor';
	import TimelineRow from '../../TimelineRow.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../../ResizableDivider.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import SubtitlesEditorSettings from './SubtitlesEditorSettings.svelte';
	import SubtitlesList from './SubtitlesList.svelte';
	import WordTimings from '../subtitlesEditor/WordTimings.svelte';
	import SubtitlesWorkspace from './SubtitlesWorkspace.svelte';
	import { PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT } from '$lib/constants/projectEditor';
	import { panelSheet } from '../../panelSheet';
	import Transport from '../subtitlesEditor/SubtitleTransport.svelte';
	import { desk } from '../subtitlesEditor/desk';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	const compact = $derived(display.compact);
	const landscape = $derived(compact && display.orientation === 'landscape');
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const grid = $derived(workspaceWidths(layout, display.width));
	let centerHeight = $state(0);
	const previewHeight = $derived(
		compact || !centerHeight
			? layout.subtitlesEditorPreviewHeight + '%'
			: (centerHeight * layout.subtitlesEditorPreviewHeight) / 100 + 'px'
	);

	const splitKey = $derived(landscape ? 'subtitlesWordsWidth' : 'subtitlesWordsHeight');
	const split = $derived(Math.min(75, Math.max(42, layout[splitKey] ?? (landscape ? 52 : 72))));
	let panel = $state<'settings' | 'list' | null>(null);
	const fullscreen = $derived(globalState.getVideoPreviewState.isFullscreen);
	let preview = $state(false);

	$effect(() => {
		if (!compact || globalState.shared.wbwEdit.active) panel = null;
	});

	/** Retourne à la saisie sans quitter le mode d'édition. @returns {void} */
	function closePanel(): void {
		panel = null;
	}

	$effect(() => {
		const panelRequest = globalState.uiState.searchPanel;
		if (compact && (panelRequest === 'settings' || panelRequest === 'list')) panel = panelRequest;
	});
</script>

{#snippet list()}
	<SubtitlesList onPick={closePanel} />
{/snippet}

{#snippet settings()}
	<!-- Le fond de l’inspecteur masque la surface native sous la WebView. -->
	<div class="flex min-h-0 flex-1 flex-col bg-secondary">
		<SubtitlesEditorSettings onPick={closePanel} />
	</div>
{/snippet}

{#if globalState.shared.wbwEdit.active}
	<WordTimings {list} />
{:else}
	<div
		inert={!!panel}
		class:timeline-layout={!compact}
		class:compact
		class:landscape
		style:--split={split / 100}
		class="flex-grow w-full max-w-full flex flex-col overflow-hidden h-full min-h-0"
	>
		{#if !compact}<PanelRails />{/if}
		<div
			class:watching={compact && preview}
			class="layout-contents panels flex min-h-0 flex-1 overflow-hidden"
		>
			<section
				class="panel-end side flex min-h-0 flex-col bg-secondary"
				class:resting={!preview && !fullscreen}
				style:width={grid.right + 'px'}
			>
				<div
					class="subtitles-preview shrink-0"
					inert={!preview && !fullscreen}
					style:height={previewHeight}
				>
					<VideoPreview />
				</div>
				{#if !compact}
					{#if preview}
						<DiviseurRedimensionnable
							orientation="horizontal"
							referenceSize={centerHeight}
							bind:value={layout.subtitlesEditorPreviewHeight}
							min={PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT.min}
							max={PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT.max}
							unit="percent"
							dataTestId="subtitles-preview-resizer"
						/>
					{/if}
					{@render settings()}
				{/if}
			</section>
			{#if !compact}<DiviseurRedimensionnable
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
			<section
				bind:clientHeight={centerHeight}
				class="panel-center work-area flex-1 min-w-0 flex flex-col min-h-0 bg-primary"
				inert={fullscreen}
			>
				<SubtitlesWorkspace
					bind:preview
					onPanel={(value) => {
						preview = false;
						panel = value;
					}}
				/>
				{#if compact}
					<DiviseurRedimensionnable
						orientation={landscape ? 'vertical' : 'horizontal'}
						bind:value={layout[splitKey]}
						displayedValue={split}
						min={42}
						max={75}
						unit="percent"
						dataTestId="subtitles-words-resizer"
					/>
					<Timeline />{/if}
			</section>
			{#if !compact}<DiviseurRedimensionnable
					orientation="vertical"
					onMinimize={() => (inspector.libraryOpen = false)}
					class="split-start"
					bind:value={() => grid.left, (value) => grid.setLeft(value)}
					min={220}
					max={grid.leftMax}
					dataTestId="subtitles-left-panel-resizer"
				/>{/if}
			{#if !compact}
				<section class="panel-start flex min-h-0 flex-col" style:width={grid.left + 'px'}>
					{@render list()}
				</section>
			{/if}
		</div>
		{#if !compact}
			<Transport {compact} bind:preview />
			<TimelineRow><Timeline /></TimelineRow>
		{/if}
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
				class="drawer relative flex flex-col overflow-hidden bg-secondary"
				role="dialog"
				aria-label={panel === 'list' ? $LL.editor.subtitles() : $desk.inspector()}
				use:panelSheet={closePanel}
			>
				<div class="handle h-[18px] shrink-0 touch-none" aria-hidden="true"></div>
				{#if panel === 'list'}{@render list()}{:else}{@render settings()}{/if}
			</div>
		</div>
	{/if}
{/if}

<style>
	.drawer {
		height: min(77dvh, 100%) !important;
		overflow: hidden !important;
	}
	.compact .panels {
		position: relative;
	}
	.compact .side {
		position: absolute;
		inset: 44px 0 0;
		width: 100% !important;
		z-index: 1;
		background: transparent;
	}
	.compact .subtitles-preview {
		height: 100% !important;
	}
	/* Le lecteur natif conserve une surface mesurable pendant la lecture audio seule. */
	.resting .subtitles-preview,
	.compact .side.resting {
		position: absolute;
		visibility: hidden;
		width: 80px !important;
		height: 120px !important;
		pointer-events: none;
	}
	.watching .work-area {
		background: transparent;
	}
	.watching .work-area :global(.composer),
	.watching .work-area :global(.timeline-section) {
		visibility: hidden;
	}
	.landscape .work-area {
		flex-direction: row;
	}
	.compact:not(.landscape) .work-area :global(.subtitles-workspace) {
		min-height: min(230px, 85%);
	}
	.compact .work-area :global(.subtitles-workspace) {
		flex: 0 0 calc(var(--split) * 100%);
		height: auto !important;
		min-width: 0;
	}
	.compact .work-area :global(.timeline-section) {
		height: auto !important;
		min-width: 0;
	}
	.compact .subtitles-preview {
		display: flex;
		flex-direction: column;
	}
	.compact .subtitles-preview :global(#video-preview-section) {
		flex: 1;
	}
	:global(.subtitles-preview #video-preview-section) {
		height: 100%;
	}
</style>
