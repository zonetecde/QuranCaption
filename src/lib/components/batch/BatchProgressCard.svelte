<script lang="ts">
	import Progress from '../shared/Progress.svelte';

	let {
		summary,
		progress,
		detail = null
	}: {
		summary: string;
		progress: number;
		detail?: string | null;
	} = $props();
</script>

<section class="border-b border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
	<div class="flex flex-wrap justify-between gap-2 text-sm text-[var(--text-secondary)]">
		<span class="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
			{#each summary.split('\n') as count, i (i)}<span>{count}</span>{/each}
		</span>
		<span>{detail ? `${detail}\u2002` : ''}{progress}%</span>
	</div>
	<div class="mt-3">
		<Progress {progress} />
	</div>
</section>
