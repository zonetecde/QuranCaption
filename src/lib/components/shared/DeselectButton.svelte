<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';

	let { name, onclick }: { name: string; onclick: () => void } = $props();
	const label = $derived($LL.common.remove() + ' ' + name);
</script>

<span aria-hidden="true" class="applied">✓</span>
<button type="button" class="deselect" title={label} aria-label={label} {onclick}>
	<span aria-hidden="true"></span>
</button>

<style>
	.deselect {
		position: absolute;
		inset-block-start: 0;
		inset-inline-start: 0;
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		cursor: pointer;
		z-index: 1;
	}
	:global([inert]) .deselect {
		display: none;
	}
	span {
		width: 18px;
		height: 18px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--accent-primary);
		color: var(--bg-primary);
		font: bold 12px/18px sans-serif;
	}
	.deselect span::before {
		content: '×';
		font-size: 17px;
	}
	.deselect span {
		background: var(--bg-primary);
		color: var(--text-primary);
	}
	.deselect:hover span,
	.deselect:focus-visible span {
		background: var(--accent-primary);
		color: var(--bg-primary);
	}
	.applied {
		position: absolute;
		inset-block-start: 7px;
		left: 50%;
		transform: translateX(-50%);
		pointer-events: none;
		z-index: 1;
		width: 15px;
		height: 15px;
		font-size: 10px;
	}
	@media (any-pointer: coarse) {
		.deselect {
			width: 36px;
			height: 36px;
		}
	}
</style>
