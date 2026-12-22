<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import Icon from './Icon.svelte';
	let {
		onclick,
		disabled = false,
		label = $LL.common.close()
	}: { onclick: () => void; disabled?: boolean; label?: string } = $props();
</script>

<button
	type="button"
	class="icon-button shrink-0"
	aria-label={label}
	title={label}
	{disabled}
	{onclick}><Icon name="X" size={16} /></button
>
