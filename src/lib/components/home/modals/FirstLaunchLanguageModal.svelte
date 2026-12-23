<script lang="ts">
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import LL, { locale, setLocale } from '$lib/i18n/i18n-svelte';
	import { languageOptions } from '$lib/i18n/languageOptions';
	import { globalState } from '$lib/runes/globalState.svelte';

	let { confirm }: { confirm: () => void } = $props();

	/** Enregistre la langue initiale.
	 * @returns {Promise<void>} Fin de la sauvegarde.
	 */
	async function confirmLanguage(): Promise<void> {
		const settings = globalState.settings;
		if (!settings) return;

		settings.persistentUiState.language = $locale;
		settings.persistentUiState.hasSelectedLanguage = true;
		await Settings.save();
		confirm();
	}
</script>

<div class="modal-wrapper" role="presentation">
	<div
		class="modal-surface w-full max-w-md max-h-[95dvh] flex flex-col"
		role="dialog"
		aria-modal="true"
		aria-labelledby="first-launch-language-title"
	>
		<ModalHeader
			icon="translate"
			title={$LL.common.language()}
			titleId="first-launch-language-title"
		/>

		<div class="flex-1 overflow-y-auto p-4">
			<div class="grid grid-cols-2 gap-3">
				{#each languageOptions as option (option.value)}
					<button
						type="button"
						class="flex min-h-28 flex-col items-center justify-center gap-2 rounded-2xl border p-4 transition-colors"
						class:border-accent-primary={$locale === option.value}
						class:bg-accent={$locale === option.value}
						class:border-color={$locale !== option.value}
						class:bg-primary={$locale !== option.value}
						aria-pressed={$locale === option.value}
						onclick={() => setLocale(option.value)}
					>
						<span class="text-4xl leading-none" aria-hidden="true">{option.flag}</span>
						<span class="text-base font-semibold text-primary">{option.label}</span>
					</button>
				{/each}
			</div>
		</div>

		<footer class="modal-footer">
			<button class="btn-accent w-full py-3 text-base" onclick={() => void confirmLanguage()}>
				{$LL.common.confirm()}
			</button>
		</footer>
	</div>
</div>
