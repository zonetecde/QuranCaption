<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';

	let { onClose }: { onClose: () => void } = $props();
</script>

<header class="border-b border-color bg-gradient-to-r from-accent to-bg-accent p-2 lg:px-6 lg:py-4 shrink-0">
	<div class="flex items-center justify-between">
		<div class="flex items-center gap-3">
			<div class="flex h-10 w-10 items-center justify-center rounded-full bg-accent-primary">
				<span class="material-icons text-black">auto_awesome</span>
			</div>
			<div>
				<h2 class="text-base lg:text-xl font-semibold text-primary">{$LL.editor.aiSegmentationHeading()}</h2>
				<p class="max-lg:hidden text-sm text-tertiary">
					{$LL.editor.autoSegmentAudio()}
				</p>
			</div>
		</div>

		<button
			type="button"
			aria-label={$LL.common.close()}
			class="flex shrink-0 h-10 w-10 items-center justify-center rounded-full text-secondary transition-colors hover:bg-[rgba(255,255,255,0.1)] hover:text-primary"
			onclick={onClose}
		>
			<span class="material-icons">close</span>
		</button>
	</div>
</header>
