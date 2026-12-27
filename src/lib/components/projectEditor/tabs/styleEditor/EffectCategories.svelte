<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import type { EffectGroup } from '$lib/editor/styles/styleEffects';
	let {
		items
	}: {
		items: {
			group: EffectGroup;
			title: string;
			tooltip?: string;
			enabled: boolean;
			local: boolean;
			count?: number;
			selected: boolean;
			disabled?: boolean;
			onclick: () => void;
		}[];
	} = $props();
</script>

<div class="categories" use:choiceKeys>
	{#each items as item (item.group.category)}
		<button
			type="button"
			data-family={item.group.category}
			class:enabled={item.enabled}
			class:local={item.local}
			aria-pressed={item.selected}
			aria-label={item.enabled
				? (item.tooltip ?? item.title) +
					' ' +
					(item.local ? $LL.style.localOverride() : $LL.common.enabled())
				: undefined}
			title={item.tooltip ?? item.title}
			disabled={item.disabled}
			onclick={item.onclick}
		>
			<span class="material-icons-outlined" aria-hidden="true">{item.group.icon}</span
			>{item.title}{#if item.count && item.count > 1}<b>{item.count}</b>{/if}</button
		>
	{/each}
</div>

<style>
	.material-icons-outlined {
		font-size: 18px;
	}
	.categories {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 6px;
	}
	.categories button {
		position: relative;
		display: flex;
		align-items: center;
		gap: 7px;
		min-height: clamp(34px, 5.3cqh, 44px);
		text-align: start;
		font-size: clamp(11px, 4.2cqw, 13px);
		padding: 5px 8px;
		cursor: pointer;
		border: 1px solid var(--border-color);
		border-radius: 8px;
		overflow-wrap: anywhere;
		background: color-mix(in srgb, var(--bg-accent) 48%, transparent);
	}
	.categories button:disabled {
		opacity: 0.32;
		cursor: default;
	}
	@media (hover: hover) {
		.categories button:enabled:hover {
			background: var(--bg-accent);
		}
	}
	b {
		margin-inline-start: auto;
		color: var(--accent-primary);
	}
	@container (width<265px) {
		.categories button {
			padding-inline: 3px;
			gap: 3px;
			font-size: 11px;
		}
	}
	@media (width < 64rem) {
		.categories {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
		.categories button {
			min-height: 58px;
			flex-direction: column;
			justify-content: center;
			text-align: center;
			gap: 5px;
			font-size: 12px;
			padding: 4px;
		}
		.categories b {
			position: absolute;
			inset-block-start: 1px;
			inset-inline-end: 4px;
			font-size: 10px;
		}
	}
	.categories button[aria-pressed='true'] {
		color: var(--accent-primary);
		border-color: currentColor;
		background: var(--bg-accent);
	}
	.enabled:not(:has(b)):after {
		content: '';
		position: absolute;
		top: 5px;
		inset-inline-end: 6px;
		background: var(--accent-primary);
		height: 5px;
		width: 5px;
		border-radius: 50%;
	}
	.enabled.local::after {
		background: var(--color-amber-400);
	}
</style>
