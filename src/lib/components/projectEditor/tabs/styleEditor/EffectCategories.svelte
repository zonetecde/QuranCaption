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
			aria-pressed={item.selected}
			aria-label={item.enabled
				? (item.tooltip ?? item.title) + ' ' + $LL.common.enabled()
				: undefined}
			title={item.tooltip ?? item.title}
			disabled={item.disabled}
			onclick={item.onclick}
		>
			<span class="material-icons-outlined" aria-hidden="true">{item.group.icon}</span
			>{item.title}</button
		>
	{/each}
</div>

<style>
	.material-icons-outlined {
		font-size: 18px;
	}
	.categories {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 3px;
		padding: 8px;
		border-bottom: 1px solid var(--border-color);
	}
	.categories button {
		padding: 5px 3px;
		border-radius: 6px;
		cursor: pointer;
		position: relative;
		display: grid;
		justify-items: center;
		gap: 3px;
		border: 1px solid transparent;
		overflow-wrap: anywhere;
		font-size: clamp(10px, 3.55cqw, 12px);
	}
	@container (width <= 365px) or (height <= 680px) {
		.categories {
			padding: 5px;
			gap: 2px;
		}
		.categories button {
			display: flex;
			align-items: center;
			text-align: start;
			min-height: 32px;
			padding: 2px 6px;
			line-height: 1.2;
		}
		.categories .material-icons-outlined {
			font-size: 15px;
		}
		.categories .enabled:after {
			top: 2px;
			inset-inline-end: 2px;
			width: 4px;
			height: 4px;
		}
	}
	@container (width < 310px) {
		.categories button {
			justify-content: center;
			text-align: center;
			padding-inline: 3px;
		}
		.categories .material-icons-outlined {
			display: none;
		}
	}
	.categories button:disabled {
		opacity: 0.4;
	}
	.categories button:hover {
		background: var(--bg-accent);
	}
	.categories button[aria-pressed='true'] {
		color: var(--accent-primary);
		border-color: currentColor;
		background: var(--bg-accent);
	}
	.enabled:after {
		content: '';
		position: absolute;
		top: 5px;
		inset-inline-end: 6px;
		background: var(--accent-primary);
		height: 5px;
		width: 5px;
		border-radius: 50%;
	}
</style>
