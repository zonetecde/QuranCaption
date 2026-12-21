<script lang="ts">
	let {
		label,
		icon,
		right = false,
		title = label,
		onclick
	}: {
		label: string;
		icon: string;
		right?: boolean;
		title?: string;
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
	{onclick}
>
	<span class="material-icons-outlined" aria-hidden="true">{icon}</span><span>{label}</span>
</button>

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
