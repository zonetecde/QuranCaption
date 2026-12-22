<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { pixelsToTime, timeToPixels } from '$lib/editor/timeline/timelineGeometry';
	import { toggleLayer } from '$lib/services/styles/OverlayLayerService';
	import { editScreen } from '$lib/editor/styles/screenEffects';
	import { inspectScreen, screenLabels } from '../tabs/animations/animationUi.svelte';
	import { layerCopy } from '../videoPreview/layers';
	import { createTimelineDrag } from './timelineDrag';

	let { zoom, header }: { zoom: number; header: number } = $props();
	const project = $derived(globalState.currentProject!);
	const content = $derived(project.content);
	const duration = $derived(content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms);
	const drag = createTimelineDrag();
	/** @param {PointerEvent} event Début du geste. @param {string} id Calque. @param {number} edge Bord ou déplacement. @returns {void} */
	function move(event: PointerEvent, id: string, edge: number): void {
		event.stopPropagation();
		if (content.layerFlags[id]?.locked) return;
		const fx = content.screenEffects[id];
		const start = fx.start,
			end = Math.min(duration, fx.end ?? duration);
		drag(event, {
			label: 'edit screen',
			keepCursor: true,
			move: (e) => {
				const shift = Math.round(pixelsToTime(e.clientX - event.clientX, zoom));
				if (edge < 0)
					editScreen(content, id, { start: Math.max(0, Math.min(end - 1, start + shift)), end });
				else if (edge > 0)
					editScreen(content, id, { end: Math.min(duration, Math.max(start + 1, end + shift)) });
				else {
					const delta = Math.max(-start, Math.min(duration - end, shift));
					if (delta || end - start < duration)
						editScreen(content, id, { start: start + delta, end: end + delta });
				}
			}
		});
	}
</script>

{#each globalState.overlayOrder.filter((id) => content.screenEffects[id]).reverse() as id (id)}
	{@const fx = content.screenEffects[id]}
	{@const flags = content.layerFlags[id]}
	{@const name = $screenLabels[fx.kind]()}
	{@const end = Math.min(duration, fx.end ?? duration)}
	<div class="screen-lane" class:muted={flags?.hidden}>
		<div class="head" style:width={header + 'px'}>
			<button
				class="truncate grow text-start"
				onclick={(e) => {
					e.stopPropagation();
					inspectScreen(project, id);
				}}>{name}</button
			>
			<button
				class="material-icons-outlined"
				title={flags?.hidden ? $layerCopy.layerShow() : $layerCopy.layerHide()}
				onclick={(e) => {
					e.stopPropagation();
					toggleLayer(content, id, 'hidden');
				}}>{flags?.hidden ? 'visibility_off' : 'visibility'}</button
			>
			<button
				class="material-icons-outlined"
				title={flags?.locked ? $layerCopy.layerUnlock() : $layerCopy.layerLock()}
				onclick={(e) => {
					e.stopPropagation();
					toggleLayer(content, id, 'locked');
				}}>{flags?.locked ? 'lock' : 'lock_open'}</button
			>
		</div>
		{#if end > fx.start}
			<button
				class="bar"
				title={name}
				class:chosen={project.projectEditorState.stylesEditor.screenId === id}
				style:left={timeToPixels(fx.start, zoom, header) + 'px'}
				style:width={timeToPixels(end - fx.start, zoom) + 'px'}
				onpointerdown={(e) => move(e, id, Number((e.target as HTMLElement).dataset.edge ?? 0))}
				onclick={(e) => {
					e.stopPropagation();
					inspectScreen(project, id);
				}}
			>
				<span data-edge="-1"></span>{name}
				{#each fx.keys as key}<i style:left={timeToPixels(key.time, zoom) + 'px'}></i>{/each}
				<span data-edge="1"></span>
			</button>
		{/if}
	</div>
{/each}

<style>
	.screen-lane {
		height: 32px;
		position: relative;
		flex-shrink: 0;
		border-bottom: 1px solid var(--timeline-track-border);
		font-size: 11px;
	}
	.head {
		position: sticky;
		left: 0;
		display: flex;
		align-items: center;
		height: 100%;
		padding-inline: 6px;
		z-index: 2;
		background: var(--bg-secondary);
		gap: 4px;
	}
	button {
		cursor: pointer;
	}
	.material-icons-outlined {
		font-size: 15px;
	}
	.bar {
		position: absolute;
		top: 2px;
		height: 27px;
		background: color-mix(in srgb, var(--accent-primary) 23%, var(--bg-secondary));
		border: 1px solid var(--accent-primary);
		border-radius: 5px;
		text-align: left;
		padding-inline: 16px;
		cursor: grab;
		overflow: hidden;
		white-space: nowrap;
		touch-action: none;
	}
	.bar.chosen {
		box-shadow: inset 0 0 0 1px var(--accent-primary);
	}
	.muted .bar {
		opacity: 0.42;
	}
	span {
		width: 13px;
		height: 100%;
		position: absolute;
		top: 0;
		background: #ffffff20;
		cursor: ew-resize;
	}
	span:first-child {
		left: 0;
	}
	span:last-child {
		right: 0;
	}
	i {
		position: absolute;
		bottom: 2px;
		width: 6px;
		height: 6px;
		transform: rotate(45deg);
		background: var(--accent-primary);
	}
</style>
