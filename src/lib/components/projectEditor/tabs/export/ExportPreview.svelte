<script lang="ts">
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import Divider from '../../ResizableDivider.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { nativeMedia } from '$lib/render/nativeProject';
	import { speechWaveform } from '$lib/services/speech/waveform';
	import { WaveformService } from '$lib/services/media/WaveformService.svelte';
	import { loadTimelineVideoThumbnailPaths } from '../../timeline/track/timelineVideoThumbnails';
	import { convertFileSrc } from '@tauri-apps/api/core';
	import { clock } from '../subtitlesEditor/desk';
	import { excludeTimeRanges, type TimeRange } from '$lib/services/export/exportRanges';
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
	import { onDestroy } from 'svelte';
	let {
		ranges,
		verses: suppliedVerses,
		imageUnits,
		imageStart = $bindable(0),
		imageEnd = $bindable(0)
	}: {
		ranges: TimeRange[];
		verses?: VerseRangeSliderOption[];
		imageUnits?: VerseRangeSliderOption[];
		imageStart?: number;
		imageEnd?: number;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const opts = $derived(globalState.getExportState);
	const player = $derived(globalState.getVideoPreviewState);
	const timeline = $derived(globalState.getTimelineState);
	const duration = $derived(
		Math.max(1, project.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms)
	);
	const media = $derived(nativeMedia(project));
	const verses = $derived(suppliedVerses ?? exportVerseOptions(globalState.getSubtitleClips));
	const units = $derived(imageUnits ?? (opts.exportRangeMode === 'verse' ? verses : undefined));
	const byTime = $derived(!imageUnits && opts.exportRangeMode === 'time');
	const disabled = $derived(!byTime && (!units?.length || (imageUnits && !ranges.length)));
	const rangeStart = $derived(imageUnits ? ranges[0]?.start : opts.videoStartTime);
	const rangeEnd = $derived(imageUnits ? ranges[0]?.end : opts.videoEndTime);
	const skipped = $derived(excludeTimeRanges([{ start: 0, end: duration }], ranges));
	let ready = $state(0);
	const wave = $derived.by(() => {
		void ready;
		return speechWaveform(0, duration, media.audios, 640);
	});
	let frames = $state<string[]>([]);
	let rail: HTMLDivElement;
	let playing = $state(false);
	let index = 0;
	let started = false;
	const surahs = $derived.by(() => {
		const spans: VerseRangeSliderOption[] = [];
		for (const verse of verses) {
			const last = spans.at(-1);
			if (last?.surah === verse.surah) last.endTime = verse.endTime;
			else spans.push({ ...verse });
		}
		return spans;
	});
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
			});
	}
	let moving:
		| {
				id: number;
				x: number;
				origin: number;
				edge?: Edge;
				skip?: ExportSkipRange;
				points: number[];
		  }
		| undefined;
	$effect(() => {
		const plan = media;
		void Promise.allSettled(plan.audios.map((a) => WaveformService.getPeaks(a.path))).then(() => {
			if (current) ready++;
		});
		let current = true;
		const slots = Array.from({ length: 12 }, (_, i) => {
			const time = (duration * i) / 12000;
			const video = plan.videos.findLast((v) => time >= v.start && time < v.end);
			return { video, ms: video ? Math.round((time - video.start + video.offset) * 1000) : 0 };
		});
		const timer = setTimeout(async () => {
			const result = slots.map(({ video }) => (video?.image ? convertFileSrc(video.path) : ''));
			for (const v of plan.videos.filter((v) => !v.image)) {
				const paths = await loadTimelineVideoThumbnailPaths(
					v.path,
					slots.filter((s) => s.video === v).map((s) => s.ms),
					v.reload
				).catch(() => new Map());
				slots.forEach(({ video, ms }, i) => {
					if (video === v && paths.has(ms)) result[i] = convertFileSrc(paths.get(ms)!);
				});
			}
			if (current) frames = result;
		}, 100);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	});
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
		const max = start ? (skip?.endTime ?? rangeEnd) - 1 : skip ? opts.videoEndTime : duration;
		if (min > max) return;
		const value = snapTime(ms, points, tolerance, min, max);
		if (skip) skip[start ? 'startTime' : 'endTime'] = value;
		else opts[start ? 'videoStartTime' : 'videoEndTime'] = value;
	}
	/** @param {PointerEvent} event Début d'un déplacement. @returns {void} */
	function begin(event: PointerEvent) {
		if (moving || event.button !== 0) return;
		const target = (event.target as Element).closest('button');
		const edge = target?.dataset.edge as Edge | undefined;
		const skip = opts.skipRanges[Number(target?.dataset.skip)];
		const origin = edge === 'start' ? (skip?.startTime ?? rangeStart) : (skip?.endTime ?? rangeEnd);
		rail.setPointerCapture(event.pointerId);
		const points = snap && !(edge && units) ? timelineSnapPoints(project, undefined, []) : [];
		if (snap && !disabled && !edge) {
			points.push(rangeStart, rangeEnd);
			if (byTime) for (const range of opts.skipRanges) points.push(range.startTime, range.endTime);
		}
		moving = { id: event.pointerId, x: event.clientX, origin, edge, skip, points };
		if (edge && !imageUnits) ProjectHistoryManager.begin('trim export');
		else if (!edge) move(event);
	}
	/** @param {PointerEvent} event Geste sur la piste. @returns {void} */
	function move(event: PointerEvent) {
		if (!moving || event.pointerId !== moving.id) return;
		const rect = rail.getBoundingClientRect();
		const scale = duration / rect.width;
		if (moving.edge) {
			// Conserver le décalage entre le point d'appui et le bord exact de la poignée.
			const ms = moving.origin + Math.round((event.clientX - moving.x) * scale);
			if (units) moveUnitEdge(moving.edge, ms);
			else setEdge(moving.edge, ms, moving.skip, moving.points, 6 * scale);
		} else {
			const ms = Math.round((event.clientX - rect.left) * scale);
			timeline.movePreviewTo = timeline.cursorPosition = snapTime(
				ms,
				moving.points,
				6 * scale,
				0,
				duration
			);
		}
	}
	/** @param {PointerEvent} event Fin du geste. @returns {void} */
	function finish(event: PointerEvent) {
		if (moving?.id !== event.pointerId) return;
		if (moving.edge && !imageUnits) ProjectHistoryManager.commit();
		moving = undefined;
	}
	/** @returns {void} Lance ou interrompt la lecture des plages retenues. */
	function preview() {
		if (playing) {
			playing = false;
			player.pauseAt(timeline.cursorPosition);
			return;
		}
		if (!ranges.length) return;
		index = 0;
		started = false;
		playing = true;
		player.playRange(ranges[0].start, ranges[0].end);
	}
	$effect(() => {
		if (!playing) return;
		const range = ranges[index];
		if (!range) {
			playing = false;
			player.pauseAt(timeline.cursorPosition);
			return;
		}
		// Le moteur confirme le démarrage de façon asynchrone et s'arrête à la borne exacte.
		if (player.isPlaying) {
			started = true;
			return;
		}
		if (timeline.cursorPosition !== range.end) {
			if (started) playing = false;
			return;
		}
		const next = ranges[++index];
		if (!next) {
			playing = false;
			return;
		}
		started = false;
		player.playRange(next.start, next.end);
	});
	onDestroy(() => {
		if (moving?.edge && !imageUnits) ProjectHistoryManager.commit();
		if (playing) player.pauseAt(timeline.cursorPosition);
	});
</script>

{#snippet handle(edge: Edge, skip?: ExportSkipRange, i?: number)}
	{@const ms = edge === 'start' ? (skip?.startTime ?? rangeStart) : (skip?.endTime ?? rangeEnd)}
	{@const label =
		(i === undefined ? '' : $LL.export.desk.skip() + ' ' + (i + 1) + ' · ') +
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
			units ? label : label + ' · ' + clock(ms),
			skip ? undefined : keys?.[edge === 'start' ? 'EXPORT_START' : 'EXPORT_END']?.keys
		)}
		style:left={pct(ms)}
		onkeydown={(ev) => {
			if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
			ev.preventDefault();
			const step = ev.key === 'ArrowLeft' ? -1 : 1;
			if (imageUnits) return moveUnitEdge(edge, ms, step);
			ProjectHistoryManager.track('trim export', () =>
				units ? moveUnitEdge(edge, ms, step) : setEdge(edge, ms + step * 10, skip)
			);
		}}><span>Ⅱ</span></button
	>
{/snippet}

<div class="center stage" style:--top={layout.exportPreview + '%'}>
	<div class="viewer"><VideoPreview showControls /></div>
	<div class="separator">
		<Divider
			orientation="horizontal"
			unit="percent"
			min={40}
			max={82}
			bind:value={layout.exportPreview}
		/>
	</div>
	<div class="tracks">
		<div class="timeline-actions">
			<b>{$LL.export.desk.timeline()}</b>
			<small>🟦 {$LL.export.desk.included()}　▧ {$LL.export.skip()}</small>
			<button
				class="play"
				disabled={!ranges.length}
				title={$LL.export.desk.play()}
				aria-label={$LL.export.desk.play()}
				aria-pressed={playing}
				onclick={preview}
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
		</div>
		<div class="pair ticks" dir="ltr">
			{#each [0, 1, 2, 3, 4, 5] as i}<span>{clock((duration * i) / 5, false)}</span>{/each}
		</div>
		<div
			class="rail"
			class:with-verses={verses.length > 0}
			dir="ltr"
			bind:this={rail}
			role="group"
			aria-label={$LL.export.desk.timeline()}
			onpointerdown={begin}
			onpointermove={move}
			onlostpointercapture={finish}
		>
			{#if verses.length}
				<div class="clips surahs">
					{#each surahs as v}
						{@const label = $LL.editor.surah() + ' ' + v.surah}
						<span
							style:left={pct(v.startTime)}
							style:width={pct(v.endTime - v.startTime)}
							title={label}
						>
							<bdi><span class="prefix">{$LL.editor.surah()}{' '}</span>{v.surah}</bdi>
						</span>
					{/each}
				</div>
				<div class="clips">
					{#each verses as v}
						<span
							style:left={pct(v.startTime)}
							style:width={pct(v.endTime - v.startTime)}
							title={v.key}
						>
							<bdi>{v.key.split(':')[1]}</bdi>
						</span>
					{/each}
				</div>
			{:else}
				<div class="clips">
					{#each globalState.getSubtitleTrack.clips as c, i}
						<span style:left={pct(c.startTime)} style:width={pct(c.endTime - c.startTime)}
							>#{i + 1}</span
						>
					{/each}
				</div>
			{/if}
			<div class="frames">
				{#each frames as src}<div
						style:background-image={src ? 'url("' + src + '")' : 'none'}
					></div>{/each}
			</div>
			<svg viewBox="0 0 1920 28" preserveAspectRatio="none" aria-hidden="true"
				><path stroke="#9297de" stroke-width="2.6" d={wave} /></svg
			>
			{#each skipped as r}<div
					class="cut"
					class:outside={r.end <= rangeStart || r.start >= rangeEnd}
					style:left={pct(r.start)}
					style:width={pct(r.end - r.start)}
				></div>{/each}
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
			<div class="cursor" style:left={pct(timeline.cursorPosition)}></div>
		</div>
	</div>
</div>

<style>
	.stage {
		display: grid;
		grid-template-rows: minmax(0, min(var(--top), 100% - 166px)) 1px 1fr;
		height: 100%;
		overflow: hidden !important;
	}
	.viewer,
	.tracks {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.viewer {
		overflow: hidden;
	}
	.viewer :global(#video-preview-section) {
		height: 100% !important;
	}
	.tracks {
		grid-row: 3;
		container-type: inline-size;
		min-width: 0;
	}
	.stage {
		grid-template-columns: minmax(0, 1fr);
	}
	.separator {
		display: flex;
		flex-direction: column;
		justify-content: center;
		z-index: 3;
		background: var(--line);
	}
	.timeline-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		white-space: nowrap;
	}
	.timeline-actions small {
		margin-inline-start: auto;
		padding-inline-end: 12px;
		border-inline-end: 1px solid var(--line);
	}
	.timeline-actions button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-width: 32px;
		height: 32px;
		border-radius: 6px;
		color: var(--text-secondary);
		font-size: 12.5px;
		cursor: pointer;
	}
	.timeline-actions .play {
		padding-inline: 8px;
		color: var(--blue);
	}
	.timeline-actions button:hover,
	.timeline-actions button[aria-pressed='true'] {
		background: var(--active);
		color: var(--blue);
	}
	.timeline-actions button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	@container (width < 490px) {
		.timeline-actions b {
			display: none;
		}
		.timeline-actions small {
			margin-inline: 0 auto;
			border: 0;
			padding: 0;
		}
	}
	@container (width < 325px) {
		.play span {
			display: none;
		}
	}
	.tracks {
		background: var(--bg-secondary);
		padding: 8px 24px 16px;
		gap: 8px;
		user-select: none;
	}
	.ticks {
		font-size: 11px;
		color: var(--text-thirdly);
		border-bottom: 1px dashed var(--line);
	}
	.rail {
		display: grid;
		grid-template-rows: minmax(16px, 24%) 36fr 40fr;
		min-height: 0;
		flex: 1;
		position: relative;
		background: var(--bg-primary);
		touch-action: none;
		border-radius: 6px;
	}
	.rail.with-verses {
		grid-template-rows: minmax(16px, 16%) minmax(17px, 18%) 30fr 36fr;
	}
	.rail svg {
		width: 100%;
		height: 100%;
	}
	.frames,
	.clips {
		display: flex;
		position: relative;
		min-height: 0;
		overflow: hidden;
	}
	.frames div {
		flex: 1;
		background: center/cover;
	}
	.clips.surahs {
		z-index: 4;
		border-bottom: 1px solid var(--bg-primary);
		color: var(--blue);
		font-weight: 600;
	}
	.clips {
		z-index: 1;
	}
	.clips > span {
		container-type: inline-size;
		white-space: nowrap;
		position: absolute;
		height: 100%;
		border-radius: 4px;
		text-align: center;
		background: var(--active);
		overflow: hidden;
		border-inline-end: 1px solid var(--bg-primary);
		font-size: 11px;
		align-content: center;
	}
	.clips bdi {
		font-size: clamp(9px, 72cqw, 12px);
	}
	@container (width < 74px) {
		.prefix {
			display: none;
		}
	}
	@container (width < 10px) {
		bdi {
			visibility: hidden;
		}
	}
	.cut,
	.rail button,
	.cursor {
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
	.rail button {
		--grip: var(--blue);
		z-index: 2;
		transform: translateX(-100%);
		width: 20px;
		border-right: 2px solid var(--grip);
		cursor: ew-resize;
		touch-action: none;
		padding: 0;
	}
	.rail button[data-edge='end'] {
		transform: none;
		border-right: none;
		border-left: 2px solid var(--grip);
	}
	.rail button span {
		position: absolute;
		inset: 40% -1px 0 5px;
		align-content: center;
		border-radius: 4px 0 0 4px;
		background: var(--grip);
		color: #10243a;
		font-size: 10px;
	}
	.rail button[data-edge='end'] span {
		inset-inline: -1px 5px;
		border-radius: 0 4px 4px 0;
	}
	.rail button[data-skip] {
		--grip: #ffbf66;
	}
	.rail button[data-skip] span {
		top: 65%;
	}
	.cursor {
		z-index: 5;
		width: 2px;
		background: #ff6868;
		top: -16px;
		pointer-events: none;
	}
	.cursor:before {
		content: '';
		position: absolute;
		left: -5px;
		border: 6px solid transparent;
		border-top-color: #ff6868;
	}
	@media (width<64rem) {
		.stage {
			grid-template-rows: minmax(0, 1fr) 0 88px;
		}
		.separator,
		.rail:not(.with-verses) .clips,
		.frames {
			display: none;
		}
		.tracks {
			padding: 2px 18px 5px;
			gap: 2px;
		}
		.stage:has(.surahs) {
			grid-template-rows: minmax(0, 1fr) 0 118px;
		}
		.rail {
			grid-template-rows: 1fr;
		}
		.rail.with-verses {
			grid-template-rows: 15px 15px 1fr;
		}
		.rail button {
			width: 21px;
		}
	}
</style>
