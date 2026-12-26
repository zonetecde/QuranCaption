<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';

	let {
		query = $bindable(),
		label,
		library = false,
		oninput,
		onkeydown
	}: {
		query: string;
		label: string;
		library?: boolean;
		oninput?: () => void;
		onkeydown?: (event: KeyboardEvent) => void;
	} = $props();
</script>

<div class="relative min-w-0 flex-1">
	<span
		class="material-icons-outlined absolute top-1/2 start-2.5 -translate-y-1/2 text-[17px]! text-secondary"
		aria-hidden="true">search</span
	>
	<input
		type={library ? 'search' : 'text'}
		{oninput}
		role="searchbox"
		placeholder={label}
		aria-label={label}
		class="h-9 w-full rounded-lg border border-color bg-primary py-1.5 pe-8 ps-9! text-[13px] focus:ring-1 focus:ring-white/20"
		bind:value={query}
		onkeydown={(event) => {
			if (event.isComposing) return;
			if (event.key === 'Escape' && query) {
				event.preventDefault();
				event.stopPropagation();
				query = '';
				return;
			}
			onkeydown?.(event);
		}}
	/>
	{#if query}
		<button
			type="button"
			title={$LL.editor.clearSearch()}
			aria-label={$LL.editor.clearSearch()}
			onclick={(event) => {
				query = '';
				event.currentTarget.parentElement?.querySelector('input')?.focus();
			}}
			class="absolute top-1/2 end-2 flex size-6 max-lg:size-[34px] -translate-y-1/2 items-center justify-center rounded text-secondary hover:text-primary"
		>
			<span class="material-icons-outlined text-[17px]!">close</span>
		</button>
	{/if}
</div>
