<script lang="ts">
	import type { KeyframeMode } from '$lib/core/keyframes';

	let { mode }: { mode: KeyframeMode | 'bezier' } = $props();
	const paths = {
		linear: 'M3 21L21 3',
		easeIn: 'M3 21Q18 21 21 3',
		easeOut: 'M3 21Q6 3 21 3',
		easeInOut: 'M3 21C15 21 9 3 21 3',
		bezier: 'M3 21C6 3 10 18 21 3',
		instant: 'M3 21H17V3H21'
	};
</script>

<svg
	viewBox="0 0 24 24"
	width="22"
	height="22"
	stroke="currentColor"
	fill="none"
	stroke-width="1.7"
	stroke-linecap="round"
	aria-hidden="true"
>
	<path d={paths[mode]} />
	{#if mode === 'bezier'}
		<circle cx="7" cy="12" r="2" fill="currentColor" />
		<circle cx="16" cy="8" r="2" fill="currentColor" />
	{/if}
</svg>
