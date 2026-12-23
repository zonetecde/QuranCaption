<script lang="ts">
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import LL from '$lib/i18n/i18n-svelte';

	let menu: ReturnType<typeof ContextMenu>;
	let {
		label,
		icon,
		right = false,
		title = label,
		onclose,
		onclick
	}: {
		label: string;
		icon: string;
		right?: boolean;
		title?: string;
		onclose?: () => void;
		onclick: () => void;
	} = $props();
</script>

<button
	class="rail"
	class:panel-start={!right}
	class:panel-end={right}
	class:right
	type="button"
	{title}
	oncontextmenu={(event) => menu.show(event)}
	{onclick}
>
	<span class="material-icons-outlined" aria-hidden="true">{icon}</span><span>{label}</span>
</button>
<ContextMenu bind:this={menu}>
	<Item onclick={onclose ?? onclick}>{onclose ? $LL.common.close() : $LL.common.open()}</Item>
</ContextMenu>

<style>
	.rail {
		display: flex;
		flex-direction: column;
		align-items: center;
		width: 32px;
		flex: none;
		padding-top: 10px;
		gap: 8px;
		color: var(--text-secondary);
		background: var(--bg-secondary);
		font-size: 12px;
		border-inline-end: 1px solid var(--border-color);
	}
	.rail.right {
		border-inline-end: 0;
		border-inline-start: 1px solid var(--border-color);
	}
	.rail:hover {
		color: var(--accent-primary);
	}
	.rail span:last-child {
		writing-mode: vertical-rl;
	}
</style>
