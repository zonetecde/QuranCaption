<script lang="ts">
	import Icon from './Icon.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { workspaceMedia } from '$lib/i18n/touchTimeline';
	import { onMount } from 'svelte';
	import { sheetCloseDistance, sheetTabs } from './modalSheet.svelte';
	import { androidBackButton } from '$lib/platform/android/back';

	let {
		title,
		close,
		expanded = $bindable(false),
		sheetOffset = $bindable(0)
	}: {
		title: string;
		close: () => void;
		expanded: boolean;
		sheetOffset: number;
	} = $props();

	let handle: HTMLElement;
	onMount(() => sheetTabs(handle.closest<HTMLElement>('.mobile-editor-sheet')!, dragSheet).destroy);

	/** Étend ou réduit le tiroir selon le geste vertical.
	 * @param {PointerEvent} event Début du geste.
	 * @param {HTMLElement} [tabs] Tiroir si le geste démarre sur les onglets.
	 * @returns {void}
	 */
	function dragSheet(event: PointerEvent, tabs?: HTMLElement): void {
		if (!event.isPrimary || event.button !== 0) return;
		if (!tabs && event.target instanceof Element && event.target.closest('button')) return;
		const grip = tabs ?? (event.currentTarget as HTMLElement);
		const panel = grip.closest<HTMLElement>('.mobile-editor-sheet')!;
		const limit = panel.offsetTop;
		grip.setPointerCapture(event.pointerId);
		grip.onpointermove = (move) => {
			sheetOffset = Math.max(-limit, move.clientY - event.clientY);
		};
		const reset = () => {
			window.removeEventListener('orientationchange', reset);
			sheetOffset = 0;
			grip.onpointermove = grip.onpointerup = grip.onlostpointercapture = null;
		};
		grip.onlostpointercapture = (e) => {
			if (e.target === grip) reset();
		};
		window.addEventListener('orientationchange', reset, { once: true });
		grip.onpointerup = (up) => {
			const dy = up.clientY - event.clientY;
			sheetOffset = 0;
			const threshold = sheetCloseDistance(panel);
			if (dy >= threshold) {
				if (expanded && dy < Math.max(120, threshold * 1.5)) expanded = false;
				else close();
			} else if (dy <= -16) expanded = true;
			else if (Math.abs(dy) < 5 && grip.classList.contains('grip')) expanded = !expanded;
		};
	}
</script>

<div
	bind:this={handle}
	class="grip"
	role="presentation"
	onpointerdown={dragSheet}
	use:androidBackButton={close}
></div>
<header class="flex touch-none select-none items-center px-3 pb-1" onpointerdown={dragSheet}>
	<strong class="min-w-0 grow truncate">{title}</strong>
	<button
		class="icon-button"
		aria-label={$workspaceMedia.layout()}
		aria-expanded={expanded}
		onclick={() => (expanded = !expanded)}
		><span class="material-icons-outlined">unfold_more</span></button
	>
	<button class="icon-button" aria-label={$LL.common.close()} onclick={close}
		><Icon name="X" /></button
	>
</header>

<style>
	header {
		min-height: 42px;
		padding-inline: 15px;
	}
	header strong {
		font-size: 18px;
	}
	header button:last-child {
		width: 34px;
		height: 34px;
		border-radius: 50%;
		background: var(--bg-accent);
	}
	.grip {
		height: 32px;
		margin-bottom: -8px;
		position: relative;
		user-select: none;
		flex-shrink: 0;
		display: grid;
		place-items: center;
		touch-action: none;
	}
	.grip:before {
		content: '';
		width: 42px;
		height: 4px;
		background: #546172;
		border-radius: 5px;
	}
</style>
