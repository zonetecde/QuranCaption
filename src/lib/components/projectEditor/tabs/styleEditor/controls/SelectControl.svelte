<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import type { Style } from '$lib/classes/styles';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import type { StyleControlValue } from './types';

	let {
		style,
		value,
		onChange
	}: { style: Style; value: StyleControlValue; onChange: (value: string) => Promise<void> } =
		$props();
</script>

<Select
	class="w-full"
	label={getStyleName(style.id, $LL)}
	value={String(value)}
	{onChange}
	options={(style.options ?? []).map((option) => ({
		value: String(option),
		label: [
			'line-background-3d',
			'background-timing',
			'background-overlay-mode',
			'background-overlay-fade-curve',
			'text-orientation',
			'custom-text-direction'
		].includes(style.id)
			? getStyleName(
					style.id === 'custom-text-direction' ? 'direction-' + option : String(option),
					$LL
				)
			: option === 'Minimal Quran'
				? $LL.editor.minimalQuran()
				: String(option)
	}))}
/>
