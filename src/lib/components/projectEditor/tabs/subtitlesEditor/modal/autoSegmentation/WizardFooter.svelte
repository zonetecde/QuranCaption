<script lang="ts">
	import { getSharedWizard } from './sharedWizard';
	import LL from '$lib/i18n/i18n-svelte';

	let {
		onClose,
		onOpenVerseRangeCrop
	}: {
		onClose: () => void;
		onOpenVerseRangeCrop: () => Promise<void>;
	} = $props();
	const wizard = getSharedWizard();
	const isLastStep = $derived(() => wizard.currentStep >= wizard.maxStep);
</script>

<footer class="shrink-0 border-t border-color bg-primary p-2 lg:px-6 lg:py-4">
	<div class="flex items-center justify-between gap-4">
		<p class="max-lg:hidden text-xs text-thirdly">{wizard.helperText()}</p>
		<div class="flex items-center gap-2 max-lg:w-full max-lg:flex-wrap max-lg:justify-end">
			{#if wizard.result?.status === 'completed'}
				<button
					type="button"
					class="btn inline-flex items-center gap-1.5 px-4 py-2 text-sm"
					onclick={() => void onOpenVerseRangeCrop()}
				>
					<span class="material-icons text-base leading-none">crop</span>
					{$LL.tools.selectAyahRange()}
				</button>
				<button class="btn-accent px-4 py-2 text-sm" onclick={onClose}>{$LL.common.finish()}</button
				>
			{:else}
				<button class="btn px-4 py-2 text-sm max-lg:hidden" onclick={onClose}>{$LL.common.close()}</button>
				<button
					type="button"
					class="btn inline-flex items-center px-4 py-2 text-sm"
					aria-label={$LL.common.back()}
					onclick={wizard.goBack}
					disabled={wizard.currentStep === 0 || wizard.isRunning}
				>
					<span class="material-icons rtl-mirror text-base leading-none">arrow_back</span>
				</button>
				{#if isLastStep()}
					<button
						type="button"
						class="btn-accent inline-flex items-center gap-1.5 px-4 py-2 text-sm disabled:opacity-50"
						onclick={() => void wizard.startSegmentation()}
						disabled={!wizard.canStart() || wizard.isRunning}
					>
						<span class="material-icons text-base leading-none">play_arrow</span>
						{$LL.editor.startSegmentation()}
					</button>
				{:else}
					<button
						type="button"
						class="btn-accent inline-flex items-center gap-1.5 px-4 py-2 text-sm"
						onclick={wizard.goNext}
						disabled={!wizard.canGoNext() || wizard.isRunning}
					>
						{$LL.common.next()}
						<span class="material-icons rtl-mirror text-base leading-none">arrow_forward</span>
					</button>
				{/if}
			{/if}
		</div>
	</div>
</footer>
