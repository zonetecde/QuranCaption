<script lang="ts">
	import { taskMessages } from '$lib/i18n/tasks';

	import { getContext } from 'svelte';
	import { ToolTask } from '../modals/background.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	const task = getContext<ToolTask>(ToolTask);
	import type { Snippet } from 'svelte';
	import CloseButton from './CloseButton.svelte';

	let {
		title,
		icon,
		subtitle,
		actions,
		danger = false,
		close,
		disabled = false,
		titleId,
		descriptionId,
		closeLabel
	}: {
		title: string;
		icon: string;
		subtitle?: string | Snippet;
		actions?: Snippet;
		danger?: boolean;
		close?: () => void;
		disabled?: boolean;
		titleId?: string;
		descriptionId?: string;
		closeLabel?: string;
	} = $props();
</script>

<header>
	<span class="material-icons" class:danger aria-hidden="true">{icon}</span>
	<div class="min-w-0 flex-1">
		<h2 id={titleId}>{title}</h2>
		{#if subtitle}
			<div id={descriptionId} class="mt-1 text-sm leading-snug text-secondary">
				{#if typeof subtitle === 'string'}{subtitle}{:else}{@render subtitle()}{/if}
			</div>
		{/if}
	</div>
	{@render actions?.()}
	{#if task?.active || task?.options}
		<button class="minimize" class:running={task.active} onclick={() => task.hide()}>
			<span class="material-icons" aria-hidden="true">remove</span>
			<span>{taskMessages($LL.editor).taskMinimize()}</span>
		</button>
	{/if}
	{#if close}<CloseButton onclick={close} label={closeLabel} {disabled} />{/if}
</header>

<style>
	header {
		display: flex;
		align-items: center;
		flex: none;
		gap: 12px;
		padding: 16px 22px;
		border-bottom: 1px solid var(--border-color);
		background: var(--bg-secondary);
		color: var(--text-primary);
		overflow-wrap: anywhere;
		border-radius: inherit;
		border-end-start-radius: 0;
		border-end-end-radius: 0;
	}
	header :global(.icon-button:focus-visible) {
		outline: none;
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.material-icons {
		display: grid;
		place-items: center;
		flex: none;
		width: 38px;
		height: 38px;
		border-radius: 50%;
		font-size: 21px;
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 14%, transparent);
	}
	.minimize {
		display: flex;
		align-items: center;
		flex: none;
		gap: 4px;
		padding: 0 10px 0 6px;
		min-height: 34px;
		border-radius: 9px;
		font-size: 13px;
		font-weight: 600;
		color: var(--accent-primary);
		background: var(--bg-accent);
		cursor: pointer;
	}
	.minimize .material-icons {
		width: 22px;
		height: 22px;
		background: transparent;
	}
	.minimize:hover,
	.minimize:focus-visible {
		outline: 1px solid currentColor;
	}
	@media (prefers-reduced-motion: no-preference) {
		.minimize.running {
			animation: highlight 1.2s ease-out 3;
		}
	}
	@keyframes highlight {
		from {
			box-shadow: 0 0 0 1px currentColor;
		}
		to {
			box-shadow: 0 0 0 6px transparent;
		}
	}
	.danger {
		color: var(--color-red-400);
		background: color-mix(in srgb, currentColor 14%, transparent);
	}
	h2 {
		font-size: 19px;
		line-height: 1.25;
		font-weight: 700;
	}
	@media (max-width: 640px) {
		header {
			padding: 14px;
			gap: 9px;
		}
		h2 {
			font-size: 16px;
		}
		.material-icons {
			width: 32px;
			height: 32px;
			font-size: 18px;
		}
	}
</style>
