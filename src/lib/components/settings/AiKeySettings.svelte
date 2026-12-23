<script lang="ts">
	import Settings from '$lib/classes/settings/Settings.svelte';
	import OpenAISettingsFields from '$lib/components/ai/OpenAISettingsFields.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	function persistSettings(): void {
		void Settings.save();
	}
</script>

<div class="space-y-5">
	<div>
		<p class="mt-1 text-sm text-thirdly">
			{$LL.common.aiKeyDescription()}
		</p>
	</div>

	<div class="text-sm">
		<OpenAISettingsFields
			showAdvancedTrimToggle={true}
			onSettingsChanged={persistSettings}
			onBatchSettingsChanged={persistSettings}
			onCandidatesChanged={persistSettings}
		/>
	</div>
</div>
