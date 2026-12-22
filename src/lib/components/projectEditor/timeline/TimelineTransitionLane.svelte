<script lang="ts">
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import type { ProjectedTransition } from '$lib/editor/timeline/timelineEdits';
	import type { Track } from '$lib/classes/timeline/tracks';
	import { transitionRange, type TrackTransition } from '$lib/core/transitions';
	import {
		planTransition,
		sameTransitionCut,
		transitionCuts,
		type TransitionPlan
	} from '$lib/editor/timeline/transitionPlan';
	import { removeTransition, setTransition } from '$lib/editor/timeline/timelineTransitions';
	import { pixelsToTime, timeToPixels } from '$lib/editor/timeline/timelineGeometry';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { transitionLabels as labels } from '$lib/i18n/touchTimeline';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { createTimelineDrag } from './timelineDrag';
	import { addTransitionAtCursor, type TransitionDrag } from './timelineTransitions.svelte';
	import { inspectedTransition, selectTimelineTransition } from './timelineAssetClipboard.svelte';

	let {
		beginTransitionDrag,
		track,
		projected,
		preview,
		first,
		last
	}: {
		beginTransitionDrag: (event: PointerEvent, item: TransitionDrag) => void;
		track: Track;
		projected?: ProjectedTransition[];
		preview?: TransitionPlan;
		first: number;
		last: number;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const zoom = $derived(project.projectEditorState.timeline.zoom);
	const cuts = $derived(
		projected ??
			transitionCuts(project, track).map((cut) => ({
				...cut,
				item: track.transitions.find((transition) => sameTransitionCut(cut, transition))
			}))
	);
	const selected = $derived(inspectedTransition());
	const drag = createTimelineDrag();
	let menu: ReturnType<typeof ContextMenu> | undefined = $state();
	let menuCut = $state<{ time: number; transition?: TrackTransition }>();

	/** @param {MouseEvent} event Trigger position. @param {number} time Cut position. @param {TrackTransition} [transition] Existing effect. @returns {void} */
	function openMenu(event: MouseEvent, time: number, transition?: TrackTransition): void {
		event.stopPropagation();
		if (transition) selectTimelineTransition(track, transition);
		menuCut = { time, transition };
		menu?.show(event);
	}

	/**
	 * Resizes around the active alignment in a single undoable gesture.
	 * @param {PointerEvent} event Starting pointer.
	 * @param {TrackTransition} transition Transition to resize.
	 * @param {'start'|'end'} edge Dragged side.
	 * @returns {void}
	 */
	function resize(event: PointerEvent, transition: TrackTransition, edge: 'start' | 'end'): void {
		if (track.locked || event.button !== 0) return;
		const origin = event.clientX;
		const initialZoom = zoom;
		const initial = transition.duration;
		const factor = (edge === 'start' ? -1 : 1) * (transition.alignment === 'center' ? 2 : 1);
		event.preventDefault();
		event.stopPropagation();
		selectTimelineTransition(track, transition);
		drag(event, {
			label: 'resize transition',
			keepCursor: true,
			move: (point) => {
				const duration = Math.max(
					0.001,
					initial + factor * pixelsToTime(point.clientX - origin, initialZoom)
				);
				const result = planTransition(
					project,
					track,
					transition,
					transition,
					duration,
					transition.alignment
				);
				const current = track.transitions.find((item) => sameTransitionCut(item, transition));
				if (result && current && Math.abs(current.duration - result.transition.duration) >= 0.001)
					setTransition(project, track, result.transition);
			}
		});
	}
	const montage = $derived(globalState.settings?.shortcuts.MONTAGE);
</script>

<div class="transition-layer" inert={!!projected}>
	{#each cuts as cut (cut.outgoingId)}
		{@const item = cut.item}
		{#if item}
			{@const range = transitionRange(cut.time, item.duration, item.alignment)}
			{@const active = selected?.track === track && sameTransitionCut(selected.transition, item)}
			{@const title =
				$labels.effects[item.effect]() +
				' (' +
				(item.duration / 1000).toLocaleString($locale) +
				' s)'}
			{#if range.end >= first && range.start <= last}
				<div
					class="transition-band"
					class:active
					style:left={timeToPixels(range.start, zoom) + 'px'}
					style:width={timeToPixels(item.duration, zoom) + 'px'}
					data-transition-outgoing={item.outgoingId}
					data-transition-incoming={item.incomingId}
				>
					<button
						class="effect select-none touch-none"
						type="button"
						aria-pressed={active}
						{title}
						onclick={() => selectTimelineTransition(track, item)}
						oncontextmenu={(event) => openMenu(event, cut.time, item)}
						onpointerdown={(event) =>
							!track.locked &&
							beginTransitionDrag(event, { ...item, source: { track, transition: item } })}
					>
						<span class="truncate">{title}</span>
					</button>
					{#if !track.locked && item.alignment !== 'start'}
						<button
							class="handle handle-start"
							type="button"
							aria-label={$labels.resizeStart()}
							title={$labels.resizeStart()}
							onpointerdown={(event) => resize(event, item, 'start')}
						></button>
					{/if}
					{#if !track.locked && item.alignment !== 'end'}
						<button
							class="handle handle-end"
							type="button"
							aria-label={$labels.resizeEnd()}
							title={$labels.resizeEnd()}
							onpointerdown={(event) => resize(event, item, 'end')}
						></button>
					{/if}
				</div>
			{/if}
		{:else if !track.locked && cut.time >= first && cut.time <= last}
			<button
				class="cut material-icons-outlined"
				type="button"
				style:left={timeToPixels(cut.time, zoom) + 'px'}
				aria-label={$labels.add()}
				title={shortcutTitle($labels.add(), montage?.ADD_TRANSITION.keys)}
				onclick={() => addTransitionAtCursor(undefined, track, cut.time)}
				oncontextmenu={(event) => openMenu(event, cut.time)}>add</button
			>
		{/if}
	{/each}
	{#if preview}
		<div
			data-transition-draft
			class="transition-band placement"
			style:left={timeToPixels(preview.start, zoom) + 'px'}
			style:width={timeToPixels(preview.end - preview.start, zoom) + 'px'}
			role="status"
		>
			<span
				>{$labels[preview.transition.alignment]()} ({(
					preview.transition.duration / 1000
				).toLocaleString($locale)} s)</span
			>
		</div>
	{/if}
</div>

<ContextMenu bind:this={menu}>
	{#if menuCut}
		{@const { time, transition } = menuCut}
		{#if transition}
			<Item
				shortcut={montage?.DUPLICATE.keys}
				disabled={track.locked}
				onclick={() =>
					addTransitionAtCursor({ ...transition, id: transition.effect }, track, undefined, true)}
				>{$labels.duplicate()}</Item
			>
			<Item
				shortcut={montage?.DELETE_SELECTION.keys}
				disabled={track.locked}
				onclick={() => removeTransition(project, track, transition)}>{$LL.common.delete()}</Item
			>
		{:else}
			<Item
				shortcut={montage?.ADD_TRANSITION.keys}
				disabled={track.locked}
				onclick={() => addTransitionAtCursor(undefined, track, time)}>{$labels.add()}</Item
			>
		{/if}
	{/if}
</ContextMenu>

<style>
	.transition-layer {
		position: absolute;
		inset: 0 0 0 var(--timeline-header);
		z-index: 8;
		pointer-events: none;
	}
	.transition-layer[inert] {
		z-index: 12;
	}
	.transition-band {
		position: absolute;
		top: 3px;
		height: min(1.35rem, 55%);
		border: 1px solid var(--lane-color);
		border-radius: 0.3rem;
		background: linear-gradient(
			128deg,
			color-mix(in srgb, var(--lane-color) 45%, var(--bg-primary)) 0 49%,
			color-mix(in srgb, var(--lane-color) 23%, var(--bg-primary)) 50%
		);
	}
	.transition-band.active {
		outline: 1px solid var(--accent-primary);
	}
	.effect {
		display: flex;
		align-items: center;
		width: 100%;
		height: 100%;
		min-width: 0;
		overflow: hidden;
		padding-inline: 0.28rem;
		pointer-events: auto;
		cursor: grab;
		white-space: nowrap;
		font-size: 0.68rem;
	}
	.handle {
		position: absolute;
		inset-block: 0;
		width: 0.24rem;
		max-width: 24%;
		pointer-events: auto;
		cursor: ew-resize;
	}
	.handle:hover,
	.handle:focus-visible {
		background: var(--accent-primary);
	}
	.handle-start {
		inset-inline-start: 0;
	}
	.handle-end {
		inset-inline-end: 0;
	}
	.cut {
		position: absolute;
		top: 3px;
		transform: translateX(-50%);
		width: 1.05rem;
		height: 1.05rem;
		border-radius: 0.25rem;
		font-size: 0.95rem;
		line-height: 1;
		background: var(--bg-primary);
		color: var(--lane-color);
		opacity: 0;
		pointer-events: auto;
	}
	.cut:hover,
	.cut:focus-visible {
		opacity: 1;
	}
	.placement {
		z-index: 2;
		background: color-mix(in srgb, var(--lane-color) 25%, var(--bg-primary));
		border-style: dashed;
	}
	.placement span {
		position: absolute;
		top: 100%;
		left: 0;
		padding: 0.1rem 0.25rem;
		border-radius: 0.2rem;
		background: var(--bg-primary);
		font-size: 0.72rem;
		white-space: nowrap;
	}
</style>
