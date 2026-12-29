<script lang="ts">
	import type { Snippet } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';

	let {
		children,
		message,
		retry,
		alternative,
		details
	}: {
		children: Snippet;
		message?: string;
		retry?: () => void;
		alternative?: string;
		details?: Snippet;
	} = $props();
</script>

<article>
	<div
		class="space-y-3 border border-color bg-primary p-4 {message
			? 'rounded-t-xl border-b-0'
			: 'rounded-xl'}"
	>
		{@render children()}
	</div>
	{#if message}
		<div
			role="alert"
			class="space-y-3 rounded-b-xl border border-t-0 border-red-500/30 bg-red-500/10 p-4 text-sm text-primary"
		>
			<p>{message}</p>
			{#if retry}
				<button type="button" class="btn-accent w-full px-3 py-2" onclick={retry}>
					{$LL.common.retry()}{#if alternative}{' '}<bdi>{alternative}</bdi>{/if}
				</button>
			{/if}
			{@render details?.()}
		</div>
	{/if}
</article>
