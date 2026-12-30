<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		description,
		icon = 'info_outline',
		children,
		action,
		code
	}: {
		description: string;
		icon?: string;
		children?: Snippet<[string]>;
		action?: string;
		code?: string;
	} = $props();
	const tooltipId = $props.id();
	let styleTooltip = $state<HTMLSpanElement>();
	/**
	 * Affiche la description du style près de son icône d'information.
	 * @param {HTMLElement} anchor Icône servant de point d'ancrage.
	 * @returns {void}
	 */
	function showStyleTooltip(anchor: HTMLElement): void {
		if (!styleTooltip) return;
		if (!styleTooltip.matches(':popover-open')) styleTooltip.showPopover();
		const anchorRect = anchor.getBoundingClientRect();
		const tooltipRect = styleTooltip.getBoundingClientRect();
		const gap = 8;
		const left = Math.min(
			Math.max(anchorRect.left + anchorRect.width / 2 - tooltipRect.width / 2, gap),
			window.innerWidth - tooltipRect.width - gap
		);
		const topAbove = anchorRect.top - tooltipRect.height - gap;
		const top =
			topAbove >= gap
				? topAbove
				: Math.min(anchorRect.bottom + gap, window.innerHeight - tooltipRect.height - gap);

		styleTooltip.style.left = `${left}px`;
		styleTooltip.style.top = `${top}px`;
	}

	/**
	 * Masque l'infobulle de description du style.
	 * @returns {void}
	 */
	function hideStyleTooltip(): void {
		if (styleTooltip?.matches(':popover-open')) styleTooltip.hidePopover();
	}
</script>

{#if children}
	<span
		class="inline-flex"
		onpointerenter={(event) => {
			if (event.pointerType === 'mouse') showStyleTooltip(event.currentTarget);
		}}
		onpointerleave={hideStyleTooltip}
		onpointerdown={hideStyleTooltip}
		onfocusin={(event) => showStyleTooltip(event.currentTarget)}
		onfocusout={hideStyleTooltip}
	>
		{@render children(tooltipId)}
	</span>
{/if}
{#if icon}
	<button
		type="button"
		class="style-info-trigger"
		class:compact={icon !== 'info_outline'}
		onclick={(event) => {
			event.stopPropagation();
			showStyleTooltip(event.currentTarget);
		}}
		aria-label={description}
		onpointerenter={(event) => {
			if (event.pointerType === 'mouse') showStyleTooltip(event.currentTarget);
		}}
		onpointerleave={(event) => {
			if (event.pointerType === 'mouse') hideStyleTooltip();
		}}
		onfocus={(event) => showStyleTooltip(event.currentTarget)}
		onblur={hideStyleTooltip}
	>
		<span
			class="material-icons-outlined"
			class:opacity-60={icon === 'info_outline'}
			aria-hidden="true">{icon}</span
		>
	</button>
{/if}
<span
	id={tooltipId}
	bind:this={styleTooltip}
	popover="manual"
	class="style-description-tooltip"
	class:centered={!icon}
	class:multiline={icon !== 'info_outline'}
	role="tooltip"
>
	{description}
	{#if action}<span class="block mt-1 text-secondary">{action}</span>{/if}
	{#if code}<bdi dir="ltr" class="block mt-1 text-accent font-mono">{code}</bdi>{/if}
</span>

<style>
	.style-info-trigger {
		display: inline-flex;
		width: 14px;
		height: 14px;
		flex: 0 0 14px;
		align-items: center;
		justify-content: center;
		color: var(--text-secondary);
		cursor: help;
		transition: color 150ms;
	}

	@media (width < 64rem), (any-pointer: coarse) {
		.style-info-trigger {
			flex-basis: 2rem;
			width: 2rem;
			height: 2.25rem;
		}
		.style-info-trigger .material-icons-outlined {
			font-size: 18px;
		}
	}
	.style-info-trigger:hover {
		color: var(--accent-primary);
	}

	.style-info-trigger .material-icons-outlined {
		width: 1em;
		text-align: start;
		font-size: 14px;
		line-height: 1;
		pointer-events: none;
	}

	.style-info-trigger.compact {
		width: 14px;
		height: 14px;
		flex-basis: 14px;
		color: inherit;
	}
	.compact .material-icons-outlined {
		font-size: 11px;
	}
	.style-description-tooltip.centered {
		text-align: center;
	}
	.style-description-tooltip.multiline {
		white-space: pre-line;
		overflow-wrap: anywhere;
		max-width: min(24rem, calc(100vw - 1rem));
	}
	.style-description-tooltip {
		position: fixed;
		width: fit-content;
		max-width: min(16rem, calc(100vw - 1rem));
		margin: 0;
		padding: 0.65rem 0.75rem;
		border: 1px solid color-mix(in srgb, var(--border-color) 75%, var(--accent-primary) 25%);
		border-radius: 0.7rem;
		background: color-mix(in srgb, var(--bg-secondary) 94%, black);
		box-shadow:
			0 14px 32px rgb(0 0 0 / 30%),
			0 2px 8px rgb(0 0 0 / 18%);
		color: var(--text-primary);
		font-size: 0.75rem;
		line-height: 1.4;
		text-align: start;
		pointer-events: none;
		backdrop-filter: blur(12px);
	}
</style>
