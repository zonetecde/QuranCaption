<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../../ResizableDivider.svelte';
	import SubtitlesEditorSettings from './SubtitlesEditorSettings.svelte';
	import SubtitlesList from './SubtitlesList.svelte';
	import WordTimings from '../subtitlesEditor/WordTimings.svelte';
	import SubtitlesWorkspace from './SubtitlesWorkspace.svelte';
	import {
		PROJECT_EDITOR_PANEL_WIDTHS,
		PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT,
		PROJECT_EDITOR_TIMELINE_HEIGHT
	} from '$lib/constants/projectEditor';
	import { androidBackButton } from '$lib/platform/android/back';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	const compact = $derived(display.compact);
	const landscape = $derived(compact && display.orientation === 'landscape');
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const leftWidth = $derived(layout.subtitlesEditorLeftPanelWidth || display.defaultLeftPanelWidth);
	const splitKey = $derived(landscape ? 'subtitlesWordsWidth' : 'subtitlesWordsHeight');
	const split = $derived(Math.min(75, Math.max(42, layout[splitKey] ?? (landscape ? 52 : 72))));
	let panel = $state<'settings' | 'list' | null>(null);
	const fullscreen = $derived(globalState.getVideoPreviewState.isFullscreen);
	const showingList = $derived(!compact || panel === 'list' || fullscreen);

	/** Retourne à la saisie sans quitter le mode d'édition. @returns {void} */
	function closePanel(): void {
		panel = null;
	}
</script>

{#snippet panelHeader(label: string)}
	<button
		type="button"
		class="flex shrink-0 items-center gap-2 min-h-11 bg-secondary border-b border-color px-3 text-primary text-sm font-medium"
		use:androidBackButton={closePanel}
		onclick={closePanel}
	>
		<span class="material-icons rtl-mirror">arrow_back</span>{label}
	</button>
{/snippet}

{#if globalState.shared.wbwEdit.active}
	<WordTimings />
{:else}
	<div
		class:compact
		class:landscape
		style:--split={split / 100}
		class="flex-grow w-full max-w-full flex flex-col overflow-hidden h-full min-h-0"
	>
		<div class="panels flex min-h-0 flex-1 overflow-hidden">
			<section
				class="side settings flex-shrink-0 divide-y-2 divide-color h-full min-h-0 max-h-full overflow-hidden flex flex-col"
				class:resting={compact && panel !== 'settings'}
				style={`width: ${leftWidth}px;`}
			>
				{#if compact && panel === 'settings' && !fullscreen}{@render panelHeader(
						$LL.settings.settings()
					)}{/if}
				<SubtitlesEditorSettings onPick={closePanel} />
			</section>
			{#if !compact}<DiviseurRedimensionnable
					orientation="vertical"
					bind:value={layout.subtitlesEditorLeftPanelWidth}
					displayedValue={leftWidth}
					min={PROJECT_EDITOR_PANEL_WIDTHS.subtitlesLeft.min}
					max={PROJECT_EDITOR_PANEL_WIDTHS.subtitlesLeft.max}
					dataTestId="subtitles-left-panel-resizer"
				/>
			{/if}
			<section
				class="work-area flex-1 min-w-0 flex flex-col min-h-0 bg-primary"
				inert={compact && (panel !== null || fullscreen)}
			>
				<SubtitlesWorkspace onPanel={(value) => (panel = value)} />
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
			{#if !compact}<DiviseurRedimensionnable
					orientation="vertical"
					bind:value={layout.subtitlesEditorRightPanelWidth}
					min={PROJECT_EDITOR_PANEL_WIDTHS.subtitlesRight.min}
					max={PROJECT_EDITOR_PANEL_WIDTHS.subtitlesRight.max}
					reverse
					dataTestId="subtitles-right-panel-resizer"
				/>{/if}
			<section
				class:resting={!showingList}
				inert={!showingList}
				class="side review flex-shrink-0 h-full min-h-0 max-h-full overflow-hidden flex flex-col border border-color rounded-lg border-l-0 relative"
				style={`width: ${layout.subtitlesEditorRightPanelWidth}px;`}
			>
				{#if compact && showingList && !fullscreen}{@render panelHeader(
						$LL.editor.videoPreview() + ' · ' + $LL.editor.subtitles()
					)}{/if}
				<div
					class="subtitles-preview relative shrink-0 overflow-hidden"
					style={`height: ${layout.subtitlesEditorPreviewHeight}%;`}
				>
					<VideoPreview showControls={compact && showingList} />
					{#if !compact}
						<button
							class="flex items-center justify-center w-8 h-8 text-[var(--text-on-hover)] bg-accent/20 hover:bg-accent rounded-full transition-colors cursor-pointer duration-200 absolute top-2 end-2 z-20 border-2 border-color"
							onclick={() => {
								globalState.getVideoPreviewState.togglePlayPause();
							}}
						>
							<span class="material-icons text-xl pt-0.25">
								{globalState.getVideoPreviewState.isPlaying ? 'pause' : 'play_arrow'}
							</span>
						</button>{/if}
				</div>

				<DiviseurRedimensionnable
					orientation="horizontal"
					bind:value={layout.subtitlesEditorPreviewHeight}
					min={PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT.min}
					max={PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT.max}
					unit="percent"
					dataTestId="subtitles-preview-resizer"
				/>

				<div class="flex-1 min-h-0 overflow-hidden z-15">
					<SubtitlesList onPick={closePanel} />
				</div>
			</section>
		</div>
	</div>
{/if}

<style>
	.compact .panels {
		position: relative;
	}
	.compact .side {
		position: absolute;
		inset: 0;
		width: 100% !important;
		background: var(--bg-primary);
	}
	.settings.resting {
		display: none;
	}
	/* Le lecteur natif a besoin d'une surface mesurable pendant la synchronisation audio. */
	.compact .review.resting {
		visibility: hidden;
		width: 80px !important;
		height: 120px;
		pointer-events: none;
		z-index: 0;
	}
	.compact .work-area {
		position: relative;
	}
	/* Un fond opaque devant la surface native masquerait l'aperçu du volet. */
	.compact .work-area[inert] {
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
