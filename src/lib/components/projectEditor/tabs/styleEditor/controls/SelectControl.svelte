<script lang="ts">
	import type { Style } from '$lib/classes/styles';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { get } from 'svelte/store';
	import type { StyleControlValue } from './types';

	let {
		style,
		value,
		onChange
	}: { style: Style; value: StyleControlValue; onChange: (value: string) => Promise<void> } =
		$props();
</script>

<select
	class="w-full"
	value={String(value)}
	onchange={async (event) => {
		const select = event.currentTarget;
		const choice = select.value;
		await onChange(choice);
		// Réafficher la valeur effective si le chargement a échoué ou a été annulé.
		if (select.value === choice) select.value = String(value);
	}}
>
	{#each style.options || [] as option (`${option}`)}
		<option value={option}>
			{[
				'line-background-3d',
				'background-timing',
				'background-overlay-mode',
				'background-overlay-fade-curve',
				'text-orientation'
			].includes(style.id)
				? getStyleName(String(option), get(LL))
				: option === 'Minimal Quran'
					? $LL.editor.minimalQuran()
					: option}
		</option>
	{/each}
</select>
