<script lang="ts">
	import Icon from '$lib/components/shared/Icon.svelte';
	let {
		icon,
		title,
		hint,
		run,
		destructive = false,
		navigate = true,
		disabled = false
	}: {
		icon: string;
		title: string;
		hint: string;
		run: () => void;
		navigate?: boolean;
		destructive?: boolean;
		disabled?: boolean;
	} = $props();
</script>

<button class="action" class:danger={destructive} onclick={run} {disabled}>
	<span class="icon"><Icon name={icon} size={19} /></span>
	<span
		>{title}{#if hint}<small>{hint}</small>{/if}</span
	>
	{#if navigate && !destructive}<span class="ms-auto rtl-mirror text-secondary"
			><Icon name="ChevronRight" size={14} /></span
		>{/if}
</button>

<style>
	.action.danger,
	.action.danger .icon {
		color: var(--danger-color, #e36a67);
	}
	button {
		display: flex;
		align-items: center;
		border-radius: 6px;
		cursor: pointer;
	}
	button:hover:not(:disabled) {
		background: var(--bg-accent);
	}
	button:disabled {
		opacity: 0.42;
	}
	small {
		display: block;
		color: var(--text-secondary);
	}
	.action {
		color: var(--text-primary);
		text-align: start;
		justify-content: start;
		margin-inline: -6px;
		padding: 12px 6px;
		gap: 12px;
		font-size: 14px;
		line-height: 20px;
		font-weight: 600;
	}
	.action .icon {
		color: color-mix(in srgb, var(--accent-primary) 80%, white);
	}
	.action small {
		margin-top: 3px;
		line-height: 18px;
		font-size: 13px;
		font-weight: 400;
	}
</style>
