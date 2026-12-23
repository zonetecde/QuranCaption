<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	let { first, count, children }: { first: boolean; count: number; children: Snippet } = $props();
	let block: HTMLDivElement;
	let visible = $state(false),
		height = $state(0);
	onMount(() => {
		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry.isIntersecting) height = block.offsetHeight;
				visible = entry.isIntersecting;
			},
			{ root: block.closest('.feedList'), rootMargin: '500px' }
		);
		observer.observe(block);
		return () => observer.disconnect();
	});
</script>

<div bind:this={block}>
	{#if first || visible}{@render children()}{:else}<div
			style:height={height ? height + 'px' : 'calc(var(--row-height) * ' + count + ')'}
		></div>{/if}
</div>
