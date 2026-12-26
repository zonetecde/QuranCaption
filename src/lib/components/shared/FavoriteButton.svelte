<script lang="ts">
	let {
		label,
		active,
		onclick,
		floating = false
	}: { label: string; active: boolean; onclick: () => void; floating?: boolean } = $props();
</script>

<button
	type="button"
	class="icon-button star"
	class:floating
	aria-pressed={active}
	aria-label={label}
	title={label}
	{onclick}
>
	<span aria-hidden="true" class="material-icons">{active ? 'star' : 'star_outline'}</span>
</button>

<style>
	.star {
		width: 26px;
		height: 26px;
		align-self: center;
	}
	.material-icons {
		font-size: 16px;
	}
	.floating {
		position: absolute;
		top: 3px;
		inset-inline-end: 3px;
		color: white;
		background: #0a1423aa;
		opacity: 0;
		pointer-events: none;
	}
	.floating:is(:focus-visible, [aria-pressed='true']),
	:global(.effect-card:is(:hover, :focus-within)) > .floating {
		opacity: 1;
		pointer-events: auto;
	}
	.floating[aria-pressed='true'] {
		color: var(--accent-primary);
		background: var(--bg-primary);
	}
	@media (hover: none), (any-pointer: coarse) {
		.star {
			opacity: 1;
			pointer-events: auto;
			width: 36px;
			height: 36px;
		}
	}
</style>
