<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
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

{#each [-1, 1] as const as step (step)}
	<Item disabled={locked || !(step === -1 ? canUp : canDown)} onclick={() => move(step)}
		>{step === -1 ? $LL.common.moveItemUp() : $LL.common.moveItemDown()}</Item
	>
{/each}
<Item disabled={locked} onclick={duplicate}>{$screenLabels.duplicate()}</Item>
<Item disabled={locked} onclick={remove}>{$LL.common.delete()}</Item>
