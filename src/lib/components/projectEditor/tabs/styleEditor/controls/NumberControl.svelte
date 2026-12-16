<script lang="ts">
	import { inputHistory, scrubNumber } from '../../../inputHistory';
	import type { Style } from '$lib/classes/styles';
	import type { ApplyStyleControlValue, StyleControlValue } from './types';

	let {
		style,
		inspectorLabel,
		value,
		onChange
	}: {
		style: Style;
		inspectorLabel?: string;
		value: StyleControlValue;
		onChange: ApplyStyleControlValue;
	} = $props();
	const step = $derived(style.step || 1);
</script>

<div class={inspectorLabel ? 'contents' : 'flex items-center gap-x-2'}>
	<input
		class="w-full min-w-0 accent-accent max-lg:h-10 [@media(any-pointer:coarse)]:h-10"
		type="range"
		aria-label={inspectorLabel}
		min={style.valueMin}
		max={style.valueMax}
		{step}
		{value}
		use:inputHistory={'adjust style slider'}
		oninput={(event) => onChange((event.target as HTMLInputElement).value)}
	/>
	<label class={inspectorLabel ? 'number' : 'contents'} dir="ltr"
		><input
			type="number"
			aria-label={inspectorLabel}
			min={style.valueMin}
			max={style.valueMax}
			{step}
			{value}
			use:inputHistory={'adjust style slider'}
			use:scrubNumber={step}
			oninput={(event) => onChange((event.target as HTMLInputElement).value)}
			class="w-20 cursor-ew-resize touch-pan-y"
		/>
	</label>
</div>
