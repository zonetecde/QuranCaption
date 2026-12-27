<script lang="ts">
	import Select from './Select.svelte';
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

	<Select
		{id}
		label={$LL.common.language()}
		class="w-full"
		value={$locale}
		onChange={switchLanguage}
		options={languageOptions}
	/>
</div>
