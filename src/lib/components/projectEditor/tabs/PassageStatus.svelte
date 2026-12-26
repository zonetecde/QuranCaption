<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	let { current }: { current: boolean } = $props();
</script>

{#if current}<span
		class="text-accent-primary inline-flex"
		title={$LL.common.playhead()}
		role="img"
		aria-label={$LL.common.playhead()}><Icon name="Play" size={13} /></span
	>{/if}
