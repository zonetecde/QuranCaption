<script lang="ts">
	import { onDestroy } from 'svelte';
	import type { Style } from '$lib/classes/VideoStyle.svelte';
	import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
	import type { ApplyStyleControlValue, StyleControlValue } from './types';

	let adjusting = false;

	/** Groupe les valeurs intermédiaires du curseur. @returns {void} */
	function startAdjustment(): void {
		if (adjusting) return;
		adjusting = true;
		ProjectHistoryManager.begin('adjust style slider');
	}

	/** Termine une seule transaction, même si Android annule le geste. @returns {void} */
	function finishAdjustment(): void {
		if (!adjusting) return;
		adjusting = false;
		ProjectHistoryManager.commit();
	}

	let {
		style,
		value,
		onChange
	}: { style: Style; value: StyleControlValue; onChange: ApplyStyleControlValue } = $props();
	onDestroy(finishAdjustment);
</script>

<div class="flex items-center gap-x-2">
	<input
		class="w-full min-w-0 accent-accent max-lg:h-10 [@media(any-pointer:coarse)]:h-10"
		type="range"
		min={style.valueMin}
		max={style.valueMax}
		step={style.step || 1}
		{value}
		onpointerdown={startAdjustment}
		onpointerup={finishAdjustment}
		onpointercancel={finishAdjustment}
		onlostpointercapture={finishAdjustment}
		onblur={finishAdjustment}
		oninput={(event) => onChange((event.target as HTMLInputElement).value)}
	/>
	<input
		type="number"
		min={style.valueMin}
		max={style.valueMax}
		step={style.step || 1}
		{value}
		oninput={(event) => onChange((event.target as HTMLInputElement).value)}
		class="w-20"
	/>
</div>
