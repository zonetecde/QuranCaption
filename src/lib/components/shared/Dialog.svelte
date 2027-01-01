<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import { modalSheet } from './modalSheet.svelte';
	import CloseButton from './CloseButton.svelte';
	let {
		close,
		children,
		header,
		showClose = true
	}: { showClose?: boolean; header?: Snippet; close: () => void; children: Snippet } = $props();
	let panel: HTMLElement;
	let native = $state(false);
	const opener = document.activeElement;
	onMount(() => {
		native = !!panel.closest('dialog');
		if (!panel.contains(document.activeElement))
			(panel.querySelector<HTMLElement>('input,textarea,.panel-select') ?? panel).focus();
		return () => {
			if (opener instanceof HTMLElement)
				void tick().then(() => opener.focus({ preventScroll: true }));
		};
	});
</script>

<svelte:window
	onkeydown={(e) => {
		if (
			!native &&
			e.key === 'Escape' &&
			!e.defaultPrevented &&
			panel.closest('.modal-wrapper') ===
				Array.from(document.querySelectorAll('.modal-wrapper')).at(-1)
		) {
			e.preventDefault();
			close();
		}
	}}
/>
<div
	role={native ? undefined : 'dialog'}
	aria-modal={native ? undefined : true}
	aria-labelledby="dialog-heading"
	tabindex="-1"
	bind:this={panel}
	use:modalSheet={close}
	class="w-[500px] max-w-[90vw] max-h-[90dvh] overflow-auto relative {header
		? 'modal-surface'
		: 'bg-secondary border border-color rounded-xl p-6 shadow-2xl shadow-black/50'}"
>
	{#if header}
		{@render header()}
		<div class="p-6">{@render children()}</div>
	{:else}
		{@render children()}
		{#if showClose}<div class="absolute top-3 end-3"><CloseButton onclick={close} /></div>{/if}
	{/if}
</div>

<style>
	div:global(.compact-sheet-panel) {
		height: auto !important;
	}
	div :global(h2) {
		padding-inline-end: 24px;
	}
</style>
