<script lang="ts">
	import { untrack } from 'svelte';
	import type { Project } from '$lib/classes/project/Project';
	import { recitationPlan } from '$lib/services/segmentation/audio';
	import { WaveformService } from '$lib/services/media/WaveformService.svelte';
	import { createTimelineDrag } from '../../timeline/timelineDrag';
	import Icon from '$lib/components/shared/Icon.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { wordTimingLabels } from '$lib/i18n/wordTiming';
	import type { WordTime } from './manualTimings';

	let {
		project,
		start,
		duration,
		current,
		words,
		wordFont,
		times,
		firstStart,
		selected,
		reference,
		seek,
		adjust,
		snapshotDraft,
		select,
		undo
	}: {
		project: Project;
		start: number;
		duration: number;
		current: number;
		words: string[];
		wordFont?: string;
		times: WordTime[];
		firstStart: number;
		selected: number;
		reference: string;
		seek: (seconds: number) => void;
		adjust: (index: number, seconds: number) => void;
		snapshotDraft: () => () => void;
		select: (index: number) => void;
		undo: () => void;
	} = $props();

	const bars = 400;
	const drag = createTimelineDrag();
	let strip: HTMLDivElement;
	let peaks = $state<number[]>([]);
	const boundaries = $derived([firstStart, ...times.map((time) => time.end)]);
	const path = $derived(
		peaks
			.map((peak, i) => {
				const x = i + 0.5;
				const span = Math.max(0.3, peak * 43);
				return 'M' + x + ' ' + (50 - span) + 'V' + (50 + span);
			})
			.join(' ')
	);

	$effect(() => {
		const end = start + duration;
		const sources = recitationPlan(project).audios.filter(
			(audio) => audio.start < end && start < audio.end
		);
		void WaveformService.refreshVersion;
		let currentRequest = true;
		peaks = [];
		untrack(
			() =>
				void Promise.all(
					sources.map(async (audio) => ({
						audio,
						values: await WaveformService.getPeaks(audio.path).catch(() => [] as number[])
					}))
				).then((loaded) => {
					if (!currentRequest || !loaded.some(({ values }) => values.length)) return;
					peaks = Array.from({ length: bars }, (_, index) => {
						const from = start + (index * duration) / bars;
						const to = from + duration / bars;
						let peak = 0;
						for (const { audio, values } of loaded) {
							if (audio.start >= to || audio.end <= from || !values.length) continue;
							const a = Math.floor(
								(Math.max(audio.start, from) - audio.start + audio.offset) * 100
							);
							const b = Math.ceil((Math.min(audio.end, to) - audio.start + audio.offset) * 100);
							for (let i = a; i < Math.min(b, a + values.length); i++) {
								peak = Math.max(peak, values[audio.repeat ? i % values.length : i] ?? 0);
							}
						}
						return peak;
					});
				})
		);
		return () => {
			currentRequest = false;
		};
	});

	/**
	 * Suit la borne de son mot pendant un glissement. L'annulation rétablit le brouillon.
	 * @param {PointerEvent} event Appui sur la coupe.
	 * @param {number} index Position du mot dans le brouillon.
	 * @returns {void}
	 */
	function dragBoundary(event: PointerEvent, index: number): void {
		let restore: (() => void) | undefined;
		drag(event, {
			keepCursor: true,
			start: () => {
				restore = snapshotDraft();
				select(Math.max(0, index));
			},
			move: (move) => {
				const rect = strip.getBoundingClientRect();
				if (rect.width > 0) adjust(index, ((move.clientX - rect.left) / rect.width) * duration);
			},
			cancel: () => restore?.()
		});
	}

	/**
	 * Utilise les flèches sur une coupe au clavier pour ajuster sa position.
	 * @param {KeyboardEvent} event Touche native.
	 * @param {number} index Mot auquel se termine la coupe.
	 * @returns {void}
	 */
	function nudge(event: KeyboardEvent, index: number): void {
		if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			event.preventDefault();
			adjust(index, boundaries[index + 1] + (event.key === 'ArrowLeft' ? -0.05 : 0.05));
		}
		if (event.key === 'Backspace') {
			event.preventDefault();
			undo();
		}
	}

	/** @param {number} time Secondes relatives. @returns {string} Position visuelle. */
	function offset(time: number): string {
		return (duration > 0 ? (100 * time) / duration : 0) + '%';
	}
</script>

<section class="waveform" aria-label={$wordTimingLabels.timeline()}>
	<header>
		<Icon name="AudioLines" />
		<b>{reference}</b>
		<small>{times.length ? $wordTimingLabels.adjust() : $wordTimingLabels.seek()}</small>
		<span>{$wordTimingLabels.marks({ count: times.length, total: words.length })}</span>
	</header>
	<div class="tempo" dir="ltr">
		<div class="ruler" aria-hidden="true">
			{#each Array.from({ length: 7 }, (_, i) => (i * duration) / 6) as tick, index (index)}
				<span>{tick.toFixed(2)}</span>
			{/each}
		</div>
		<div class="strip" bind:this={strip}>
			{#each times as time, index (index)}
				<span
					class="segment"
					class:selected={index === selected}
					style:left={offset(time.start)}
					style:width={offset(time.end - time.start)}
					><span dir="auto" style:font-family={wordFont}>{words[index]}</span></span
				>
			{/each}
			{#if times.length < words.length}
				<div class="pending" style:left={offset(times.at(-1)?.end ?? firstStart)}></div>
			{/if}
			{#each boundaries as seconds, i (i)}
				{@const index = i - 1}
				{@const word = Math.max(0, index)}
				<button
					type="button"
					class="cut"
					style:left={offset(seconds)}
					title={$LL.editor.dragWordBoundary()}
					aria-label={words[word] + ' · ' + seconds.toFixed(2)}
					onpointerdown={(event) => dragBoundary(event, index)}
					onkeydown={(event) => nudge(event, index)}
					onclick={() => select(word)}><span></span></button
				>
			{/each}
		</div>
		<div class="peaks">
			<svg viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden="true">
				<path d={path} fill="none" stroke="currentColor" />
			</svg>
		</div>
		<input
			type="range"
			min={0}
			max={duration}
			value={current}
			step={0.001}
			aria-label={$wordTimingLabels.seek()}
			onpointerup={(event) => event.currentTarget.blur()}
			oninput={(event) => seek(event.currentTarget.valueAsNumber)}
		/>
		<i class="cursor" style:left={offset(current)} aria-hidden="true"></i>
	</div>
</section>

<style>
	.waveform {
		flex: none;
		display: flex;
		flex-direction: column;
		height: clamp(170px, 25vh, 285px);
		background: var(--bg-primary);
		border-top: 1px solid var(--border-color);
	}
	header {
		flex: none;
		min-height: 36px;
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 0 14px;
		background: var(--bg-titlebar);
		border-bottom: 1px solid var(--border-color);
	}
	header :global(svg),
	header > span {
		color: var(--accent-primary);
	}
	header small {
		color: var(--text-secondary);
		padding-inline-start: 10px;
		border-inline-start: 1px solid var(--border-color);
	}
	header > span {
		margin-inline-start: auto;
	}
	header > span,
	.ruler {
		flex: none;
		font: 11px var(--font-mono);
	}
	.tempo {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		position: relative;
		margin: 0 15px 12px;
	}
	.ruler {
		height: 26px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		color: var(--text-secondary);
	}
	.strip,
	.peaks {
		position: relative;
		border-radius: 4px;
		background: var(--bg-secondary);
	}
	.strip {
		z-index: 1;
		flex: 1;
		margin-bottom: 5px;
	}
	.pending,
	.segment {
		position: absolute;
		inset-block: 0;
		border-radius: 4px;
	}
	.pending {
		inset-inline-end: 0;
		border: 1px dashed color-mix(in srgb, var(--accent-primary) 60%, transparent);
		background: repeating-linear-gradient(
			130deg,
			transparent 0 6px,
			color-mix(in srgb, var(--accent-primary) 8%, transparent) 6px 12px
		);
	}
	.segment {
		display: grid;
		overflow: hidden;
		place-items: center;
		border: 1px solid var(--border-color);
		background: var(--active-surface);
	}
	.segment.selected {
		border-color: var(--accent-primary);
	}
	.segment span {
		width: 100%;
		overflow: hidden;
		text-align: center;
		text-overflow: ellipsis;
		white-space: nowrap;
		padding-inline: 4px;
	}
	.cut {
		display: grid;
		place-items: center;
		position: absolute;
		top: 0;
		bottom: 0;
		transform: translateX(-50%);
		width: 20px;
		touch-action: none;
		cursor: col-resize;
	}
	.cut span {
		width: 2px;
		height: 80%;
		background: var(--accent-primary);
		border-radius: 1px;
	}
	.cut:hover span,
	.cut:focus-visible span {
		width: 4px;
	}
	.peaks {
		flex: 1.2;
		overflow: hidden;
		background: #2e2447;
		color: #bda2ff;
	}
	.peaks svg,
	.tempo input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}
	.tempo input {
		margin: 0;
		cursor: ew-resize;
		opacity: 0.001;
	}
	.tempo:has(input:focus-visible) {
		outline: 2px solid var(--accent-primary);
		outline-offset: 2px;
	}
	.cursor {
		z-index: 2;
		position: absolute;
		top: 20px;
		bottom: 0;
		border-inline-start: 1px solid #ff6868;
		pointer-events: none;
	}
	.cursor::before {
		content: '';
		position: absolute;
		inset-inline-start: -6px;
		top: 0;
		width: 11px;
		height: 7px;
		background: #ff6868;
		clip-path: polygon(0 0, 100% 0, 50% 100%);
	}
	@media (width < 64rem) {
		.waveform {
			height: clamp(134px, 21dvh, 215px);
		}
		header {
			min-height: 32px;
			padding-inline: 10px;
			font-size: 12px;
			gap: 7px;
		}
		header small {
			padding-inline-start: 7px;
			font-size: 10px;
		}
		.tempo {
			margin: 0 10px 8px;
		}
		.ruler {
			height: 22px;
			font-size: 9px;
		}
	}
</style>
