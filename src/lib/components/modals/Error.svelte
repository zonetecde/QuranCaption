<script lang="ts">
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import Dialog from '../shared/Dialog.svelte';
	import { get } from 'svelte/store';
	import LL from '$lib/i18n/i18n-svelte';
	import toast from 'svelte-5-french-toast';

	let {
		title,
		message,
		logs,
		resolve
	}: {
		title: string;
		message: string;
		logs?: string;
		resolve: () => void;
	} = $props();
</script>

<Dialog close={resolve}>
	{#snippet header()}
		<ModalHeader icon="error_outline" danger {title} titleId="dialog-heading" close={resolve} />
	{/snippet}
	<!-- Content -->
	<div class="mb-8 space-y-4">
		<p class="text-secondary leading-relaxed text-sm">{message}</p>

		{#if logs}
			<div class="relative">
				<details class="bg-accent relative border border-color rounded-lg max-h-[400px]">
					<summary
						class="px-4 py-3 text-sm font-medium text-primary cursor-pointer hover:bg-primary/10 transition-colors duration-200 h-full"
					>
						{$LL.common.showTechnicalDetails()}
					</summary>
					<div class="px-4 py-3 border-t border-color bg-primary/5">
						<pre
							class="text-xs text-thirdly font-mono whitespace-pre-wrap overflow-x-auto overflow-y-auto max-h-[300px]">{logs}</pre>
					</div>
				</details>

				<button
					class="absolute top-3 end-2 px-2 text-sm bg-primary/10 hover:bg-primary/20 rounded-2xl transition-colors duration-200 flex items-center gap-1 z-20 cursor-pointer"
					onclick={(e) => {
						e.stopPropagation();
						navigator.clipboard.writeText(logs ?? '');
						toast.success(get(LL).common.logsCopiedToClipboard());
					}}
				>
					<span class="material-icons text-[19px]">content_copy</span>
					{$LL.common.copy()}
				</button>
			</div>
		{/if}
	</div>

	<!-- Action button -->
	<div class="flex justify-end">
		<button
			class="btn-accent px-6 py-2.5 text-sm font-medium transition-all duration-200
				   shadow-lg hover:shadow-xl"
			onclick={() => {
				resolve();
			}}
		>
			{$LL.common.ok()}
		</button>
	</div>
</Dialog>
