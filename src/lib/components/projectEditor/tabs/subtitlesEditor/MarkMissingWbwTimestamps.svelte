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

{#if missing && project}
	<p class="text-thirdly">{$LL.editor.wbwTimestampsMissing({ count: missing })}</p>
	<WordTimingActions inline disabled={project.content.timeline.getRecitationTrack().isLocked()} />
{/if}
