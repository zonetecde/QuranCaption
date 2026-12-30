<script lang="ts">
	import QuranTextTags from '$lib/components/shared/QuranTextTags.svelte';
	import type { Style } from '$lib/classes/styles';
	import type { ApplyStyleControlValue, StyleControlValue } from './types';

	let field = $state<HTMLInputElement>();
	let {
		style,
		target,
		dir,
		value,
		onChange
	}: {
		style: Style;
		target?: string;
		dir?: 'auto' | 'ltr' | 'rtl';
		value: StyleControlValue;
		onChange: ApplyStyleControlValue;
	} = $props();
</script>

{#if style.id.includes('css')}
	<textarea
		value={String(value)}
		class="w-full mono"
		rows="5"
		oninput={(event) => onChange((event.target as HTMLTextAreaElement).value)}
	></textarea>
{:else}
	<input
		bind:this={field}
		{dir}
		type="text"
		value={String(value)}
		class="w-full mono"
		oninput={(event) => onChange((event.target as HTMLInputElement).value)}
	/>
	<QuranTextTags {field} format={style.id} {target} />
{/if}
