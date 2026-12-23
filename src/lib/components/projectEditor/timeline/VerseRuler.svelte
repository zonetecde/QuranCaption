<script lang="ts">
	import { continuesVerse } from '$lib/core/quran';
	import { SubtitleClip, type Clip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { timeToPixels } from '$lib/editor/timeline/timelineGeometry';
	import type { TimelinePlacement } from '$lib/editor/timeline/timelineEdits';
	let {
		items,
		visibleRangeStartMs,
		visibleRangeEndMs,
		position
	}: {
		items: readonly Clip[] | readonly TimelinePlacement[];
		visibleRangeStartMs: number;
		visibleRangeEndMs: number;
		position: (time: number) => number;
	} = $props();
	const state = $derived(globalState.getTimelineState);
	const verses = $derived.by(() => {
		const spans: { start: number; end: number; ref: string }[] = [];

		let previous: SubtitleClip | undefined;
		for (const item of items) {
			const clip = 'clip' in item ? item.clip : item;
			if (!(clip instanceof SubtitleClip)) {
				previous = undefined;
				continue;
			}
			const ref = clip.surah + ':' + clip.verse;
			const span = spans.at(-1);
			if (previous && span && continuesVerse(previous, clip, item.startTime - span.end)) {
				span.end = item.endTime;
			} else spans.push({ start: item.startTime, end: item.endTime, ref });
			previous = clip;
		}
		return spans;
	});
	const visibleVerses = $derived.by(() => {
		let low = 0,
			high = verses.length;
		while (low < high) {
			const mid = (low + high) >>> 1;
			if (verses[mid].end < visibleRangeStartMs) low = mid + 1;
			else high = mid;
		}
		let end = low;
		while (end < verses.length && verses[end].start <= visibleRangeEndMs) end++;
		return verses.slice(low, end);
	});
</script>

{#each visibleVerses as span (span.start)}
	{@const width = timeToPixels(span.end - span.start, state.zoom)}
	<button
		class="verse"
		class:current={state.cursorPosition >= span.start && state.cursorPosition < span.end}
		style:left={position(span.start) + 'px'}
		style:width={width + 'px'}
		title={span.ref}
		aria-label={span.ref}
		onclick={(e) => {
			e.stopPropagation();
			state.movePreviewTo = state.cursorPosition = span.start;
		}}
	>
		{#if width >= span.ref.length * 6 + 4}{span.ref}{/if}
	</button>
{/each}

<style>
	.verse {
		position: absolute;
		bottom: 1px;
		height: 16px;
		overflow: hidden;
		white-space: nowrap;
		cursor: pointer;
		background: color-mix(in srgb, #7194bc 16%, transparent);
		border-radius: 4px;
		box-shadow: inset 0 0 0 1px #8da7c339;
		color: var(--text-primary);
		font-size: 10px;
		line-height: 16px;
		font-weight: 600;
	}
	.verse.current,
	.verse:hover {
		background: #6198d550;
	}
</style>
