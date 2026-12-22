<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';

	let { name, onclick }: { name: string; onclick: () => void } = $props();
	const label = $derived($LL.common.remove() + ' ' + name);
</script>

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
	span::before {
		content: '✓';
	}
	.deselect:focus-visible span::before {
		content: '×';
		font-size: 17px;
	}
	@media (hover: hover) {
		.deselect:hover span::before {
			content: '×';
			font-size: 17px;
		}
	}
	@media (any-pointer: coarse) {
		.deselect {
			width: 36px;
			height: 36px;
		}
	}
</style>
