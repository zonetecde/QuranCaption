<script lang="ts">
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import Icon from '$lib/components/shared/Icon.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { desk } from './subtitlesEditor/desk';
	let {
		tools = $bindable(),
		compact,
		close,
		label,
		icon = 'SlidersHorizontal',
		openTools
	}: {
		tools: boolean;
		compact: boolean;
		close: () => void;
		label: string;
		icon?: string;
		openTools?: () => void;
	} = $props();
</script>

<nav class="panel-tabs" use:choiceKeys>
	<button type="button" class:chosen={!tools} aria-pressed={!tools} onclick={() => (tools = false)}
		><Icon name={icon} />{label}</button
	>
	<button
		type="button"
		class:chosen={tools}
		aria-pressed={tools}
		onclick={() => {
			openTools?.();
			tools = true;
		}}><Icon name="Settings2" />{$desk.tools()}</button
	>
	{#if compact}<button type="button" class="close" aria-label={$LL.common.close()} onclick={close}
			><Icon name="X" /></button
		>{/if}
</nav>

<style>
	nav {
		display: flex;
		flex: none;
		min-height: var(--panel-header);
		border-bottom: 1px solid var(--border-color);
	}
	button {
		display: flex;
		align-items: center;
		justify-content: center;
		flex: 1;
		gap: 6px;
		min-width: 0;
		font-size: var(--ui-label);
		font-weight: 600;
		cursor: pointer;
		color: var(--text-secondary);
	}
	.close {
		flex: 0 0 44px;
	}
</style>
