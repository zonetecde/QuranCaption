<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import Icon from './Icon.svelte';
	let {
		label,
		icon,
		color = '#6cb6ff',
		close,
		seen,
		children
	}: {
		label: string;
		icon: string | Snippet;
		color?: string;
		close: () => void;
		seen?: () => void;
		children: Snippet;
	} = $props();
	let card: HTMLElement;
	onMount(() => {
		if (!seen) return;
		let visible = false,
			reported = false;
		/** Vérifie que le titre est réellement au premier plan. @returns {void} */
		function check() {
			if (!visible || reported || document.hidden) return;
			const r = card.getBoundingClientRect();
			if (!card.contains(document.elementFromPoint(r.x + r.width / 2, r.y + 24))) return;
			reported = true;
			seen?.();
		}
		const observer = new IntersectionObserver(
			([entry]) => {
				visible = entry.isIntersecting;
				check();
			},
			{ threshold: [0, 0.5, 1] }
		);
		observer.observe(card);
		document.addEventListener('visibilitychange', check);
		document.addEventListener('scroll', check, true);
		document.addEventListener('pointerup', check, true);
		return () => {
			observer.disconnect();
			document.removeEventListener('visibilitychange', check);
			document.removeEventListener('scroll', check, true);
			document.removeEventListener('pointerup', check, true);
		};
	});
</script>

<section bind:this={card} class="prompt text-primary" style:--tint={color} aria-label={label}>
	<div class="tag">
		{#if typeof icon === 'string'}
			<span class="material-icons-outlined" aria-hidden="true">{icon}</span>{label}
		{:else}
			{@render icon()}
		{/if}
	</div>
	<button class="dismiss" aria-label={$LL.common.close()} onclick={close}><Icon name="X" /></button>
	{@render children()}
</section>

<style>
	.prompt {
		position: relative;
		min-width: 0;
		overflow-wrap: anywhere;
		padding: 17px 18px;
		margin-block: 0 14px;
		border: 1px solid color-mix(in srgb, var(--tint) 32%, var(--border-color));
		border-radius: 14px;
		background: linear-gradient(
			110deg,
			color-mix(in srgb, var(--tint) 9%, var(--bg-secondary)),
			var(--bg-secondary)
		);
		font-size: 13px;
		line-height: 1.5;
		text-align: start;
	}
	.tag {
		display: flex;
		align-items: center;
		gap: 7px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.07em;
		color: color-mix(in srgb, var(--tint) 74%, var(--text-primary));
		font-weight: 700;
		margin-bottom: 8px;
		padding-inline-end: 30px;
	}
	.tag span {
		font-size: 18px;
	}
	.dismiss {
		position: absolute;
		inset-block-start: 5px;
		inset-inline-end: 5px;
		width: 40px;
		height: 40px;
		display: grid;
		place-items: center;
		border-radius: 10px;
		color: var(--text-secondary);
	}
	.prompt :global(.prompt-title) {
		font-size: 16px;
		font-weight: 650;
		line-height: 1.3;
		margin-bottom: 4px;
		padding-inline-end: 12px;
	}
	.prompt :global(.prompt-actions) {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		align-items: center;
		margin-top: 12px;
	}
	.prompt :global(.prompt-actions button) {
		padding: 7px 12px;
		min-height: 34px;
		border-radius: 8px;
		font-weight: 600;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
	}
	.prompt :global(.prompt-actions button:first-child) {
		background: var(--tint);
		color: #0b1521;
	}
	.dismiss:hover,
	.prompt :global(.prompt-actions button:not(:first-child):hover) {
		background-color: var(--bg-accent);
	}
	.prompt :global(.prompt-actions button:hover) {
		filter: brightness(1.09);
	}
	@media (max-width: 640px) {
		.prompt {
			padding: 14px;
		}
		.prompt :global(.prompt-actions button) {
			min-height: 40px;
			padding-inline: 9px;
		}
		.prompt :global(.prompt-title) {
			font-size: 15px;
		}
	}
</style>
