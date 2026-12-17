<script module lang="ts">
	export type PreviewSlot = { anchor?: HTMLSpanElement; showControls: boolean };
</script>

<script lang="ts">
	import { getContext } from 'svelte';
	import VideoPreviewWorkspace from './VideoPreviewWorkspace.svelte';

	let { showControls = false }: { showControls?: boolean } = $props();
	const preview = getContext<PreviewSlot | undefined>(VideoPreviewWorkspace);
	$effect(() => {
		if (preview) preview.showControls = showControls;
	});
</script>

{#if preview}
	<span hidden bind:this={preview.anchor}></span>
{:else}
	<VideoPreviewWorkspace {showControls} />
{/if}
