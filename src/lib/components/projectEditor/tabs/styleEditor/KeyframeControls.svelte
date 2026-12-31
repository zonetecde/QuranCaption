<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import type { Keyframe, KeyframeMode } from '$lib/core/keyframes';
	import KeyframeMenu from './KeyframeMenu.svelte';

	let menu: ReturnType<typeof KeyframeMenu>;

	let {
		active,
		label,
		curves = [],
		onEasing,
		hasPrevious,
		hasNext,
		disabled = false,
		toggleDisabled = false,
		onPrevious,
		onToggle,
		onNext
	}: {
		active: boolean;
		label?: string;
		curves?: Keyframe<unknown>[][];
		onEasing?: (mode: KeyframeMode) => void;
		hasPrevious: boolean;
		hasNext: boolean;
		disabled?: boolean;
		toggleDisabled?: boolean;
		onPrevious: () => void;
		onToggle: () => void;
		onNext: () => void;
	} = $props();
	const animated = $derived(active || hasPrevious || hasNext);
</script>

<div
	class="keyframe-controls"
	dir="ltr"
	class:keyframe-controls-empty={!animated}
	data-keyframe-controls
>
	{#if animated}
		<button
			type="button"
			class="keyframe-nav"
			disabled={disabled || !hasPrevious}
			title={$LL.style.previousKeyframe()}
			onclick={(event) => {
				event.stopPropagation();
				onPrevious();
			}}
		>
			<span class="material-icons-outlined">chevron_left</span>
		</button>
	{/if}
	<button
		type="button"
		class="keyframe-toggle"
		class:keyframe-toggle-active={active}
		disabled={disabled || toggleDisabled}
		aria-pressed={active}
		aria-label={label}
		oncontextmenu={(event) => menu.show(event, curves)}
		title={active ? $LL.style.removeKeyframe() : $LL.style.addKeyframe()}
		onclick={(event) => {
			event.stopPropagation();
			onToggle();
		}}
	>
		<span class="keyframe-lozenge" aria-hidden="true"></span>
	</button>
	{#if animated}
		<button
			type="button"
			class="keyframe-nav"
			disabled={disabled || !hasNext}
			title={$LL.style.nextKeyframe()}
			onclick={(event) => {
				event.stopPropagation();
				onNext();
			}}
		>
			<span class="material-icons-outlined">chevron_right</span>
		</button>
	{/if}
</div>
<KeyframeMenu {onEasing} bind:this={menu} />

<style>
	.keyframe-controls {
		display: inline-flex;
		flex: 0 0 auto;
		align-items: center;
		padding: 2px;
		border: 1px solid color-mix(in srgb, var(--border-color) 75%, transparent);
		border-radius: 0.55rem;
		background: color-mix(in srgb, var(--bg-secondary) 82%, transparent);
	}

	.keyframe-controls button {
		display: grid;
		width: 1.45rem;
		height: 1.45rem;
		place-items: center;
		border-radius: 0.35rem;
		color: var(--text-secondary);
		transition:
			color 120ms ease,
			background 120ms ease,
			transform 120ms ease;
	}

	@media (width < 64rem), (any-pointer: coarse) {
		.keyframe-controls button {
			width: 2.25rem;
			height: 2.25rem;
		}
	}

	.keyframe-controls button:not(:disabled):hover {
		background: var(--bg-accent);
		color: var(--text-primary);
	}

	.keyframe-controls button:disabled {
		opacity: 0.3;
	}

	.keyframe-controls-empty {
		border-color: transparent;
	}

	.keyframe-controls-empty:not(:hover, :focus-within) {
		opacity: 0.4;
	}

	.keyframe-controls-empty .keyframe-toggle {
		opacity: 0.4;
	}

	.keyframe-controls .material-icons-outlined {
		font-size: 1rem;
	}

	.keyframe-lozenge {
		width: 0.55rem;
		height: 0.55rem;
		border: 1.5px solid currentColor;
		transform: rotate(45deg);
	}

	.keyframe-toggle-active {
		background: color-mix(in srgb, var(--accent-primary) 22%, transparent);
		color: var(--accent-primary) !important;
	}

	.keyframe-toggle-active .keyframe-lozenge {
		background: currentColor;
	}

	.keyframe-toggle:not(:disabled):active {
		transform: scale(0.88);
	}
</style>
