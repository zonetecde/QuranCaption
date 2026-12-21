<script lang="ts">
	import LL, { setLocale, locale } from '$lib/i18n/i18n-svelte';
	import { languageOptions } from '$lib/i18n/languageOptions';
	import type { Locales } from '$lib/i18n/i18n-types';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';

	const id = $props.id();
	/**
	 * Applies and persists the selected application language.
	 * @param {Locales} lang Selected application locale.
	 * @returns {void}
	 */
	function switchLanguage(lang: Locales): void {
		setLocale(lang);
		if (globalState.settings) {
			globalState.settings.persistentUiState.language = lang;
			Settings.save();
		}
	}
</script>

<div class="flex flex-col gap-1.5">
	<label for={id} class="text-xs text-thirdly">{$LL.common.language()}</label>
	<div class="relative">
		<select
			{id}
			aria-label={$LL.common.language()}
			class="w-full appearance-none rounded-lg border border-color bg-secondary px-3 py-2 pe-8 text-sm text-primary"
			value={$locale}
			onchange={(e) => switchLanguage((e.target as HTMLSelectElement).value as Locales)}
		>
			{#each languageOptions as option (option.value)}
				<option class="bg-primary text-primary" value={option.value}>{option.label}</option>
			{/each}
		</select>
		<span
			class="material-icons pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-[18px]! text-thirdly"
		>
			expand_more
		</span>
	</div>
</div>
