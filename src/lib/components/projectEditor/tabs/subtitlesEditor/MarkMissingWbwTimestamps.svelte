<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { getSubtitleClipsWithoutWbwTimestamps } from '$lib/services/segmentation/review';
	import LL from '$lib/i18n/i18n-svelte';
	import WordTimingActions from './WordTimingActions.svelte';

	const project = $derived(globalState.currentProject);
	const missing = $derived(
		project?.kind === 'recitation' && getSubtitleClipsWithoutWbwTimestamps(project).length
	);
</script>

{#if missing}
	<h3 class="mb-3 text-sm font-medium text-secondary">{$LL.editor.missingWbwTimestampsShort()}</h3>
	<div class="space-y-2 rounded-lg border border-color bg-primary/40 p-3">
		<WordTimingActions />
	</div>
{/if}
