<script lang="ts">
	import type { Snippet } from 'svelte';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Divider from './ResizableDivider.svelte';
	let { children }: { children: Snippet } = $props();
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const max = $derived(Math.max(180, display.height - 320));
	const height = $derived(
		Math.min(
			max,
			Math.max(180, layout.timelineHeight || Math.min(360, Math.round(display.height * 0.34)))
		)
	);
</script>

<div class={display.compact ? 'contents' : 'timeline-bottom'}>
	{#if !display.compact}<Divider
			orientation="horizontal"
			reverse
			bind:value={layout.timelineHeight}
			displayedValue={height}
			min={180}
			{max}
			dataTestId="timeline-height-resizer"
		/>{/if}
	<div
		class={display.compact ? 'contents' : 'timeline-row flex flex-col min-h-0 shrink-0'}
		style:height={display.compact ? undefined : height + 'px'}
	>
		{@render children()}
	</div>
</div>
