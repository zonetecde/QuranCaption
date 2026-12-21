<script lang="ts">
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { workspaceMedia } from '$lib/i18n/touchTimeline';
	import CollapsedPanel from './CollapsedPanel.svelte';
</script>

{#if !inspector.libraryOpen}
	<CollapsedPanel
		icon="view_sidebar"
		label={$workspaceMedia.left()}
		onclick={() => (inspector.libraryOpen = true)}
	/>
{/if}
{#if inspector.open === false}
	<CollapsedPanel
		right
		icon="view_sidebar"
		label={$workspaceMedia.right()}
		onclick={() => (inspector.open = true)}
	/>
{/if}
