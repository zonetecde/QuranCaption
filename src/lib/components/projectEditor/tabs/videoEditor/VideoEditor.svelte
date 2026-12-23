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
	import { untrack } from 'svelte';
	import ProjectAssetSection from './assetsManager/ProjectAssetSection.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { sheetCloseDistance } from '$lib/components/shared/modalSheet.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import ClipInspector from './ClipInspector.svelte';
	import TransitionLibrary from './TransitionLibrary.svelte';
	import TransitionInspector from './TransitionInspector.svelte';
	import {
		inspector,
		inspectedMedia,
		inspectedTransition
	} from '../../timeline/timelineAssetClipboard.svelte';
	import { suppressTimelineClick } from '../../timeline/timelineDrag';
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../../ResizableDivider.svelte';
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
	let expanded = $state(false);
	let holdingText = $state(false);
	let sheetOffset = $state(0);
	let sources: ReturnType<typeof AssetsManager>;
	const splitKey = $derived(landscape ? 'videoPreviewWidthPercent' : 'videoPreviewHeightPercent');
	let height = $state(0);
	const split = $derived(previewSplit(layout[splitKey], display.width, height));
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
	/**
	 * Laisse défiler la liste avant l'appui long, puis réserve le geste au dépôt.
	 * @param {PointerEvent} down Appui sur la ressource.
	 * @param {() => void} start Démarrage du placement dans la timeline.
	 * @returns {void}
	 */
	function holdForDrop(down: PointerEvent, start: () => void): void {
		if (!compact) return start();
		if (!down.isPrimary || down.button !== 0 || !(down.target instanceof Element)) return;
		const source = down.target;
		const session = new AbortController();
		const options = { capture: true, signal: session.signal };
		let held = false;
		const timer = setTimeout(() => {
			if (!source.isConnected) return session.abort();
			held = true;
			holdingText = sheet === 'library' && preferences.showTextLibrary;
			start();
			drawer();
		}, 270);
		session.signal.onabort = () => {
			clearTimeout(timer);
			holdingText = false;
		};
		window.addEventListener(
			'pointermove',
			(event) => {
				if (!held && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 8)
					session.abort();
			},
			options
		);
		source.addEventListener(
			'touchmove',
			(event) => {
				if (held && event.cancelable) event.preventDefault();
			},
			{ ...options, passive: false }
		);
		window.addEventListener(
			'contextmenu',
			(event) => {
				event.preventDefault();
				event.stopImmediatePropagation();
			},
			options
		);
		window.addEventListener(
			'pointerup',
			() => {
				if (held) suppressTimelineClick();
				session.abort();
			},
			options
		);
		// La fermeture du tiroir retire aussi le focus du bouton pressé.
		window.addEventListener('blur', () => session.abort(), { signal: session.signal });
		for (const type of ['pointercancel', 'pointerdown'])
			window.addEventListener(type, () => session.abort(), options);
	}

	/** Étend ou réduit le tiroir selon le geste vertical. @param {PointerEvent} event Début du geste. @returns {void} */
	function dragSheet(event: PointerEvent): void {
		if (!event.isPrimary || event.button !== 0) return;
		if (event.target instanceof Element && event.target.closest('button')) return;
		const grip = event.currentTarget as HTMLElement;
		const limit = grip.parentElement!.offsetTop;
		grip.setPointerCapture(event.pointerId);
		grip.onpointermove = (move) => {
			sheetOffset = Math.max(-limit, move.clientY - event.clientY);
		};
		grip.onlostpointercapture = () => {
			sheetOffset = 0;
			grip.onpointermove = grip.onpointerup = grip.onlostpointercapture = null;
		};
		grip.onpointerup = (up) => {
			const dy = up.clientY - event.clientY;
			sheetOffset = 0;
			const threshold = sheetCloseDistance(grip.parentElement!);
			if (dy >= threshold) {
				if (expanded && dy < Math.max(120, threshold * 1.5)) expanded = false;
				else drawer();
			} else if (dy <= -16) expanded = true;
			else if (Math.abs(dy) < 5 && grip.classList.contains('grip')) expanded = !expanded;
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
	<section class="work-area" class:timeline-layout={!compact}>
		<div class="preview-area layout-contents">
			{#if !compact}
				<section class="assets panel-start" hidden={!left} style:width={grid.left + 'px'}>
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
					<div class="min-h-0 flex-1 overflow-hidden" id="video-lower-panel">
						{@render library()}
					</div>
				</section>
				{#if left}
					<DiviseurRedimensionnable
						orientation="vertical"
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
				class="dock panel-end"
				class:drawer={compact}
				class:mobile-editor-sheet={compact}
				class:is-dragging={!!sheetOffset}
				hidden={compact ? !sheet : !right}
				class:expanded
				style:transform={compact && sheetOffset ? 'translateY(' + sheetOffset + 'px)' : undefined}
				style:width={compact ? undefined : grid.right + 'px'}
			>
				{#if compact && sheet}
					<div
						class="grip"
						role="presentation"
						onpointerdown={dragSheet}
						use:androidBackButton={() => drawer()}
					></div>
					<header
						class="flex touch-none select-none items-center px-3 pb-1"
						onpointerdown={dragSheet}
					>
						<strong class="grow"
							>{sheet === 'library'
								? preferences.showTextLibrary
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
				bind:value={layout[splitKey]}
				displayedValue={split}
				min={28}
				max={65}
				unit="percent"
				dataTestId="video-preview-resizer"
			/>
		{/if}
		<TimelineRow
			><Timeline
				bind:this={timeline}
				showTextTrack={holdingText ||
					(preferences.showTextLibrary && (!compact || sheet === 'library'))}
				transitionsEnabled
				holdMedia={compact && sheet === 'media' ? holdForDrop : undefined}
				mediaOpen={sheet === 'media'}
				openMedia={(stock) => {
					drawer('media');
					if (stock) sources.show('stock');
				}}
				openInspector={editable ? () => drawer('inspect') : undefined}
				openLibrary={(value) => {
					preferences.showTextLibrary = value;
					drawer('library');
				}}
			/>
		</TimelineRow>
	</section>
</div>
{#snippet library()}
	<TransitionLibrary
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
		height: 32px;
		margin-bottom: -8px;
		position: relative;
		user-select: none;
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
