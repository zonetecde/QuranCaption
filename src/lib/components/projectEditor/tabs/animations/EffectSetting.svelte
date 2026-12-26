<script lang="ts">
	import type { Keyframe } from '$lib/core/keyframes';
	import NumberControl from '../styleEditor/controls/NumberControl.svelte';
	import KeyframeMenu from '../styleEditor/KeyframeMenu.svelte';
	import { screenLabels as labels } from './animationUi.svelte';
	let {
		field,
		name,
		value,
		unit,
		max,
		factor = 1,
		keys,
		time,
		change,
		reset,
		toggle,
		historyLabel
	}: {
		field?: string;
		name: string;
		value: number;
		unit: string;
		max: number;
		factor?: number;
		keys?: Keyframe<number>[];
		time: number;
		change: (n: number) => void;
		reset: () => void;
		toggle: (n?: number) => void;
		historyLabel: string;
	} = $props();
	let menu = $state<ReturnType<typeof KeyframeMenu>>();
	const keyed = $derived(!!keys?.some((k) => k.time === time));
</script>

<div class="setting" data-screen-field={field}>
	<div class="flex items-center gap-1">
		<span class="grow">{name}</span>
		{#if keys}
			<button
				type="button"
				aria-label={$labels.key() + ' ' + name}
				title={$labels.key()}
				oncontextmenu={(event) => {
					if (keys) menu?.show(event, [keys]);
				}}
				aria-pressed={keyed}
				onclick={() => toggle(keyed ? undefined : value)}>{keyed ? '◆' : '◇'}</button
			>
			<KeyframeMenu bind:this={menu} />
		{/if}
		<button
			type="button"
			class="material-icons-outlined reset"
			title={$labels.reset() + ' ' + name}
			aria-label={$labels.reset() + ' ' + name}
			onclick={reset}>restart_alt</button
		>
	</div>
	<div class="numeric">
		<NumberControl
			{historyLabel}
			inspectorLabel={name}
			style={{ valueMin: 0, valueMax: max / factor, step: 1 / factor }}
			sliderMax={max / factor}
			{unit}
			value={value / factor}
			onChange={(v) => {
				if (v !== '' && Number.isFinite(Number(v)))
					change(Math.min(max, Math.max(0, Math.round(Number(v) * factor))));
			}}
		/>
	</div>
</div>

<style>
	.setting {
		margin-block: 9px;
	}
	.numeric {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 76px;
		align-items: center;
		gap: 12px;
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
	button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	@media (any-pointer: coarse) {
		button {
			min-width: 44px;
			min-height: 44px;
		}
	}
</style>
