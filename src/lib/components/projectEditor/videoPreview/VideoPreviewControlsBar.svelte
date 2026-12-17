<script lang="ts">
	import { inspector, textSelection } from '$lib/editor/selection/textSelection.svelte';
	import { commands, hasLayers, selectedLayer, runLayerAction } from './layers';
	import { toggleFullScreen } from './toggleFullScreen';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import toast from 'svelte-5-french-toast';
	import { actionLabel, actionDescription, shortcutTitle } from '$lib/i18n/shortcutKey';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { matchesKey } from '$lib/services/shortcuts/shortcutKeys';
	import { display } from '$lib/runes/display.svelte';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { isStyleWorkspace } from '$lib/classes/enums';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';

	let {
		nativeDuration,
		setBoost,
		togglePlayPause
	}: {
		nativeDuration?: number;
		setBoost?: (enabled: boolean) => void;
		togglePlayPause: () => void;
	} = $props();

	let isPlaying = $derived(() => globalState.getVideoPreviewState.isPlaying);
	let isFullscreen = $derived(() => globalState.getVideoPreviewState.isFullscreen);
	let previewCopy = $derived(
		$LL.editor as unknown as {
			skipBackwardTenSeconds: () => string;
			skipForwardTenSeconds: () => string;
			seekVideo: () => string;
		}
	);
	let durationMs = $derived(
		() => nativeDuration || globalState.currentProject!.content.timeline.getPlaybackDuration().ms
	);
	let cursorMs = $derived(() => globalState.getTimelineState.cursorPosition);

	let videoDuration = $derived(() => new Duration(durationMs()).getFormattedTime(false));

	let currentDuration = $derived(() => new Duration(cursorMs()).getFormattedTime(false, true));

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
		const position = Math.max(1, Math.min(positionMs, durationMs()));
		globalState.getTimelineState.cursorPosition = position;
		globalState.getTimelineState.movePreviewTo = position;
		globalState.getVideoPreviewState.scrollTimelineToCursor();
	}

	/**
	 * Déplace la lecture par rapport à la position actuelle.
	 * @param {number} offsetMs Décalage signé en millisecondes.
	 * @returns {void}
	 */
	function skipBy(offsetMs: number): void {
		seekTo(cursorMs() + offsetMs);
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
			{ key: keys.SKIP_BACK, repeat: true, onKeyDown: () => skipBy(-10000) },
			{ key: keys.SKIP_FORWARD, repeat: true, onKeyDown: () => skipBy(10000) },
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
		inspector.layers = !(inspector.layers && inspector.open !== false);
		inspector.open = true;
	}
	const owner = $derived(globalState.currentProject);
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

<div
	dir="ltr"
	class="bg-primary playback h-10 w-full flex items-center gap-1 rounded-t-xl px-3 max-lg:px-1 max-lg:gap-0 max-lg:shrink-0"
	class:touch-controls={display.touchControls}
	role="group"
	aria-label={get(LL).editor.playbackControls()}
	onkeydown={desktopShortcuts ? handleControlKeydown : undefined}
>
	<span class="monospaced shrink-0 text-[11px] leading-none">{currentDuration()}</span>
	<button
		type="button"
		class="preview-control-btn flex shrink-0 items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
		onclick={() => skipBy(-10000)}
		aria-label={previewCopy.skipBackwardTenSeconds()}
		title={shortcutTitle(previewCopy.skipBackwardTenSeconds(), keys?.SKIP_BACK.keys)}
	>
		<span class="material-icons text-xl">replay_10</span>
	</button>
	<button
		type="button"
		class="preview-control-btn flex shrink-0 items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
		onclick={togglePlayPause}
		title={shortcutTitle($LL.settings.shortcutAction.PLAY_PAUSE(), keys?.PLAY_PAUSE.keys)}
		aria-label={get(LL).settings.shortcutAction.PLAY_PAUSE()}
	>
		<span class="material-icons text-xl">
			{isPlaying() ? 'pause' : 'play_arrow'}
		</span>
	</button>
	<input
		type="range"
		class="preview-progress min-w-0 flex-1"
		min="1"
		max={Math.max(durationMs(), 1)}
		value={Math.min(cursorMs(), Math.max(durationMs(), 1))}
		disabled={durationMs() <= 0}
		oninput={(event) => seekTo(Number(event.currentTarget.value))}
		aria-label={previewCopy.seekVideo()}
		style={`--progress: ${durationMs() > 0 ? (Math.min(cursorMs(), durationMs()) / durationMs()) * 100 : 0}%`}
	/>
	<button
		type="button"
		class="preview-control-btn flex shrink-0 items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
		onclick={() => skipBy(10000)}
		aria-label={previewCopy.skipForwardTenSeconds()}
		title={shortcutTitle(previewCopy.skipForwardTenSeconds(), keys?.SKIP_FORWARD.keys)}
	>
		<span class="material-icons text-xl">forward_10</span>
	</button>
	<span class="monospaced shrink-0 text-[11px] leading-none">{videoDuration()}</span>

	<div class="flex shrink-0 items-center gap-x-1">
		{#if available}
			<button
				type="button"
				class="preview-control-btn flex items-center justify-center w-6 h-7 rounded-full"
				class:active={inspector.layers && inspector.open !== false}
				aria-pressed={!!inspector.layers && inspector.open !== false}
				aria-label={actionLabel('TOGGLE_LAYERS')}
				title={shortcutTitle(actionLabel('TOGGLE_LAYERS'), keys?.TOGGLE_LAYERS.keys)}
				onclick={toggleLayers}><span class="material-icons-outlined text-xl">layers</span></button
			>
		{/if}
		<button
			type="button"
			onclick={toggleSnapping}
			class="preview-control-btn preview-control-btn-grid flex items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
			class:active={snapping}
			aria-pressed={snapping}
			aria-label={actionLabel('TOGGLE_PREVIEW_SNAP')}
			title={shortcutTitle(actionLabel('TOGGLE_PREVIEW_SNAP'), keys?.TOGGLE_PREVIEW_SNAP.keys) +
				(desktopShortcuts ? '\n' + actionDescription('TOGGLE_PREVIEW_SNAP') : '')}
		>
			<span class="material-icons text-xl pt-0.25">center_focus_strong</span>
		</button>
		{#if isStyleTab()}
			<button
				type="button"
				onclick={() =>
					(globalState.getVideoPreviewState.showAlignmentGrid =
						!globalState.getVideoPreviewState.showAlignmentGrid)}
				class="preview-control-btn preview-control-btn-grid flex items-center justify-center w-6 h-7 rounded-full transition-colors cursor-pointer duration-200"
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
				aria-label={$LL.settings.shortcutAction.INCREASE_SPEED()}
				onpointerdown={(event) => {
					event.currentTarget.setPointerCapture(event.pointerId);
					setBoost?.(true);
				}}
				onlostpointercapture={() => setBoost?.(false)}
				onpointercancel={() => setBoost?.(false)}
			>
				<span class="material-icons text-lg">speed</span>
			</button>
		{/if}
		<button
			type="button"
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
		container-type: inline-size;
	}
	.touch-controls {
		container-type: inline-size;
		overflow-x: auto;
		scrollbar-width: none;
	}
	@container (width < 380px) {
		.monospaced:last-of-type {
			display: none;
		}
	}
	@container (width < 310px) {
		.monospaced {
			display: none;
		}
	}
	.touch-controls .preview-progress {
		min-width: 52px;
	}

	.touch-controls button {
		min-width: 32px;
		min-height: 36px;
	}

	.preview-control-btn {
		color: var(--text-primary);
	}

	.preview-control-btn:hover {
		background-color: var(--bg-accent);
		color: var(--text-primary);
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
		height: 4px;
		border-radius: 999px;
		background: linear-gradient(
			to right,
			var(--accent-primary) var(--progress),
			var(--bg-accent) var(--progress)
		);
	}

	.preview-progress::-webkit-slider-thumb {
		appearance: none;
		width: 10px;
		height: 10px;
		margin-top: -3px;
		border-radius: 50%;
		background: var(--accent-primary);
	}
</style>
