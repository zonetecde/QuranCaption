<script lang="ts">
	import { studioLabels } from '../styleEditor/studioLabels';
	import { animationUi as ui } from './animationUi.svelte';
	let {
		count,
		hasMore,
		expanded = $bindable()
	}: { count: number; hasMore?: boolean; expanded?: boolean } = $props();
	const open = $derived(expanded ?? ui.expanded);
</script>

{#if hasMore ?? count > 8}
	<button
		type="button"
		class="limit"
		data-expand-effects={expanded !== undefined ? '' : undefined}
		aria-expanded={open}
		onclick={() => {
			if (expanded === undefined) ui.expanded = !open;
			else expanded = !open;
		}}
	>
		{open ? $studioLabels.showLess() : $studioLabels.showAll() + ' (' + count + ')'}
		<span class="material-icons-outlined" aria-hidden="true"
			>{open ? 'expand_less' : 'expand_more'}</span
		>
	</button>
{/if}

<style>
	.limit {
		display: flex;
		align-items: center;
		margin-inline-start: auto;
		gap: 4px;
		padding-block: 6px;
		min-height: 32px;
		font-size: 12px;
		font-weight: 600;
		color: var(--accent-primary);
		cursor: pointer;
	}
	span {
		font-size: 16px;
	}
	@media (width < 64rem) {
		.limit {
			min-height: 40px;
		}
	}
</style>
