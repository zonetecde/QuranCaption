<script lang="ts">
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import Timeline from '../../timeline/Timeline.svelte';
	import TimelineRow from '../../TimelineRow.svelte';

	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { clock } from '../subtitlesEditor/desk';
	import { excludeTimeRanges, type TimeRange } from '$lib/services/export/exportRanges';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import MenuItem from '$lib/components/shared/MenuItem.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { timelineSnapPoints } from '$lib/editor/timeline/timelineEdits';
	import {
		exportVerseOptions,
		getVerseRangeSliderIndexes,
		type VerseRangeSliderOption
	} from './VerseRangeSlider';
	import type { ExportSkipRange } from '$lib/classes/project/ProjectEditorState.svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import { unitAtCursor } from './VerseRangeSlider';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import toast from 'svelte-5-french-toast';
	import { onDestroy, onMount } from 'svelte';
	let {
		ranges,
		removeSkipRange,
		onTrim,
		fileStarts = [],
		verses: suppliedVerses,
		imageUnits,
		imageStart = $bindable(0),
		imageEnd = $bindable(0)
	}: {
		ranges: TimeRange[];
		removeSkipRange?: (index: number) => void;
		onTrim?: () => void;
		fileStarts?: number[];
		verses?: VerseRangeSliderOption[];
		imageUnits?: VerseRangeSliderOption[];
		imageStart?: number;
		imageEnd?: number;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const opts = $derived(globalState.getExportState);
	const player = $derived(globalState.getVideoPreviewState);
	const timeline = $derived(globalState.getTimelineState);
	const duration = $derived(Math.max(1, project.content.timeline.getLongestTrackDuration().ms));

	const verses = $derived(suppliedVerses ?? exportVerseOptions(globalState.getSubtitleTrack.clips));
	const units = $derived(imageUnits ?? (opts.exportRangeMode === 'verse' ? verses : undefined));
	const byTime = $derived(!imageUnits && (opts.exportRangeMode === 'time' || !!onTrim));
	const disabled = $derived(!byTime && (!units?.length || (imageUnits && !ranges.length)));
	const rangeStart = $derived(imageUnits ? ranges[0]?.start : opts.videoStartTime);
	const rangeEnd = $derived(imageUnits ? ranges[0]?.end : opts.videoEndTime);
	const skipped = $derived.by(() => {
		// Séparer les coupes aux poignées pour ne hachurer que la partie sélectionnée.
		const start = Math.max(0, Math.min(rangeStart ?? 0, duration));
		const end = Math.max(start, Math.min(rangeEnd ?? start, duration));
		return excludeTimeRanges(
			[
				{ start: 0, end: start },
				{ start, end },
				{ start: end, end: duration }
			],
			ranges
		);
	});
	const cuts = $derived(
		skipped.filter((r) => r.end > rangeStart && r.start < Math.min(rangeEnd, duration))
	);
	const skipOverlay = $derived.by(() => {
		const start = rangeStart ?? 0;
		const end = Math.min(rangeEnd ?? start, duration);
		const stops = cuts.map((r) => {
			const from = ((r.start - start) * 100) / (end - start);
			const to = ((r.end - start) * 100) / (end - start);
			return `transparent ${from}%, #ff9933 ${from}% ${to}%, transparent ${to}%`;
		});
		return stops.length ? `linear-gradient(to right, ${stops.join(', ')})` : 'none';
	});
	let rail: HTMLDivElement;
	let skipMenu = $state<ReturnType<typeof ContextMenu>>();
	let selectedSkip: ExportSkipRange | undefined;

	/**
	 * Les hachures laissent passer les gestes vers les pistes situées en dessous.
	 * @param {MouseEvent} event Clic droit dans la timeline.
	 * @returns {void}
	 */
	function openSkipMenu(event: MouseEvent): void {
		if (!byTime || !removeSkipRange || !opts.skipRanges.length) return;
		const { left, top, bottom } = rail.parentElement!.getBoundingClientRect();
		if (event.clientX < left || event.clientY < top || event.clientY > bottom) return;
		const rect = rail.getBoundingClientRect();
		const ms = ((event.clientX - rect.left) * duration) / rect.width;
		if (ms < rangeStart || ms > rangeEnd) return;
		selectedSkip = opts.skipRanges.find((r) => r.startTime <= ms && ms < r.endTime);
		if (selectedSkip) skipMenu?.show(event);
	}

	const playing = $derived(player.isPlaying);
	let snap = $state(true);
	type Edge = 'start' | 'end';
	const keys = $derived(globalState.settings?.shortcuts?.TIMELINE);
	$effect(() => {
		if (!keys || disabled || (!byTime && !imageUnits && opts.exportRangeMode !== 'verse')) return;
		return ShortcutService.registerShortcuts([
			{ key: keys.EXPORT_START, onKeyDown: () => mark('start') },
			{ key: keys.EXPORT_END, onKeyDown: () => mark('end') }
		]);
	});

	/** @param {Edge} edge Borne à placer au curseur sans déplacement ni magnétisme. @returns {void} */
	function mark(edge: Edge): void {
		const ms = timeline.cursorPosition;
		const index = units ? unitAtCursor(units, ms, edge) : -1;
		const start = edge === 'start';
		const value = units ? units[index][start ? 'startTime' : 'endTime'] : ms;
		if (value < 0 || value > duration || (start ? value >= rangeEnd : value <= rangeStart)) {
			toast($LL.export.desk.empty());
			return;
		}
		if (imageUnits) {
			if (start) imageStart = index;
			else imageEnd = index;
		} else
			ProjectHistoryManager.track('trim export', () => {
				opts[start ? 'videoStartTime' : 'videoEndTime'] = value;
				onTrim?.();
			});
	}
	let moving = $state.raw<{
		id: number;
		x: number;
		origin: number;
		edge?: Edge;
		skip?: ExportSkipRange;
		points: number[];
		scale: number;
	}>();
	/** @param {number} time Position en ms. @returns {string} Abscisse sur la piste. */
	function pct(time: number) {
		return (time * 100) / duration + '%';
	}
	/** Cherche le repère le plus proche dans les limites du geste.
	 * @param {number} ms Position demandée.
	 * @param {number[]} points Bords des clips ou poignées visibles.
	 * @param {number} tolerance Rayon du magnétisme en millisecondes.
	 * @param {number} min Première position valide.
	 * @param {number} max Dernière position valide.
	 * @returns {number} Position du curseur ou de la poignée.
	 */
	function snapTime(ms: number, points: number[], tolerance: number, min: number, max: number) {
		let value = Math.max(min, Math.min(ms, max));
		for (const point of points) {
			const distance = Math.abs(point - ms);
			if (point >= min && point <= max && distance <= tolerance) {
				value = point;
				tolerance = distance;
			}
		}
		return value;
	}
	/**
	 * Aligne les poignées des images et de la vidéo sur des unités complètes.
	 * @param {Edge} edge Borne déplacée.
	 * @param {number} ms Position visée.
	 * @param {number} [step] Déplacement au clavier en nombre de versets ou sous-titres.
	 * @returns {void}
	 */
	function moveUnitEdge(edge: Edge, ms: number, step?: number) {
		if (!units?.length) return;
		const { start, end } = imageUnits
			? { start: imageStart, end: imageEnd }
			: getVerseRangeSliderIndexes(units, rangeStart, rangeEnd);
		const key = edge === 'start' ? 'startTime' : 'endTime';
		const next = step
			? (edge === 'start' ? start : end) + step
			: units.reduce(
					(best, unit, i) =>
						Math.abs(unit[key] - ms) < Math.abs(units[best][key] - ms) ? i : best,
					0
				);
		if (edge === 'start') {
			const i = Math.max(0, Math.min(end, next));
			if (imageUnits) imageStart = i;
			else opts.videoStartTime = units[i].startTime;
		} else {
			const i = Math.min(units.length - 1, Math.max(start, next));
			if (imageUnits) imageEnd = i;
			else opts.videoEndTime = units[i].endTime;
		}
	}
	/** Déplace une borne sans inverser la plage.
	 * @param {Edge} edge Borne déplacée.
	 * @param {number} ms Position demandée.
	 * @param {ExportSkipRange} [skip] Exclusion éventuelle.
	 * @param {number[]} [points] Bords des clips du montage.
	 * @param {number} [tolerance] Rayon du magnétisme en millisecondes.
	 * @returns {void}
	 */
	function setEdge(
		edge: Edge,
		ms: number,
		skip?: ExportSkipRange,
		points: number[] = [],
		tolerance = 0
	) {
		const start = edge === 'start';
		const min = start ? (skip ? opts.videoStartTime : 0) : (skip?.startTime ?? rangeStart) + 1;
		const max = start
			? (skip?.endTime ?? Math.min(rangeEnd, duration)) - 1
			: skip
				? opts.videoEndTime
				: Infinity;
		if (min > max) return;
		// Au-delà du montage, le dernier clip ne doit pas absorber la marge ajoutée.
		const value = snapTime(ms, ms > duration && !skip && !start ? [] : points, tolerance, min, max);
		if (skip) skip[start ? 'startTime' : 'endTime'] = value;
		else {
			opts[start ? 'videoStartTime' : 'videoEndTime'] = value;
			onTrim?.();
		}
	}
	/** @param {PointerEvent} event Début d'un déplacement. @returns {void} */
	function begin(event: PointerEvent) {
		if (moving || event.button !== 0) return;
		const target = (event.target as Element).closest<HTMLButtonElement>('button[data-edge]');
		if (event.pointerType === 'touch' && (!event.isPrimary || !target)) return;
		if (!target && event.clientX < rail.parentElement!.getBoundingClientRect().left) return;
		const edge = target?.dataset.edge as Edge | undefined;
		const skip = opts.skipRanges[Number(target?.dataset.skip)];
		const origin = edge === 'start' ? (skip?.startTime ?? rangeStart) : (skip?.endTime ?? rangeEnd);
		rail.setPointerCapture(event.pointerId);
		const points = snap && !(edge && units) ? timelineSnapPoints(project, undefined, []) : [];
		if (snap && !disabled && !edge) {
			points.push(rangeStart, rangeEnd);
			if (byTime) for (const range of opts.skipRanges) points.push(range.startTime, range.endTime);
		}
		moving = {
			id: event.pointerId,
			x: event.clientX,
			origin,
			edge,
			skip,
			points,
			scale: duration / rail.getBoundingClientRect().width
		};
		if (edge && !imageUnits) ProjectHistoryManager.begin('trim export');
		else if (!edge) move(event);
	}
	/** @param {PointerEvent} event Geste sur la piste. @returns {void} */
	function move(event: PointerEvent) {
		if (!moving || event.pointerId !== moving.id) return;
		const { scale } = moving;
		if (moving.edge) {
			// Conserver le décalage entre le point d'appui et le bord exact de la poignée.
			const ms = moving.origin + Math.round((event.clientX - moving.x) * scale);
			if (units) moveUnitEdge(moving.edge, ms);
			else setEdge(moving.edge, ms, moving.skip, moving.points, 6 * scale);
		} else {
			seek(event, moving.points);
		}
	}
	/** Le clic natif distingue un appui court du défilement et du pincement.
	 * @param {MouseEvent} event Point de visée dans les pistes.
	 * @param {number[]} [points] Repères calculés au début d'un glissement à la souris.
	 * @returns {void}
	 */
	function seek(event: MouseEvent, points?: number[]): void {
		if (!points && event.clientX < rail.parentElement!.getBoundingClientRect().left) return;
		const rect = rail.getBoundingClientRect();
		const scale = duration / rect.width;
		timeline.movePreviewTo = timeline.cursorPosition = snapTime(
			Math.round((event.clientX - rect.left) * scale),
			points ?? (snap ? timelineSnapPoints(project, undefined, []) : []),
			6 * scale,
			0,
			duration
		);
	}
	/** Annule une poignée interrompue, notamment au passage à deux doigts. @returns {void} */
	function cancel(): void {
		if (!moving) return;
		if (moving.edge) {
			if (imageUnits) moveUnitEdge(moving.edge, moving.origin);
			else ProjectHistoryManager.cancel();
		}
		if (rail.hasPointerCapture(moving.id)) rail.releasePointerCapture(moving.id);
		moving = undefined;
	}
	/** @param {PointerEvent} event Fin du geste. @returns {void} */
	function finish(event: PointerEvent) {
		if (moving?.id !== event.pointerId) return;
		if (moving.edge && !imageUnits) ProjectHistoryManager.commit();
		moving = undefined;
	}
	onMount(() => {
		// La lecture lancée dans l'éditeur peut dépasser la fin du contenu de deux minutes.
		if (timeline.cursorPosition > duration || (playing && timeline.cursorPosition === duration))
			player.pauseAt(duration);
		else if (playing) player.playRange(timeline.cursorPosition, duration);
	});
	$effect(() => {
		const owner = player;
		owner.toggleExportPlayback = preview;
		return () => {
			if (owner.toggleExportPlayback === preview) owner.toggleExportPlayback = undefined;
		};
	});
	/**
	 * Lance ou interrompt la lecture des plages retenues.
	 * @param {number} [position] Position du curseur en ms, ou début de sélection par défaut.
	 * @returns {void}
	 */
	function preview(position = 0) {
		if (playing) {
			player.pauseAt(timeline.cursorPosition);
			return;
		}
		if (!ranges.length) return;
		// Dans une coupe, reprendre à la première plage suivante. En fin de sélection, rejouer.
		let index = ranges.findIndex((range) => range.end > position);
		if (index < 0) {
			if (position < rangeEnd) return player.pauseAt(rangeEnd);
			index = 0;
			position = 0;
		}
		player.playRange(Math.max(position, ranges[index].start), Math.min(rangeEnd, duration), cuts);
	}
	onDestroy(() => {
		if (moving?.edge && !imageUnits) ProjectHistoryManager.commit();
		if (playing) player.pauseAt(timeline.cursorPosition);
	});
</script>

{#snippet handle(edge: Edge, skip?: ExportSkipRange, i?: number)}
	{@const ms = edge === 'start' ? (skip?.startTime ?? rangeStart) : (skip?.endTime ?? rangeEnd)}
	{@const label =
		(i === undefined ? '' : $LL.export.desk.skip() + ' ' + (i + 1) + ' ') +
		(units
			? edge === 'start'
				? $LL.export.desk.start()
				: $LL.export.desk.end()
			: edge === 'start'
				? $LL.export.startTime()
				: $LL.export.endTime())}
	<button
		data-edge={edge}
		data-skip={i}
		aria-label={label}
		title={shortcutTitle(
			units ? label : label + ' ' + clock(ms),
			skip ? undefined : keys?.[edge === 'start' ? 'EXPORT_START' : 'EXPORT_END']?.keys
		)}
		style:left={pct(ms)}
		style:max-width={skip && pct((skip.endTime - skip.startTime) / 2)}
		onkeydown={(ev) => {
			if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
			ev.preventDefault();
			const step = ev.key === 'ArrowLeft' ? -1 : 1;
			if (imageUnits) return moveUnitEdge(edge, ms, step);
			ProjectHistoryManager.track('trim export', () =>
				units ? moveUnitEdge(edge, ms, step) : setEdge(edge, ms + step * 10, skip)
			);
		}}
	></button>
{/snippet}

<div class="center stage workspace-viewer" style:--skip-overlay={skipOverlay}>
	<VideoPreview showControls />
</div>
{#snippet rangeActions()}
	<button
		class="play"
		disabled={!ranges.length}
		title={$LL.export.desk.play()}
		aria-label={$LL.export.desk.play()}
		aria-pressed={playing}
		onclick={() => preview()}
	>
		<Icon name={playing ? 'Pause' : 'Play'} size={15} />
		<span>{$LL.export.desk.play()}</span>
	</button>

	<button
		class="snap"
		aria-pressed={snap}
		title={$touchTimeline.snap()}
		aria-label={$touchTimeline.snap()}
		onclick={() => (snap = !snap)}><Icon name="Magnet" size={16} /></button
	>
{/snippet}
{#snippet rangeOverlay(zoom: number, scroll: number)}
	<div
		class="rail"
		style:width={(duration * zoom) / 1000 + 'px'}
		style:left={-scroll + 'px'}
		dir="ltr"
		bind:this={rail}
		role="group"
		aria-label={$LL.export.desk.timeline()}
		onpointerdown={begin}
		onpointercancel={cancel}
		onpointermove={move}
		onlostpointercapture={finish}
	>
		{#if !disabled}
			<div
				class="range-frame"
				style:left={pct(rangeStart)}
				style:width={pct(rangeEnd - rangeStart)}
			></div>
		{/if}
		{#each skipped as r}<div
				class="cut"
				class:outside={r.end <= rangeStart || r.start >= rangeEnd}
				style:left={pct(r.start)}
				style:width={pct(r.end - r.start)}
			></div>{/each}
		{#each fileStarts as start}
			<div class="file-boundary" style:left={pct(start)} aria-hidden="true"></div>
		{/each}
		{#if !disabled}
			{@render handle('start')}
			{@render handle('end')}
			{#if byTime}
				{#each opts.skipRanges as skip, i}
					{@render handle('start', skip, i)}
					{@render handle('end', skip, i)}
				{/each}
			{/if}
		{/if}
	</div>
{/snippet}
<div
	class="export-timeline layout-contents"
	oncontextmenu={openSkipMenu}
	ontouchstartcapture={(event) => {
		if (event.touches.length > 1) cancel();
	}}
>
	<TimelineRow>
		<Timeline
			exportRange={{
				start: rangeStart,
				end: rangeEnd,
				duration,
				dragging: !!moving?.edge,
				begin,
				seek
			}}
			{rangeOverlay}
			{rangeActions}
		/>
	</TimelineRow>
</div>

{#if byTime && removeSkipRange}
	<ContextMenu bind:this={skipMenu}>
		<MenuItem
			onclick={() => {
				const index = opts.skipRanges.findIndex((range) => range === selectedSkip);
				if (index >= 0) removeSkipRange(index);
			}}><Icon name="Trash2" size={16} />{$LL.export.removeSkip()}</MenuItem
		>
	</ContextMenu>
{/if}

<style>
	.stage {
		overflow: hidden !important;
	}
	.export-timeline {
		grid-area: t;
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
	}
	.rail {
		position: absolute;
		inset-block: 0;
		/* Les pistes reçoivent le défilement natif. Seules les poignées le capturent. */
		pointer-events: none;
	}
	.range-frame {
		position: absolute;
		inset-block: 0;
		border-block: 2px solid var(--accent-primary);
	}
	.play,
	.snap {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-width: 34px;
		height: 34px;
		padding-inline: 6px;
		border-radius: var(--ui-radius);
		font-size: var(--ui-label);
	}
	:is(.play, .snap):enabled:hover {
		color: var(--text-primary);
		background: var(--bg-accent);
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: var(--active-surface);
	}
	@media (width<64rem) {
		.play span {
			display: none;
		}
	}
	.cut,
	.file-boundary,
	.rail button {
		position: absolute;
		inset-block: 0;
	}
	.cut {
		pointer-events: none;
		background: repeating-linear-gradient(125deg, #332719cd 0 6px, #906331bb 6px 9px);
	}
	.outside {
		background: #080c149e;
	}
	.file-boundary {
		transform: translateX(-50%);
		border-left: 2px dashed var(--accent-primary);
		background: #080c149e;
		box-shadow: 0 0 0 1px #080c1466;
	}
	.file-boundary::before {
		content: '';
		position: absolute;
		left: -1px;
		transform: translateX(-50%);
		border-inline: 5px solid transparent;
		border-top: 6px solid var(--accent-primary);
	}
	.rail button {
		--grip: var(--accent-primary);
		z-index: 2;
		pointer-events: auto;
		width: var(--export-grip);
		cursor: ew-resize;
		touch-action: none;
		padding: 0;
		/* La moitié extérieure reste saisissable sans masquer les pistes. */
		border-right: 8px solid transparent;
		background: var(--grip) padding-box;
		display: grid;
		place-items: center;
		/* Le rayon horizontal inclut les 8 px transparents et les 4 px visibles. */
		border-radius: 0 12px 12px 0 / 0 4px 4px 0;
	}
	.rail button::after {
		content: '';
		width: 2px;
		height: 16px;
		border-radius: 1px;
		background: #10243a;
	}
	.rail button[data-edge='start'] {
		transform: translateX(-100%);
		border-right: 0;
		border-left: 8px solid transparent;
		border-radius: 12px 0 0 12px / 4px 0 0 4px;
	}
	.rail button[data-skip] {
		--grip: #ffbf66;
		inset-block: 6px;
		width: 8px;
		border: 0;
		border-radius: 0 4px 4px 0;
		transform: none;
	}
	.rail button[data-skip][data-edge='end'] {
		border-radius: 4px 0 0 4px;
		transform: translateX(-100%);
	}
	/* Étendre la saisie vers l'extérieur sans recouvrir l'autre borne des exclusions courtes. */
	.rail button[data-skip]::before {
		content: '';
		position: absolute;
		inset-block: 0;
		right: 100%;
		width: 8px;
	}
	.rail button[data-skip][data-edge='end']::before {
		left: 100%;
		right: auto;
	}
	.rail button[data-skip]::after {
		width: min(2px, 40%);
	}
</style>
