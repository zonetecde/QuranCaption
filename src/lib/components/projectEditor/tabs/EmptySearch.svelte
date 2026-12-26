<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';

	let {
		message,
		clear,
		filters = false
	}: { message?: string; filters?: boolean; clear: () => void } = $props();
</script>

<div
	role="status"
	class="flex min-h-32 flex-col items-center justify-center gap-2 border-b border-color bg-accent/45 p-4 text-center text-[0.8rem] text-secondary"
>
	<span class="material-icons-outlined text-[17px]!" aria-hidden="true">search_off</span>
	<span>{message ?? $LL.editor.noStockMediaResults()}</span>
	<button
		type="button"
		class="btn max-lg:min-h-[34px] flex items-center justify-center rounded-[4px]! mt-2 px-3 py-1.5 text-xs"
		onclick={clear}
	>
		{filters ? $LL.common.clearFilters() : $LL.editor.clearSearch()}
	</button>
</div>
