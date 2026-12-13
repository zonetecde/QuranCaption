<script lang="ts">
	import { timelineMsToSeconds, timelineSecondsToMs } from '$lib/core/time';
	import { isTimedSubtitle } from '$lib/classes/SpeechClip.svelte';

	import TimelineToolbar from './TimelineToolbar.svelte';
	import { timelineGestures, zoomAt } from './timelineGestures';
	import { createTimelineDrag, type TimelineTools } from './timelineDrag';
	import { timeToPixels, pixelsToTime, timelineRanges } from '$lib/editor/timelineGeometry';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/main.svelte';
	import { onMount, setContext } from 'svelte';
	import TrackComponent from './track/Track.svelte';
	import {
		Duration,
		TrackType,
		ProjectEditorTabs,
		AssetClip,
		PredefinedSubtitleClip,
		type Track
	} from '$lib/classes';
	import { markClipAsVerified } from '$lib/classes/Clip.svelte';
	import { registerTimelineShortcuts } from './timelineShortcuts';
	import { moveCursorByFrame } from './timelineActions';
	import { getTimelineCustomClips } from './track/timelineCustomClip';
	import Settings from '$lib/classes/Settings.svelte';
	import QuickTimelineEditorOverlay from './QuickTimelineEditorOverlay.svelte';
	import TimelineKeyframeMarkers from './TimelineKeyframeMarkers.svelte';
	import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';

	const tools = $state<TimelineTools>({ multiple: false, transferWords: false });
	setContext('timeline-tools', tools);
	const scrub = createTimelineDrag();
	const longestClipEnd = $derived(
		globalState.currentProject?.content.timeline.getLongestTrackDuration() ?? new Duration(0)
	);
	const totalDuration = $derived(
		globalState.currentProject?.content.timeline.getPlaybackDuration() ?? new Duration(0)
	);

	$effect(() => {
		const project = globalState.currentProject;
		if (project) project.detail.duration = longestClipEnd;
	});

	let timelineState = $derived(
		() =>
			globalState.currentProject?.projectEditorState.timeline ?? {
				cursorPosition: 0,
				movePreviewTo: 0,
				previewRefreshToken: 0,
				zoom: 1,
				scrollX: 0,
				showCursor: true,
				wasCursorDragged: false
			}
	);

	let tracksViewportWidth = $state(0);
	const compact = $derived(
		display.compact || (tracksViewportWidth > 0 && tracksViewportWidth < 620)
	);
	const headerWidth = $derived(compact ? 76 : 180);
	/** Positionne un repère dans le contenu défilant.
	 * @param {number} ms Instant du projet.
	 * @returns {number} Position absolue en pixels.
	 */
	function position(ms: number): number {
		return timeToPixels(ms, timelineState().zoom, headerWidth);
	}
	const timelineWidth = $derived(position(totalDuration.ms));
	let timelineDiv: HTMLDivElement | null = null;
	let timelineTracksDiv: HTMLDivElement | null = $state(null);
	let tracksViewport: HTMLDivElement | null = null;
	let tracksResizeObserver: ResizeObserver | null = null;
	let visibleRangeStartMs = $state(0);
	let visibleRangeEndMs = $state(0);
	let thumbnailRangeStartMs = $state(0);
	let thumbnailRangeEndMs = $state(0);
	const visibleSeconds = $derived.by(() => {
		const startSecond = Math.max(0, Math.floor(timelineMsToSeconds(visibleRangeStartMs)));
		const endSecond = Math.min(
			totalDuration.toSeconds(),
			Math.ceil(timelineMsToSeconds(visibleRangeEndMs))
		);
		const count = Math.max(0, endSecond - startSecond + 1);
		return Array.from({ length: count }, (_, index) => startSecond + index);
	});
	const orderedTrackItems = $derived.by(() => {
		const order = globalState.settings?.persistentUiState.timelineTrackOrder ?? [];
		return globalState
			.currentProject!.content.timeline.tracks.map((track, index) => ({ track, index }))
			.filter(
				({ track }) =>
					!(track.type === TrackType.CustomClip && getTimelineCustomClips().length === 0)
			)
			.sort((a, b) => {
				const aIndex = order.indexOf(a.track.type);
				const bIndex = order.indexOf(b.track.type);
				return (aIndex === -1 ? order.length : aIndex) - (bIndex === -1 ? order.length : bIndex);
			});
	});

	$effect(() => registerTimelineShortcuts(() => timelineTracksDiv));

	/**
	 * Ajuste le zoom de la timeline avec la même logique que la molette.
	 * @param {number} direction Sens de variation.
	 * @param {number} [x] Abscisse de la souris dans la fenêtre.
	 * @returns {void}
	 */
	function adjustTimelineZoom(direction: number, x?: number): void {
		if (!timelineTracksDiv) return;
		const state = timelineState();
		const width = timelineTracksDiv.clientWidth - headerWidth;
		const cursor = timeToPixels(state.cursorPosition, state.zoom) - timelineTracksDiv.scrollLeft;
		const offset =
			x === undefined
				? cursor >= 0 && cursor <= width
					? cursor
					: width / 2
				: Math.max(0, x - timelineTracksDiv.getBoundingClientRect().left - headerWidth);
		const anchor = pixelsToTime(timelineTracksDiv.scrollLeft + offset, state.zoom);
		void zoomAt(timelineTracksDiv, state, state.zoom + direction * 0.75, anchor, offset);
	}

	$effect(() => {
		// Synchronisation des clips bouclés
		if (globalState.currentProject) {
			const timeline = globalState.currentProject.content.timeline;
			const longestMs = timeline.getLongestTrackDurationIgnoringLoopedVideo().ms;

			const videoTrack = timeline.tracks.find((t) => t.type === TrackType.Video);
			if (videoTrack) {
				const loopedClip = videoTrack.clips.find(
					(clip) => clip instanceof AssetClip && (clip as AssetClip).loopUntilAudioEnd
				);

				if (loopedClip && loopedClip.endTime !== longestMs) {
					ProjectHistoryManager.ignore(() => {
						loopedClip.setEndTime(longestMs);
					});
				}
			}
		}
	});

	onMount(() => {
		// Restitue le scroll
		if (timelineTracksDiv) {
			timelineTracksDiv.scrollLeft = timelineState().scrollX;
			syncScroll();
			tracksViewportWidth = timelineTracksDiv.clientWidth;

			tracksResizeObserver = new ResizeObserver((entries) => {
				const [entry] = entries;
				if (!entry) return;
				tracksViewportWidth = entry.contentRect.width;
			});
			tracksResizeObserver.observe(timelineTracksDiv);
		}

		// Au cas où il serait en false après un changement de taille de sous-titre
		globalState.getTimelineState.showCursor = true;

		globalState.getVideoPreviewState.scrollTimelineToCursor = scrollTimelineToCursor;

		return () => {
			tracksResizeObserver?.disconnect();
			tracksResizeObserver = null;
		};
	});

	$effect(() => {
		const scrollX = timelineState().scrollX;
		const range = timelineRanges(
			scrollX,
			tracksViewportWidth,
			headerWidth,
			timelineState().zoom,
			totalDuration.ms
		);
		thumbnailRangeStartMs = range.start;
		thumbnailRangeEndMs = range.end;
		visibleRangeStartMs = range.first;
		visibleRangeEndMs = range.last;
	});

	$effect(() => {
		const cursorPosition = timelineState().cursorPosition;
		const clipUnderCursor = globalState.getSubtitleTrack?.getCurrentClip(cursorPosition);

		if (!(isTimedSubtitle(clipUnderCursor) || clipUnderCursor instanceof PredefinedSubtitleClip)) {
			return;
		}

		// La lecture d'un avertissement ne change pas la source des analyses en attente.
		ProjectHistoryManager.ignore(() => markClipAsVerified(clipUnderCursor));
	});

	const cursorPixelPosition = $derived(position(timelineState().cursorPosition));
	let lastPlaybackScroll: number | undefined;

	$effect(() => {
		if (
			!timelineTracksDiv ||
			!globalState.currentProject?.projectEditorState.videoPreview.isPlaying
		) {
			lastPlaybackScroll = undefined;
			return;
		}

		const left = cursorPixelPosition - (tracksViewportWidth + headerWidth) / 2;
		// Un défilement manuel suspend le suivi jusqu'à la reprise ou au recentrage explicite.
		if (
			lastPlaybackScroll !== undefined &&
			Math.abs(timelineTracksDiv.scrollLeft - lastPlaybackScroll) > 1
		)
			return;
		timelineTracksDiv.scrollLeft = left;
		lastPlaybackScroll = timelineTracksDiv.scrollLeft;
	});

	/**
	 * Centre les pistes sur le curseur et réactive le suivi de lecture.
	 * @returns {void}
	 */
	function scrollTimelineToCursor(): void {
		if (!timelineTracksDiv) return;
		lastPlaybackScroll = undefined;
		timelineTracksDiv.scrollLeft =
			cursorPixelPosition - (timelineTracksDiv.clientWidth + headerWidth) / 2;
	}

	// Fonction pour déterminer l'intervalle d'affichage des timestamps selon le zoom
	function getTimestampInterval(zoom: number): number {
		if (zoom >= 50) return 1; // Chaque seconde
		if (zoom >= 30) return 2; // Toutes les 2 secondes
		if (zoom >= 20) return 5; // Toutes les 5 secondes
		if (zoom >= 10) return 10; // Toutes les 10 secondes
		if (zoom >= 5) return 15; // Toutes les 15 secondes
		if (zoom >= 2) return 30; // Toutes les 30 secondes
		return 60; // Chaque minute
	}

	// Fonction pour determiner si on doit afficher un timestamp a cette position
	function shouldShowTimestamp(secondIndex: number, zoom: number): boolean {
		const interval = getTimestampInterval(zoom);
		return secondIndex % interval === 0;
	}

	/**
	 * Déplace le curseur depuis la règle ou les pistes.
	 * @param {MouseEvent} event Point de visée dans la fenêtre.
	 * @param {boolean} [dragging] Déplacement continu du curseur.
	 * @returns {void}
	 */
	function seek(event: MouseEvent, dragging = false): void {
		if (!timelineTracksDiv || !(event.target instanceof Element)) return;
		if (
			event.target.closest('.track-left-part, .ruler-header-spacer, button, input, .material-icons')
		)
			return;
		const x = event.clientX - timelineTracksDiv.getBoundingClientRect().left;
		if (x < headerWidth) return;
		const state = timelineState();
		state.cursorPosition = Math.max(
			1,
			Math.min(
				totalDuration.ms,
				pixelsToTime(x + timelineTracksDiv.scrollLeft, state.zoom, headerWidth)
			)
		);
		state.movePreviewTo = state.cursorPosition;
		state.wasCursorDragged = dragging;
	}

	/**
	 * Aligne la règle et les clips sur la barre des pistes, seule source du défilement horizontal.
	 * @returns {void}
	 */
	function syncScroll(): void {
		if (!timelineTracksDiv) return;
		const left = timelineTracksDiv.scrollLeft;
		if (timelineDiv) timelineDiv.scrollLeft = left;
		if (tracksViewport) tracksViewport.scrollLeft = left;
		timelineState().scrollX = left;
	}

	/**
	 * Vérifie si une option de raccourci timeline correspond à l'événement de molette.
	 * @param {string} shortcut Option de raccourci enregistrée.
	 * @param {WheelEvent} event Événement de molette courant.
	 * @returns {boolean} `true` si l'option correspond aux touches maintenues.
	 */
	function matchesTimelineWheelShortcut(shortcut: string, event: WheelEvent): boolean {
		if (shortcut === 'scroll') return !event.ctrlKey && !event.shiftKey && !event.altKey;
		if (shortcut === 'control') return event.ctrlKey && !event.shiftKey && !event.altKey;
		if (shortcut === 'shift') return !event.ctrlKey && event.shiftKey && !event.altKey;
		if (shortcut === 'control+shift') return event.ctrlKey && event.shiftKey && !event.altKey;
		if (shortcut === 'alt') return !event.ctrlKey && !event.shiftKey && event.altKey;
		return false;
	}

	/**
	 * Vérifie si une action timeline est déclenchée par l'événement de molette.
	 * @param {keyof Settings['shortcuts']['TIMELINE']} action Action timeline à tester.
	 * @param {WheelEvent} event Événement de molette courant.
	 * @returns {boolean} `true` si au moins une option enregistrée correspond.
	 */
	function isTimelineWheelAction(
		action: keyof Settings['shortcuts']['TIMELINE'],
		event: WheelEvent
	): boolean {
		const shortcuts = globalState.settings?.shortcuts.TIMELINE[action].keys ?? [];
		return shortcuts.some((shortcut) => matchesTimelineWheelShortcut(shortcut, event));
	}

	function handleMouseWheelWheeling(event: WheelEvent) {
		if (
			(event.deltaX !== 0 && Math.abs(event.deltaX) > Math.abs(event.deltaY)) ||
			isTimelineWheelAction('HORIZONTAL_SCROLL', event)
		) {
			if (!timelineTracksDiv) return;

			event.preventDefault();
			timelineTracksDiv.scrollLeft += event.deltaX || event.deltaY;
			return;
		}

		if (isTimelineWheelAction('ZOOM', event)) {
			event.preventDefault();
			adjustTimelineZoom(event.deltaY > 0 ? -1 : 1, event.clientX);

			return;
		}

		if (
			isTimelineWheelAction('FRAME_BY_FRAME_SCROLL', event) &&
			!globalState.getVideoPreviewState.isPlaying
		) {
			event.preventDefault();
			const direction = event.deltaY > 0 ? 1 : -1;
			moveCursorByFrame(direction);

			return;
		}

		if (!isTimelineWheelAction('VERTICAL_SCROLL', event)) return;

		event.preventDefault();
		if (timelineTracksDiv) {
			timelineTracksDiv.scrollTop += event.deltaY;
		}
	}

	async function dismissTimelineWheelHints(): Promise<void> {
		if (!globalState.settings) return;
		globalState.settings.persistentUiState.showTimelineWheelHints = false;
		await Settings.save();
	}

	/**
	 * Déplace une piste dans l'ordre d'affichage global de la timeline.
	 * @param {Track} track Piste à déplacer.
	 * @param {number} direction Direction du déplacement (`-1` vers le haut, `1` vers le bas).
	 * @returns {Promise<void>}
	 */
	async function moveTimelineTrack(track: Track, direction: number): Promise<void> {
		const settings = globalState.settings;
		if (!settings) return;

		const visibleTracks = orderedTrackItems;
		const displayIndex = visibleTracks.findIndex((item) => item.track === track);
		const swapTarget = visibleTracks[displayIndex + direction]?.track;
		if (!swapTarget) return;

		const allTypes = globalState.currentProject!.content.timeline.tracks.map((item) => item.type);
		const savedOrder = settings.persistentUiState.timelineTrackOrder.filter((type) =>
			allTypes.includes(type)
		);
		const order = [...savedOrder, ...allTypes.filter((type) => !savedOrder.includes(type))];
		const trackIndex = order.indexOf(track.type);
		const targetIndex = order.indexOf(swapTarget.type);
		if (trackIndex === -1 || targetIndex === -1) return;

		[order[trackIndex], order[targetIndex]] = [order[targetIndex], order[trackIndex]];
		settings.persistentUiState.timelineTrackOrder = order;
		await Settings.save();
	}
</script>

<section
	dir="ltr"
	class="overflow-hidden min-w-0 timeline-section flex-1 min-h-0"
	style="height: {100 -
		globalState.settings!.persistentUiState.projectEditorLayout.upperSectionHeight}%;"
>
	<div
		use:timelineGestures={() => ({
			tracks: timelineTracksDiv,
			view: timelineState(),
			header: headerWidth
		})}
		class="timeline-container select-none"
		class:compact
		class:touch={display.touchControls}
		style:--timeline-header={headerWidth + 'px'}
		onwheel={handleMouseWheelWheeling}
	>
		{#if display.touchControls}
			<TimelineToolbar tracks={timelineTracksDiv} {tools} />
		{/if}
		<!-- Timeline Header -->
		<div class="timeline-ruler" bind:this={timelineDiv} style:width={tracksViewportWidth + 'px'}>
			<div
				class="ruler-content touch-none"
				onpointerdown={(event) => {
					if (
						event.pointerType !== 'touch' ||
						(event.target instanceof Element && event.target.closest('.ruler-header-spacer'))
					)
						return;
					scrub(event, {
						keepCursor: true,
						move: (point) => seek(point, true),
						end: () => {
							timelineState().wasCursorDragged = false;
						}
					});
				}}
				style="width: {timelineWidth}px;"
				onclick={(event) => seek(event)}
				onmousemove={(event) =>
					event.buttons === 1 && timelineState().showCursor && seek(event, true)}
				role="button"
				tabindex="0"
			>
				<!-- Header spacer for alignment -->
				<div class="ruler-header-spacer">
					<div class="ruler-zoom-controls">
						<button
							class="ruler-zoom-button"
							type="button"
							title={$LL.editor.zoomOut()}
							aria-label={$LL.editor.zoomOut()}
							onclick={(event) => {
								event.stopPropagation();
								adjustTimelineZoom(-1);
							}}
						>
							<span class="material-icons-outlined text-[18px]!">zoom_out</span>
						</button>
						<button
							class="ruler-zoom-button"
							type="button"
							title={$LL.editor.zoomIn()}
							aria-label={$LL.editor.zoomIn()}
							onclick={(event) => {
								event.stopPropagation();
								adjustTimelineZoom(1);
							}}
						>
							<span class="material-icons-outlined text-[18px]!">zoom_in</span>
						</button>
					</div>
				</div>

				<!-- Time markers -->
				{#each visibleSeconds as i (i)}
					{#if shouldShowTimestamp(i, timelineState().zoom)}
						<div
							class="time-marker"
							class:major={getTimestampInterval(timelineState().zoom) >= 10 &&
								i % (getTimestampInterval(timelineState().zoom) * 2) === 0}
							style="left: {position(timelineSecondsToMs(i))}px;"
						>
							<div class="time-label z-5">
								{new Duration(timelineSecondsToMs(i)).getFormattedTime(true)}
							</div>
							<div class="time-tick"></div>
						</div>
					{/if}
				{/each}

				<TimelineKeyframeMarkers
					times={globalState.getAllStyleKeyframeTimes()}
					zoom={timelineState().zoom}
					offset={headerWidth}
				/>

				<!-- Playhead cursor in ruler -->
				<div
					class="playhead-ruler"
					style="left: {cursorPixelPosition}px; opacity: {timelineState().showCursor ? 1 : 0};"
				>
					<div class="playhead-handle"></div>
				</div>
			</div>
		</div>

		<!-- Timeline Tracks Area -->
		<div
			class="timeline-tracks"
			onscroll={syncScroll}
			id="timeline"
			bind:this={timelineTracksDiv}
			style:--timeline-width={timelineWidth + 'px'}
		>
			<div
				class="tracks-viewport"
				bind:this={tracksViewport}
				style:width={tracksViewportWidth + 'px'}
			>
				<div
					class="tracks-content grid outline-none"
					onclick={(event) => seek(event)}
					onmousemove={(event) =>
						event.buttons === 1 && timelineState().showCursor && seek(event, true)}
					role="button"
					tabindex="0"
				>
					<!-- Background grid -->
					<div class="timeline-grid">
						{#each visibleSeconds as i (i)}
							<div
								class="grid-line"
								class:major={shouldShowTimestamp(i, timelineState().zoom)}
								style="left: {position(timelineSecondsToMs(i))}px;"
							></div>
						{/each}
					</div>

					<!-- Track lanes -->
					<div class="track-lanes">
						{#each orderedTrackItems as { track, index }, displayIndex (track.type)}
							<TrackComponent
								{compact}
								bind:track={globalState.currentProject!.content.timeline.tracks[index]}
								{visibleRangeStartMs}
								{visibleRangeEndMs}
								{thumbnailRangeStartMs}
								{thumbnailRangeEndMs}
								canMoveUp={displayIndex > 0}
								canMoveDown={displayIndex < orderedTrackItems.length - 1}
								onMoveUp={() => void moveTimelineTrack(track, -1)}
								onMoveDown={() => void moveTimelineTrack(track, 1)}
							/>
						{/each}
					</div>

					<!-- Main playhead cursor -->
					<div
						class="playhead-cursor"
						id="cursor"
						style="left: {cursorPixelPosition}px; opacity: {timelineState().showCursor ? 1 : 0};"
					></div>

					<!-- Export range overlay when in Export tab -->
					{#if globalState.currentProject!.projectEditorState.currentTab === ProjectEditorTabs.Export}
						<div
							class="export-range-overlay"
							style="left: {position(globalState.getExportState.videoStartTime)}px;
							   width: {timeToPixels(
								globalState.getExportState.videoEndTime - globalState.getExportState.videoStartTime,
								timelineState().zoom
							)}px;"
						></div>
						<div
							class="export-range-border export-start"
							style="left: {position(globalState.getExportState.videoStartTime)}px;"
						></div>
						<div
							class="export-range-border export-end"
							style="left: {position(globalState.getExportState.videoEndTime)}px;"
						></div>
						{#each globalState.getExportState.skipRanges ?? [] as range (range)}
							<div
								class="skip-range-overlay"
								style="left: {position(range.startTime)}px;
								width: {timeToPixels(Math.max(0, range.endTime - range.startTime), timelineState().zoom)}px;"
							></div>
							<div
								class="skip-range-border skip-start"
								style="left: {position(range.startTime)}px;"
							></div>
							<div
								class="skip-range-border skip-end"
								style="left: {position(range.endTime)}px;"
							></div>
						{/each}
					{/if}
				</div>
			</div>
		</div>

		{#if globalState.shared.quickTimelineEditor.active}
			<QuickTimelineEditorOverlay />
		{/if}
		<div
			class="subtitle-resize-hint hidden absolute bottom-5 left-[calc(var(--timeline-header)+8px)] right-2 z-50 w-fit max-w-[calc(100%-var(--timeline-header)-16px)] rounded-md bg-white px-3 py-2 text-xs text-black shadow-md pointer-events-none"
		>
			{Reflect.get($LL.editor, 'subtitleResizeShiftHint')()}
		</div>
	</div>
</section>

{#if !compact && !display.touchControls && (globalState.settings?.persistentUiState.showTimelineWheelHints ?? true)}
	<div
		class="fixed right-0 bottom-0 z-[1200] text-[10px] leading-[1.2] text-thirdly bg-secondary opacity-40 border border-color rounded-tl-md px-2 pb-2 pt-1 pointer-events-auto select-none backdrop-blur-[4px] hover:opacity-100 transition-opacity duration-150"
		aria-hidden="true"
	>
		<button
			class="absolute right-1 top-0 text-[15px] bg-primary leading-none text-thirdly hover:text-primary pointer-events-auto"
			type="button"
			onclick={dismissTimelineWheelHints}
			aria-label="Dismiss timeline wheel hints"
		>
			×
		</button>
		<div>Ctrl + Scroll = Zoom</div>
		<div>Ctrl + Shift + Scroll = Horizontal Scroll</div>
		<div>Scroll = Vertical Scroll</div>
		<div>Alt + Scroll = Frame-by-frame Cursor</div>
	</div>
{/if}

<style>
	.timeline-container:not(.compact):has(:global([data-resizing-without-shift='true']))
		.subtitle-resize-hint {
		display: block;
	}

	.timeline-container {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--timeline-bg-primary);
		border-top: 1px solid var(--border-color);
		position: relative;
	}

	.touch .timeline-ruler {
		height: 34px;
		flex-shrink: 0;
	}
	.touch .ruler-zoom-button {
		height: 32px;
		width: 32px;
	}
	.compact .time-label {
		font-size: 11px;
	}
	.timeline-tracks {
		touch-action: pan-x pan-y;
		overscroll-behavior: contain;
	}
	.touch :global(.timeline-grip) {
		width: 20px;
		max-width: 32%;
		display: grid;
		place-items: center;
	}
	.touch :global(.timeline-grip)::after {
		content: '';
		height: 45%;
		width: 3px;
		border-radius: 4px;
		background: rgb(255 255 255 / 55%);
		box-shadow: 0 0 2px #0008;
	}
	/* Timeline Ruler */
	.timeline-ruler {
		height: 20px;
		background: var(--timeline-ruler-bg);
		border-bottom: 1px solid var(--timeline-track-border);
		overflow: hidden;
		position: relative;
		z-index: 10;
	}

	.ruler-content {
		height: 100%;
		position: relative;
		min-width: 100%;
		cursor: crosshair;
	}

	.ruler-header-spacer {
		position: sticky;
		left: 0;
		width: var(--timeline-header);
		height: 100%;
		background: var(--timeline-ruler-bg);
		border-right: 1px solid var(--timeline-track-border);
		z-index: 21;
		pointer-events: auto;
		cursor: default;
	}

	.ruler-zoom-controls {
		position: absolute;
		left: 4px;
		top: 50%;
		transform: translateY(-50%);
		display: flex;
		gap: 2px;
		z-index: 6;
	}

	.ruler-zoom-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--text-secondary);
		transition:
			color 0.15s ease,
			background-color 0.15s ease,
			border-color 0.15s ease;
	}

	.ruler-zoom-button:hover {
		color: var(--text-primary);
		background: var(--bg-primary);
		border-color: var(--accent);
	}

	.ruler-zoom-button:active {
		transform: translateY(1px);
	}

	.time-marker {
		position: absolute;
		top: 0;
		height: 100%;
		pointer-events: none;
	}

	.time-label {
		position: absolute;
		top: 2px;
		left: 0;
		transform: translateX(-50%);
		font-size: 10px;
		font-weight: 500;
		color: var(--timeline-timestamp);
		font-family: 'JetBrains Mono', 'SF Mono', 'Monaco', 'Cascadia Code', monospace;
		text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
		white-space: nowrap;
	}

	.time-marker.major .time-label {
		color: var(--timeline-timestamp-major);
		font-weight: 600;
		font-size: 11px;
	}

	.time-tick {
		position: absolute;
		bottom: 0;
		left: 0;
		width: 1px;
		height: 8px;
		background: var(--timeline-grid-minor);
		transform: translateX(-50%);
	}

	.time-marker.major .time-tick {
		height: 12px;
		width: 2px;
		background: var(--timeline-grid-major);
		box-shadow: 0 0 4px rgba(88, 166, 255, 0.3);
	}

	/* Playhead in ruler */
	.playhead-ruler {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 2px;
		background: var(--timeline-cursor);
		box-shadow: 0 0 8px var(--timeline-cursor-shadow);
		z-index: 20;
		pointer-events: none;
	}

	.playhead-handle {
		position: absolute;
		top: -2px;
		left: -6px;
		width: 14px;
		height: 8px;
		background: var(--timeline-cursor);
		clip-path: polygon(0 0, 100% 0, 50% 100%);
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
	}

	/* Timeline Tracks */
	.timeline-tracks {
		flex: 1;
		display: grid;
		grid-template-columns: var(--timeline-width);
		grid-template-rows: minmax(min-content, 1fr);
		overflow-x: auto;
		overflow-y: auto;
		background: var(--timeline-bg-secondary);
	}

	/* Le contenu reste fixe entre le déplacement de la barre et le rendu des nouveaux clips. */
	.tracks-viewport {
		position: sticky;
		left: 0;
		overflow: hidden;
	}

	.tracks-content {
		width: var(--timeline-width);
		min-height: calc(100% - 4px);
		position: relative;
		cursor: crosshair;
	}

	/* Timeline Grid */
	.timeline-grid {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		pointer-events: none;
	}

	.grid-line {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 1px;
		background: var(--timeline-grid-minor);
		opacity: 0.5;
	}

	.grid-line.major {
		width: 1px;
		background: var(--timeline-grid-major);
		opacity: 0.8;
	}
	/* Track Lanes */
	.track-lanes {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
	}

	/* Main Playhead Cursor */
	.playhead-cursor {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 2px;
		background: var(--timeline-cursor);
		box-shadow:
			0 0 8px var(--timeline-cursor-shadow),
			0 0 16px rgba(248, 81, 73, 0.2);
		z-index: 100;
		pointer-events: none;
	}

	.playhead-cursor::before {
		content: '';
		position: absolute;
		bottom: -4px;
		left: -6px;
		width: 14px;
		height: 8px;
		background: var(--timeline-cursor);
		clip-path: polygon(50% 0, 0 100%, 100% 100%);
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
	}

	/* Export Range Visualization */
	.export-range-overlay {
		position: absolute;
		top: 0;
		bottom: 0;
		background: rgba(34, 197, 94, 0.3);
		border: 1px solid rgba(34, 197, 94, 0.4);
		border-radius: 4px;
		z-index: 0;
		pointer-events: none;
	}

	.export-range-border {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 3px;
		background: #22c55e;
		z-index: 0;
		pointer-events: none;
		box-shadow: 0 0 8px rgba(34, 197, 94, 0.5);
	}

	.export-range-border.export-start {
		border-radius: 3px 0 0 3px;
	}

	.export-range-border.export-end {
		border-radius: 0 3px 3px 0;
		margin-left: -3px;
	}

	.export-range-border::after {
		content: '';
		position: absolute;
		top: -6px;
		left: -3px;
		width: 9px;
		height: 12px;
		background: #22c55e;
		clip-path: polygon(0 0, 100% 0, 50% 100%);
		box-shadow: 0 2px 6px rgba(34, 197, 94, 0.4);
	}

	.skip-range-overlay {
		position: absolute;
		top: 0;
		bottom: 0;
		background: rgba(168, 85, 247, 0.28);
		border: 1px solid rgba(168, 85, 247, 0.55);
		border-radius: 4px;
		z-index: 1;
		pointer-events: none;
	}

	.skip-range-border {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 3px;
		background: #a855f7;
		z-index: 1;
		pointer-events: none;
		box-shadow: 0 0 8px rgba(168, 85, 247, 0.65);
	}

	.skip-range-border.skip-end {
		margin-left: -3px;
	}

	.skip-range-border::after {
		content: '';
		position: absolute;
		top: -6px;
		left: -3px;
		width: 9px;
		height: 12px;
		background: #a855f7;
		clip-path: polygon(0 0, 100% 0, 50% 100%);
		box-shadow: 0 2px 6px rgba(168, 85, 247, 0.5);
	}
</style>
