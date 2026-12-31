<script lang="ts">
	import { effectKeys, effectKeyPatch, sampleCurve, type EffectTracks } from '$lib/core/keyframes';
	import { globalState } from '$lib/runes/globalState.svelte';
	import NumberControl from '../styleEditor/controls/NumberControl.svelte';
	import KeyframeControls from '../styleEditor/KeyframeControls.svelte';
	import { screenLabels as labels } from './animationUi.svelte';
	let {
		model,
		field,
		commit,
		change,
		name,
		value,
		min = 0,
		max,
		step = 1,
		sliderMax = max,
		unit,
		factor = 1,
		id,
		historyLabel,
		time = undefined,
		seek,
		limit = Infinity,
		animate = true
	}: {
		model: EffectTracks;
		field: string;
		commit: (patch: Partial<EffectTracks>) => void;
		change: (value: number) => void;
		name: string;
		value: number;
		min?: number;
		max: number;
		step?: number;
		sliderMax?: number;
		unit: string;
		factor?: number;
		id?: string;
		historyLabel?: string;
		time?: number;
		seek?: (ms: number) => void;
		limit?: number;
		animate?: boolean;
	} = $props();
	const timeline = $derived(globalState.currentProject!.projectEditorState.timeline);
	const ms = $derived(time ?? timeline.cursorPosition);
	const keys = $derived(animate ? effectKeys(model, field) : undefined);
	const current = $derived(keys?.length ? sampleCurve(keys, ms, value) : value);
	const previous = $derived(keys?.findLast((k) => k.time < ms && k.time < limit));
	const next = $derived(keys?.find((k) => k.time > ms && k.time < limit));
	const keyed = $derived(!!keys?.some((k) => k.time === ms));
	/** @param {number} target Position de la clé en millisecondes. @returns {void} */
	function jump(target: number): void {
		if (seek) seek(target);
		else timeline.cursorPosition = timeline.movePreviewTo = target;
	}
</script>

<div class="flex items-center gap-1 min-w-0" data-parameter={field}>
	<div class="numeric flex-1 min-w-0">
		<NumberControl
			{id}
			{historyLabel}
			inspectorLabel={name}
			style={{ valueMin: min, valueMax: max, step }}
			{sliderMax}
			{unit}
			value={Number(
				(current / factor).toFixed(keys?.length ? (step < 1 ? Math.ceil(-Math.log10(step)) : 0) : 8)
			)}
			onChange={(v) => {
				if (v === '' || !Number.isFinite(Number(v))) return;
				const n = Number(
					(Math.min(max, Math.max(min, Math.round(Number(v) / step) * step)) * factor).toFixed(8)
				);
				if (keys?.length) commit(effectKeyPatch(model, field, ms, n));
				else change(n);
			}}
		/>
	</div>
	{#if keys}
		<KeyframeControls
			active={keyed}
			curves={[keys]}
			onEasing={(mode) => {
				if (!keys?.length) return;
				const first = keys[0];
				const patch = effectKeyPatch(model, field, first.time, first.value);
				const curve = patch.keys ?? patch.parameters?.[field];
				if (curve) {
					if (mode === 'linear') delete curve[0].easing;
					else curve[0].easing = mode;
					commit(patch);
				}
			}}
			label={$labels.key() + ' ' + name}
			hasPrevious={!!previous}
			hasNext={!!next}
			onPrevious={() => previous && jump(previous.time)}
			onNext={() => next && jump(next.time)}
			onToggle={() => commit(effectKeyPatch(model, field, ms, keyed ? undefined : current))}
		/>
	{/if}
</div>

<style>
	.numeric {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 67px;
		align-items: center;
		gap: 10px;
	}
</style>
