<script lang="ts">
	import {
		timelineAssetSelection,
		isSubtitleLayer,
		textSelection,
		textStyle
	} from '$lib/editor/selection/textSelection.svelte';
	import { workspaceMedia, transitionLabels, touchTimeline } from '$lib/i18n/touchTimeline';
	import InspectorDock from '../../videoPreview/InspectorDock.svelte';
	import { untrack } from 'svelte';
	import ProjectAssetSection from './assetsManager/ProjectAssetSection.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import ClipInspector from './ClipInspector.svelte';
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
	import { PROJECT_EDITOR_PANEL_WIDTHS } from '$lib/constants/projectEditor';

	const VIDEO_PANEL_WIDTHS = PROJECT_EDITOR_PANEL_WIDTHS.video;
	const compact = $derived(display.compact);
	const landscape = $derived(compact && display.orientation === 'landscape');
	const project = $derived(globalState.currentProject!);
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	let texts = $state(false);
	let timeline: ReturnType<typeof Timeline>;
	let sheet = $state<'media' | 'library' | 'inspect'>();
	let expanded = $state(false);
	let sources: ReturnType<typeof AssetsManager>;
	const splitKey = $derived(landscape ? 'videoPreviewWidthPercent' : 'videoPreviewHeightPercent');
	const sizes = $derived(project.projectEditorState.timeline);
	let height = $state(0);
	const maxTimelineHeight = $derived(Math.max(150, height - 180));
	const timelineHeight = $derived(
		height ? Math.min(sizes.videoTimelineHeight, maxTimelineHeight) : sizes.videoTimelineHeight
	);
	const upperHeight = $derived('calc(100% - ' + timelineHeight + 'px - 1px)');
	const split = $derived(
		Math.min(
			65,
			Math.max(
				28,
				layout[splitKey] || (((display.width * 9) / 16 + 46) / Math.max(1, height)) * 100
			)
		)
	);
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
	let browsing = $state(false);
	let previous: string | undefined;
	$effect(() => {
		if (previous === identity) return;
		const initial = previous === undefined;
		previous = identity;
		if (initial && untrack(() => inspector.layers)) return;
		if (studioLayer) project.projectEditorState.stylesEditor.currentSelection = 'global';
		inspector.layers = false;
		browsing = false;
		if (editable) {
			if (!compact) inspector.open = true;
			else if (untrack(() => selectedTransition)) sheet = 'inspect';
		} else if (untrack(() => sheet) === 'inspect') sheet = undefined;
	});
	$effect(() => {
		if (inspector.layers) {
			browsing = false;
			if (compact) sheet = 'inspect';
		}
		if (compact && sheet === 'inspect' && inspector.open === false) sheet = undefined;
	});
	const leftMax = $derived(
		Math.min(VIDEO_PANEL_WIDTHS.max, Math.min(display.width * 0.35, display.width - 585))
	);
	const leftWidth = $derived(
		Math.max(
			VIDEO_PANEL_WIDTHS.min,
			Math.min(
				leftMax,
				layout.videoEditorPanelWidth ||
					(display.width <= 1080
						? 224
						: display.width <= 1250
							? 242
							: Math.min(390, display.width * 0.21))
			)
		)
	);
	const rightMax = $derived(
		Math.min(
			560,
			display.width * 0.35,
			display.width - (inspector.libraryOpen ? leftWidth : 0) - 325
		)
	);
	const rightWidth = $derived(
		Math.max(
			250,
			Math.min(
				rightMax,
				layout.inspectorWidth ||
					(display.width <= 1080
						? 253
						: display.width <= 1250
							? 285
							: Math.min(435, display.width * 0.23))
			)
		)
	);
	const left = $derived(!compact && inspector.libraryOpen);
	const right = $derived(!compact && inspector.open !== false);
	const inspecting = $derived(!browsing && (editable || inspector.layers));
	/** Affiche un tiroir tactile ou le referme. @param {'media'|'library'|'inspect'} [next] Contenu demandé. @returns {void} */
	function drawer(next?: 'media' | 'library' | 'inspect'): void {
		expanded = false;
		sheet = next;
		inspector.layers = false;
		browsing = false;
		if (next === 'media') sources.show('project');
		if (next === 'inspect') inspector.open = true;
	}
	/** Étend ou réduit le tiroir selon le geste vertical. @param {PointerEvent} event Début du geste. @returns {void} */
	function dragSheet(event: PointerEvent): void {
		const grip = event.currentTarget as HTMLElement;
		grip.setPointerCapture(event.pointerId);
		grip.onpointerup = (up) => {
			const dy = up.clientY - event.clientY;
			if (dy > 65 && !expanded) drawer();
			else if (Math.abs(dy) > 18) expanded = dy < 0;
			else expanded = !expanded;
		};
	}
</script>

<div
	class="video-editor"
	class:compact
	class:landscape
	bind:clientHeight={height}
	style:--split={split + '%'}
>
	{#if !compact}
		<section class="assets" hidden={!left} style:width={leftWidth + 'px'}>
			<div
				class="min-h-0"
				style:height={'calc(' + (100 - layout.libraryHeightPercent) + '% - 1px)'}
			>
				<ProjectAssetSection openSource={(source) => sources.show(source)} />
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
			<div class="min-h-0 flex-1 overflow-hidden" id="video-lower-panel">{@render library()}</div>
		</section>
		{#if left}
			<DiviseurRedimensionnable
				orientation="vertical"
				bind:value={layout.videoEditorPanelWidth}
				displayedValue={leftWidth}
				min={VIDEO_PANEL_WIDTHS.min}
				max={leftMax}
				dataTestId="video-panel-resizer"
			/>
		{/if}
	{/if}
	<section class="work-area">
		<div class="preview-area" style:height={compact ? undefined : upperHeight}>
			<div class="viewer flex flex-col min-w-0 min-h-0 flex-1"><VideoPreview showControls /></div>
			{#if right}
				<DiviseurRedimensionnable
					orientation="vertical"
					reverse
					bind:value={layout.inspectorWidth}
					displayedValue={rightWidth}
					min={250}
					max={rightMax}
					dataTestId="inspector-resizer"
				/>
			{/if}
			<div
				class="dock"
				class:drawer={compact}
				hidden={compact ? !sheet : !right}
				class:expanded
				style:width={compact ? undefined : rightWidth + 'px'}
			>
				{#if compact && sheet}
					<div
						class="grip"
						role="presentation"
						onpointerdown={dragSheet}
						use:androidBackButton={() => drawer()}
					></div>
					<header class="flex items-center px-3 pb-1">
						<strong class="grow"
							>{sheet === 'library'
								? texts
									? $touchTimeline.texts()
									: $transitionLabels.title()
								: sheet === 'inspect'
									? $touchTimeline.inspector()
									: $LL.batch.media()}</strong
						>
						<button
							class="icon-button"
							aria-label={$workspaceMedia.layout()}
							aria-expanded={expanded}
							onclick={() => (expanded = !expanded)}
							><span class="material-icons-outlined">unfold_more</span></button
						>
						<button class="icon-button" aria-label={$LL.common.close()} onclick={() => drawer()}
							><Icon name="X" /></button
						>
					</header>
				{/if}
				{#if compact && sheet === 'library'}<div class="flex-1 min-h-0">
						{@render library()}
					</div>{/if}
				<div class="flex-1 min-h-0" hidden={compact && sheet === 'library'}>
					<AssetsManager
						bind:this={sources}
						bind:browsing
						{editable}
						inspecting={compact ? sheet === 'inspect' : right && !!inspecting}
						visible={compact ? sheet === 'media' : right}
					>
						<InspectorDock external>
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
				bind:value={layout[splitKey]}
				displayedValue={split}
				min={28}
				max={65}
				unit="percent"
				dataTestId="video-preview-resizer"
			/>
		{:else}
			<DiviseurRedimensionnable
				orientation="horizontal"
				bind:value={sizes.videoTimelineHeight}
				persist={false}
				reverse
				displayedValue={timelineHeight}
				min={150}
				max={maxTimelineHeight}
			/>
		{/if}
		<Timeline
			bind:this={timeline}
			showTextTrack={texts}
			transitionsEnabled
			mediaOpen={sheet === 'media'}
			openMedia={() => drawer('media')}
			openInspector={editable ? () => drawer('inspect') : undefined}
			openLibrary={(value) => {
				texts = value;
				drawer('library');
			}}
		/>
	</section>
</div>
{#snippet library()}
	<TransitionLibrary
		bind:texts
		beginTextDrag={(event, item) => {
			timeline.beginTextDrag(event, item);
			if (compact) drawer();
		}}
		beginTransitionDrag={(event, item) => timeline.beginTransitionDrag(event, item)}
	/>
{/snippet}

<style>
	.video-editor,
	.work-area,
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
		flex: 1;
	}
	.viewer {
		background: var(--bg-primary);
		padding: 14px 14px 0;
		overflow: hidden;
	}
	.viewer :global(#video-preview-section) {
		flex: 1;
		overflow: visible;
	}
	.viewer :global(.playback) {
		margin: 13px -14px 0;
		width: calc(100% + 28px);
	}
	.compact .viewer {
		padding: 0;
	}
	.compact .viewer :global(.playback) {
		margin: 0;
		width: 100%;
	}
	.compact .preview-area {
		flex: 0 0 var(--split);
	}
	.video-editor.compact:has(.drawer:not([hidden])) {
		overflow: visible;
	}
	.drawer > header {
		min-height: 42px;
		padding-inline: 15px;
	}
	.drawer > header button:last-child {
		width: 34px;
		height: 34px;
		border-radius: 50%;
		background: var(--bg-accent);
	}
	.compact .dock {
		position: absolute;
		inset: calc(var(--split) - var(--transport-height, 46px)) 0
			calc(-1 * var(--mobile-nav-height, 56px));
		z-index: 45;
		border-radius: 18px 18px 0 0;
		background: var(--bg-secondary);
		box-shadow: 0 -6px 25px #0004;
	}
	.compact .dock.expanded {
		top: 0;
	}
	.grip {
		height: 20px;
		flex-shrink: 0;
		display: grid;
		place-items: center;
		touch-action: none;
	}
	.grip:before {
		content: '';
		width: 42px;
		height: 4px;
		background: #546172;
		border-radius: 5px;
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
