<script lang="ts">
	import { holdHelp } from '../timeline/timelineDrag';
	import type { Snippet } from 'svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { moveCursorByFrame } from '../timeline/timelineActions';
	import { inspector, textSelection } from '$lib/editor/selection/textSelection.svelte';
	import { commands, hasLayers, selectedLayer, runLayerAction } from './layers';
	import { toggleFullScreen } from './toggleFullScreen';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import toast from 'svelte-5-french-toast';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { actionLabel, actionDescription, shortcutTitle } from '$lib/i18n/shortcutKey';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { matchesKey } from '$lib/services/shortcuts/shortcutKeys';
	import { display } from '$lib/runes/display.svelte';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { isStyleWorkspace, ProjectEditorTabs } from '$lib/classes/enums';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';

	let {
		options,
		setBoost,
		togglePlayPause
	}: {
		options?: Snippet;
		setBoost?: (enabled: boolean) => void;
		togglePlayPause: () => void;
	} = $props();

	const skipSeconds = 3;
	const speed = $derived(globalState.getVideoPreviewState.playbackSpeed);
	let isPlaying = $derived(() => globalState.getVideoPreviewState.isPlaying);
	let isFullscreen = $derived(() => globalState.getVideoPreviewState.isFullscreen);
	let previewCopy = $derived(
		$LL.editor as unknown as {
			skipBackwardThreeSeconds: () => string;
			skipForwardThreeSeconds: () => string;
			seekVideo: () => string;
		}
	);
	const project = $derived(globalState.currentProject!);
	const selection = $derived(
		project.projectEditorState.currentTab === ProjectEditorTabs.Export
			? globalState.getExportState
			: undefined
	);
	const startMs = $derived(selection?.videoStartTime ?? 0);
	const endMs = $derived(project.content.timeline.getLongestTrackDuration().ms);
	const durationMs = $derived(
		Math.max(0, Math.min(selection?.videoEndTime ?? endMs, endMs) - startMs)
	);
	const cursorMs = $derived(
		Math.max(0, Math.min(globalState.getTimelineState.cursorPosition - startMs, durationMs))
	);

	let videoDuration = $derived(() => new Duration(durationMs).getFormattedTime(false));

	let currentDuration = $derived(() =>
		new Duration(cursorMs).getFormattedTime(false, !display.compact)
	);

	let isStyleTab = $derived(() =>
		isStyleWorkspace(globalState.currentProject?.projectEditorState.currentTab)
	);

	let isAlignmentGridVisible = $derived(() => globalState.getVideoPreviewState.showAlignmentGrid);

	const isPortraitVideo = $derived(() =>
		globalState.currentProject?.content.videoStyle.isPortrait()
	);

	let isTikTokOverlayVisible = $derived(() => globalState.getVideoPreviewState.showTikTokOverlay);

	/**
	 * Déplace le curseur de prévisualisation dans la durée du projet.
	 * @param {number} positionMs Position cible en millisecondes.
	 * @returns {void}
	 */
	function seekTo(positionMs: number): void {
		const position = Math.max(1, startMs + Math.max(0, Math.min(positionMs, durationMs)));
		globalState.getTimelineState.cursorPosition = position;
		globalState.getTimelineState.movePreviewTo = position;
		globalState.getVideoPreviewState.scrollTimelineToCursor();
	}

	/**
	 * Déplace la lecture par rapport à la position actuelle.
	 * @param {-1 | 1} direction Sens du saut.
	 * @returns {void}
	 */
	function skipBy(direction: -1 | 1): void {
		seekTo(cursorMs + direction * skipSeconds * 1000);
	}

	const snapping = $derived(globalState.settings?.persistentUiState.previewSnapping ?? true);

	/** @returns {Promise<void>} Mémorise le magnétisme indépendamment de la grille. */
	async function toggleSnapping(): Promise<void> {
		const ui = globalState.settings?.persistentUiState;
		if (!ui) return;
		const previous = snapping;
		ui.previewSnapping = !previous;
		try {
			await Settings.save();
		} catch {
			ui.previewSnapping = previous;
			toast.error($LL.common.unexpectedError());
		}
	}

	const keys = $derived(globalState.settings?.shortcuts.VIDEO_PREVIEW);
	$effect(() => {
		if (!desktopShortcuts || !keys) return;
		return ShortcutService.registerShortcuts([
			{ key: keys.TOGGLE_PREVIEW_SNAP, onKeyDown: toggleSnapping },
			{ key: keys.SKIP_BACK, repeat: true, onKeyDown: () => skipBy(-1) },
			{ key: keys.SKIP_FORWARD, repeat: true, onKeyDown: () => skipBy(1) },
			{
				key: keys.TOGGLE_GRID,
				enabled: isStyleTab,
				onKeyDown: () =>
					(globalState.getVideoPreviewState.showAlignmentGrid = !isAlignmentGridVisible())
			}
		]);
	});

	/** @param {KeyboardEvent} event Commande du curseur de lecture. @returns {void} */
	function handleControlKeydown(event: KeyboardEvent): void {
		if (
			event.target instanceof HTMLInputElement &&
			matchesKey(keys?.PLAY_PAUSE.keys ?? [], event)
		) {
			event.preventDefault();
			if (!event.repeat) togglePlayPause();
		}
	}
	/** @returns {void} Ouvre la pile ou revient aux propriétés du calque. */
	function toggleLayers(): void {
		globalState.getVideoPreviewState.showLayers = !layersOpen;
		inspector.open = true;
	}
	const owner = $derived(globalState.currentProject);
	const layersOpen = $derived(
		!!owner?.projectEditorState.videoPreview.showLayers && inspector.open !== false
	);
	const available = $derived(owner && hasLayers(owner));
	$effect(() => {
		const project = owner;
		const map = keys;
		if (!desktopShortcuts || !available || !project || !map) return;
		return ShortcutService.registerShortcuts([
			{ key: map.TOGGLE_LAYERS, onKeyDown: toggleLayers },
			...commands.map((action) => ({
				key: map[action],
				enabled: () => !!selectedLayer(project),
				onKeyDown: () =>
					runLayerAction(project, selectedLayer(project)!, action, textSelection(project).presented)
			}))
		]);
	});
</script>

{#snippet skipIcon(forward: boolean)}
	<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
		<g transform={forward ? 'translate(24 0) scale(-1 1)' : undefined}>
			<path d="M12 5a8 8 0 1 1-7.5 5.2" fill="none" stroke="currentColor" stroke-width="2" />
			<path d="M12 0 7 5l5 5Z" fill="currentColor" />
		</g>
		<text x="12" y="17" text-anchor="middle" fill="currentColor" font-size="10" font-weight="700"
			>{skipSeconds}</text
		>
	</svg>
{/snippet}

<div
	dir="ltr"
	class="bg-primary playback w-full flex items-center shrink-0"
	onpointerdowncapture={holdHelp}
	class:touch-controls={display.touchControls}
	role="group"
	aria-label={get(LL).editor.playbackControls()}
	onkeydown={desktopShortcuts ? handleControlKeydown : undefined}
>
	<div class="times"><b>{currentDuration()}</b><span> / {videoDuration()}</span></div>
	<div class="transport">
		<button
			type="button"
			class="preview-control-btn skip flex shrink-0 items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
			onclick={() => skipBy(-1)}
			aria-label={previewCopy.skipBackwardThreeSeconds()}
			title={shortcutTitle(previewCopy.skipBackwardThreeSeconds(), keys?.SKIP_BACK.keys)}
		>
			{@render skipIcon(false)}
		</button>
		<button
			class="step"
			data-command="FRAME_BACKWARD"
			disabled={display.compact && (isPlaying() || cursorMs <= 1)}
			title={$LL.settings.shortcutAction.FRAME_BACKWARD()}
			onclick={() => moveCursorByFrame(-1)}><Icon name="StepBack" /></button
		>
		<button
			type="button"
			class="preview-control-btn play flex shrink-0 items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
			data-command="PLAY_PAUSE"
			onclick={togglePlayPause}
			title={shortcutTitle($LL.settings.shortcutAction.PLAY_PAUSE(), keys?.PLAY_PAUSE.keys)}
			aria-label={get(LL).settings.shortcutAction.PLAY_PAUSE()}
		>
			<Icon name={isPlaying() ? 'Pause' : 'Play'} size={19} />
		</button>
		<button
			class="step"
			data-command="FRAME_FORWARD"
			disabled={display.compact && (isPlaying() || cursorMs >= durationMs)}
			title={$LL.settings.shortcutAction.FRAME_FORWARD()}
			onclick={() => moveCursorByFrame(1)}><Icon name="StepForward" /></button
		>
		<button
			type="button"
			class="preview-control-btn skip flex shrink-0 items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
			onclick={() => skipBy(1)}
			aria-label={previewCopy.skipForwardThreeSeconds()}
			title={shortcutTitle(previewCopy.skipForwardThreeSeconds(), keys?.SKIP_FORWARD.keys)}
		>
			{@render skipIcon(true)}
		</button>
	</div>
	<input
		type="range"
		class="preview-progress min-w-0 flex-1"
		min="0"
		max={Math.max(durationMs, 1)}
		value={cursorMs}
		disabled={durationMs <= 0}
		oninput={(event) => seekTo(Number(event.currentTarget.value))}
		aria-label={previewCopy.seekVideo()}
		style={`--progress: ${durationMs > 0 ? (cursorMs / durationMs) * 100 : 0}%`}
	/>

	<div class="flex shrink-0 items-center gap-x-1">
		{@render options?.()}
		{#if available && !isStyleTab()}
			<button
				type="button"
				class="preview-control-btn flex items-center justify-center w-6 h-7 rounded-full"
				class:active={layersOpen}
				aria-pressed={layersOpen}
				data-command="TOGGLE_LAYERS"
				aria-label={actionLabel('TOGGLE_LAYERS')}
				title={shortcutTitle(actionLabel('TOGGLE_LAYERS'), keys?.TOGGLE_LAYERS.keys)}
				onclick={toggleLayers}><span class="material-icons-outlined text-xl">layers</span></button
			>
		{/if}
		<button
			type="button"
			data-help={$touchTimeline.previewSnapHelp()}
			onclick={toggleSnapping}
			class="preview-control-btn preview-control-btn-grid flex items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
			class:active={snapping}
			aria-pressed={snapping}
			aria-label={actionLabel('TOGGLE_PREVIEW_SNAP')}
			title={shortcutTitle(actionLabel('TOGGLE_PREVIEW_SNAP'), keys?.TOGGLE_PREVIEW_SNAP.keys) +
				(desktopShortcuts ? '\n' + actionDescription('TOGGLE_PREVIEW_SNAP') : '')}
		>
			<span class="material-icons text-xl pt-0.25">grid_3x3</span>
		</button>
		{#if isStyleTab()}
			<button
				type="button"
				onclick={() =>
					(globalState.getVideoPreviewState.showAlignmentGrid =
						!globalState.getVideoPreviewState.showAlignmentGrid)}
				class="preview-control-btn preview-control-btn-grid flex items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
				data-preview-grid
				class:active={isAlignmentGridVisible()}
				title={shortcutTitle(
					isAlignmentGridVisible()
						? $LL.editor.hideAlignmentGrid()
						: $LL.editor.showAlignmentGrid(),
					keys?.TOGGLE_GRID.keys
				)}
			>
				<span class="material-icons text-xl pt-0.25">
					{isAlignmentGridVisible() ? 'grid_off' : 'grid_on'}
				</span>
			</button>
			{#if isPortraitVideo()}
				<button
					type="button"
					onclick={() =>
						(globalState.getVideoPreviewState.showTikTokOverlay =
							!globalState.getVideoPreviewState.showTikTokOverlay)}
					class="preview-control-btn preview-control-btn-grid flex items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
					data-preview-safe
					class:active={isTikTokOverlayVisible()}
					aria-pressed={isTikTokOverlayVisible()}
					aria-label={isTikTokOverlayVisible()
						? $LL.editor.hideTikTokOverlay()
						: $LL.editor.showTikTokOverlay()}
					title={isTikTokOverlayVisible()
						? $LL.editor.hideTikTokOverlay()
						: $LL.editor.showTikTokOverlay()}
				>
					<span class="material-icons text-xl pt-0.25">smartphone</span>
				</button>
			{/if}
		{/if}
		{#if display.touchControls && setBoost}
			<button
				class="preview-control-btn touch-none"
				type="button"
				data-command="INCREASE_SPEED"
				aria-label={$LL.settings.shortcutAction.INCREASE_SPEED()}
				onpointerdown={(event) => {
					event.currentTarget.setPointerCapture(event.pointerId);
					setBoost?.(true);
				}}
				onlostpointercapture={() => setBoost?.(false)}
				onpointercancel={() => setBoost?.(false)}
			>
				<span class="font-semibold">{speed}×</span>
			</button>
		{/if}
		<button
			type="button"
			data-command="TOGGLE_FULLSCREEN"
			onclick={() => toggleFullScreen(globalState.getVideoPreviewState)}
			class="preview-control-btn flex items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
			title={shortcutTitle(
				isFullscreen() ? $LL.editor.exitFullscreen() : $LL.editor.fullscreenMode(),
				isFullscreen()
					? [...(keys?.TOGGLE_FULLSCREEN.keys ?? []), ...(keys?.EXIT_FULLSCREEN.keys ?? [])]
					: keys?.TOGGLE_FULLSCREEN.keys
			)}
			aria-label={isFullscreen()
				? get(LL).editor.exitFullscreen()
				: get(LL).editor.fullscreenMode()}
		>
			<span class="material-icons text-xl pt-0.25">
				{isFullscreen() ? 'fullscreen_exit' : 'fullscreen'}
			</span>
		</button>
	</div>
</div>

<style>
	.playback {
		height: 49px;
		position: relative;
		background: var(--rail, var(--bg-primary));
		color: var(--text-secondary);
		padding: 0 11px;
		gap: 3px;
		container-type: inline-size;
		justify-content: space-between;
	}
	.transport {
		display: flex;
		align-items: center;
		gap: 4px;
		position: absolute;
		left: 50%;
		transform: translateX(-50%);
	}
	.playback button {
		height: 32px;
		width: 30px;
		display: grid;
		place-items: center;
		border-radius: 6px;
		color: var(--text-secondary);
	}
	@media (hover: hover) {
		.playback button:hover {
			background: var(--bg-accent);
		}
	}
	.playback button.play {
		color: var(--text-primary);
	}
	.times {
		font: 11px var(--font-mono);
		white-space: nowrap;
	}
	.times b {
		color: var(--accent-primary);
	}
	.playback .preview-progress {
		position: absolute;
		top: -7px;
		inset-inline: 0;
		width: 100%;
		z-index: 1;
	}
	@container (width < 600px) {
		.transport .skip {
			display: none;
		}
	}
	@container (width<535px) {
		.times span {
			display: none;
		}
	}
	@container (width < 380px) {
		.playback:has(:global(.preview-settings)) .transport {
			position: static;
			transform: none;
		}
	}
	@container (width<370px) {
		.times {
			display: none;
		}
		.transport {
			position: static;
			transform: none;
		}
		.playback button {
			width: 25px;
		}
	}
	@media (width<64rem) {
		.playback {
			height: var(--transport-height, 46px);
			padding-inline: 10px 6px;
		}
		.playback .transport .skip {
			display: none;
		}
		.playback .play {
			border-radius: 50%;
			background: var(--bg-accent);
			width: 36px;
			height: 36px;
		}
		.times {
			font: 11px var(--font-ui);
		}
		.times b {
			font-size: 12px;
			color: var(--text-primary);
		}
		.times span {
			display: inline;
		}
		.playback button.play :global(svg) {
			color: #fff;
		}
		.playback button {
			height: 36px;
		}
	}
	.preview-control-btn {
		color: var(--text-primary);
	}

	@media (hover: hover) {
		.preview-control-btn:hover {
			background-color: var(--bg-accent);
			color: var(--text-primary);
		}
	}

	.step:disabled {
		opacity: 0.45;
	}
	.preview-control-btn-grid.active {
		background-color: var(--bg-accent);
		color: var(--text-primary);
	}

	.preview-progress {
		appearance: none;
		height: 14px;
		background: transparent;
		cursor: pointer;
		border: none;
	}

	.preview-progress::-webkit-slider-runnable-track {
		height: 2px;
		border-radius: 999px;
		background:
			var(--skip-overlay, none),
			linear-gradient(
				to right,
				var(--accent-primary) var(--progress),
				var(--bg-accent) var(--progress)
			);
	}

	.preview-progress::-webkit-slider-thumb {
		appearance: none;
		width: 10px;
		height: 10px;
		margin-top: -4px;
		border-radius: 50%;
		background: var(--accent-primary);
	}
</style>
