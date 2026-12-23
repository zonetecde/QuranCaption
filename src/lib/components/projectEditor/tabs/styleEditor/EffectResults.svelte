<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { studioLabels } from './studioLabels';
	import type { effectResults } from './styleDependencies';
	let { results }: { results: ReturnType<typeof effectResults> } = $props();
</script>

{#each results as result (result.group.category + result.key)}
	<button
		type="button"
		class="result"
		data-effect-result={result.key}
		onclick={() => {
			inspector.libraryOpen = true;
			if (display.compact) globalState.getStylesState.compactStyleInspector = false;
			globalState.getStylesState.libraryTab = 'effects';
			inspector.effectSearch = '';
			globalState.getStylesState.effectCategory = result.group.category;
			inspector.effectKey = result.key;
			globalState.getStylesState.searchQuery = '';
		}}
	>
		<span class="material-icons-outlined text-accent">{result.group.icon}</span>
		<span class="flex-1">{result.name}</span>
		<small
			>{result.group.category === 'effects'
				? $studioLabels.filters()
				: $studioLabels[result.group.category as keyof typeof $studioLabels]()}</small
		>
	</button>
{/each}

<style>
	.result {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 10px 12px;
		text-align: start;
		color: var(--text-primary);
		font-size: 13px;
		border-radius: 6px;
		cursor: pointer;
	}
	.result:hover,
	.result:focus-visible {
		background: var(--bg-accent);
	}
	small {
		color: var(--text-secondary);
	}
</style>
