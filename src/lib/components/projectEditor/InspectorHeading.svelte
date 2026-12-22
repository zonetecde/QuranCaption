<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		children,
		expanded,
		disabled = false,
		icon,
		onclick
	}: {
		title: string;
		children?: Snippet;
		expanded?: boolean;
		disabled?: boolean;
		icon?: string;
		onclick?: () => void;
	} = $props();
</script>

{#snippet heading()}
	<span class="material-icons-outlined text-[16px]! text-accent" aria-hidden="true"
		>{disabled ? icon : 'chevron_right'}</span
	>
	<span class="grow min-w-0">{title}</span>
	{@render children?.()}
{/snippet}

{#if expanded === undefined}
	<summary class="section-title">{@render heading()}</summary>
{:else}
	<button class="section-title" type="button" {disabled} aria-expanded={expanded} {onclick}>
		{@render heading()}
	</button>
{/if}

<style>
	.section-title {
		display: flex;
		align-items: center;
		gap: 4px;
		min-width: 0;
		min-height: 46px;
		padding: 0;
		background: none;
		color: var(--text-primary);
		font-size: 0.8rem;
		font-weight: 700;
		text-align: start;
		cursor: pointer;
		user-select: none;
	}
	button {
		flex: 1;
	}
	button:disabled {
		cursor: default;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	:global(details[open]) > summary > .material-icons-outlined,
	button[aria-expanded='true']:enabled > .material-icons-outlined {
		transform: rotate(90deg);
	}
</style>
