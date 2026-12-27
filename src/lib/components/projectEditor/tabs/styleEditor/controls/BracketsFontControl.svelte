<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import type { Style } from '$lib/classes/styles';
	import type { ApplyStyleControlValue, StyleControlValue } from './types';

	let {
		style,
		value,
		onChange
	}: { style: Style; value: StyleControlValue; onChange: ApplyStyleControlValue } = $props();
</script>

<Select
	class="w-full"
	fontFamily="'QPC2BSML', serif"
	value={String(value)}
	{onChange}
	options={(style.options ?? []).map((option) => ({
		value: String(option),
		label: String(option)
	}))}
/>
