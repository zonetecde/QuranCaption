<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import { display } from '$lib/runes/display.svelte';
	import { screenLabels } from './animationUi.svelte';
	let {
		locked = false,
		canUp,
		canDown,
		move,
		duplicate,
		remove
	}: {
		locked?: boolean;
		canUp: boolean;
		canDown: boolean;
		move: (step: -1 | 1) => void;
		duplicate: () => void;
		remove: () => void;
	} = $props();
</script>

{#each [-1, 1] as const as step}
	{@const label = step === -1 ? $LL.common.moveItemUp() : $LL.common.moveItemDown()}
	<button
		type="button"
		class="material-icons-outlined"
		disabled={locked || !(step === -1 ? canUp : canDown)}
		title={label}
		aria-label={label}
		onclick={() => move(step)}>{step === -1 ? 'arrow_upward' : 'arrow_downward'}</button
	>
{/each}
<button
	type="button"
	class="material-icons-outlined"
	disabled={locked}
	title={$screenLabels.duplicate()}
	aria-label={$screenLabels.duplicate()}
	onclick={duplicate}>content_copy</button
>
<button
	type="button"
	class="material-icons-outlined"
	class:trash={display.compact}
	disabled={locked}
	title={$LL.common.delete()}
	aria-label={$LL.common.delete()}
	onclick={remove}>delete_outline</button
>

<style>
	button {
		min-height: 28px;
		min-width: 26px;
		font-size: 16px;
		cursor: pointer;
		border-radius: 5px;
	}
	button:disabled {
		opacity: 0.42;
		cursor: default;
	}
	button:enabled:hover {
		background: var(--bg-accent);
	}
	.trash,
	button:last-child:enabled:hover {
		color: var(--danger-color);
	}
	@media (any-pointer: coarse) {
		button {
			min-height: 44px;
			min-width: 44px;
		}
	}
</style>
