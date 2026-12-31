<script lang="ts">
	import ParameterControl from './ParameterControl.svelte';
	import { effectKeys, effectKeyPatch, sampleCurve, type EffectTracks } from '$lib/core/keyframes';
	import { screenLabels as labels } from './animationUi.svelte';
	let {
		field,
		model,
		commit,
		initial,
		name,
		value,
		unit,
		max,
		factor = 1,
		seek,
		limit,
		time,
		change,
		historyLabel
	}: {
		field: string;
		model: EffectTracks;
		commit: (patch: Partial<EffectTracks>) => void;
		initial: number;
		name: string;
		value: number;
		unit: string;
		max: number;
		factor?: number;

		seek: (time: number) => void;
		limit: number;
		time: number;
		change: (n: number) => void;

		historyLabel: string;
	} = $props();
	const keys = $derived(effectKeys(model, field));
	const changed = $derived(Math.round(sampleCurve(keys ?? [], time, value)) !== initial);
</script>

<div class="setting" data-screen-field={field}>
	<div class="flex items-center gap-1">
		<span class="grow">{name}</span>
		{#if changed}<button
				type="button"
				class="material-icons-outlined reset"
				title={$labels.reset() + ' ' + name}
				aria-label={$labels.reset() + ' ' + name}
				onclick={() =>
					keys?.length ? commit(effectKeyPatch(model, field, time, initial)) : change(initial)}
				>restart_alt</button
			>{/if}
	</div>
	<ParameterControl
		{model}
		{field}
		{name}
		{value}
		{change}
		{commit}
		{factor}
		max={max / factor}
		step={1 / factor}
		{historyLabel}
		{unit}
		{time}
		{seek}
		{limit}
	/>
</div>

<style>
	.setting {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.8fr);
		align-items: center;
		gap: 10px;
		min-height: 42px;
		font-size: 13px;
		overflow-wrap: anywhere;
	}
	button {
		font-size: 16px;
		min-width: 28px;
		min-height: 28px;
		border-radius: 4px;
		cursor: pointer;
	}
	button:enabled:hover {
		background: var(--bg-accent);
	}
	@container (width<350px) {
		.setting {
			grid-template-columns: 1fr;
			gap: 2px;
			margin-block: 9px;
		}
	}
	@media (any-pointer: coarse) {
		.setting {
			min-height: 46px;
		}
		button {
			min-width: 32px;
			min-height: 44px;
		}
	}
</style>
