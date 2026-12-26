<script lang="ts">
	import { inputHistory, scrubNumber } from '../../../inputHistory';
	import type { Style } from '$lib/classes/styles';
	import type { ApplyStyleControlValue, StyleControlValue } from './types';

	let {
		historyLabel = 'adjust style slider',
		style,
		id,
		unit,
		sliderMax,
		inspectorLabel,
		value,
		onChange
	}: {
		historyLabel?: string;
		style: Pick<Style, 'valueMin' | 'valueMax' | 'step'>;
		id?: string;
		unit?: string;
		sliderMax?: number;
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
		class:compact={unit !== undefined}
		style:--fill={sliderMax
			? Math.min(
					100,
					((Number(value) - (style.valueMin ?? 0)) * 100) / (sliderMax - (style.valueMin ?? 0))
				) + '%'
			: undefined}
		aria-label={inspectorLabel}
		min={style.valueMin}
		max={sliderMax ?? style.valueMax}
		{step}
		{value}
		use:inputHistory={historyLabel}
		oninput={(event) => onChange((event.target as HTMLInputElement).value)}
	/>
	<label
		class={unit !== undefined ? 'measurement' : inspectorLabel ? 'number' : 'contents'}
		dir="ltr"
		><input
			type="number"
			{id}
			aria-label={inspectorLabel}
			min={style.valueMin}
			max={style.valueMax}
			{step}
			{value}
			use:inputHistory={historyLabel}
			use:scrubNumber={step}
			oninput={(event) => onChange((event.target as HTMLInputElement).value)}
			class="w-20 cursor-ew-resize touch-pan-y"
			onblur={(event) => {
				if (unit !== undefined) event.currentTarget.value = String(value);
			}}
		/>{#if unit}{unit}{/if}
	</label>
</div>

<style>
	:global(.library) input[type='range']:not(.compact) {
		height: 24px;
		padding: 0;
		border: 0;
		background: transparent;
		cursor: ew-resize;
	}
	@media (width < 64rem), (any-pointer: coarse) {
		:global(.library) input[type='range']:not(.compact) {
			height: 36px;
		}
	}
	:global(.library) input[type='range']:not(.compact)::-webkit-slider-runnable-track {
		height: 3px;
		border-radius: 2px;
		background: var(--border-color);
	}
	:global(.library) input[type='range']:not(.compact)::-webkit-slider-thumb {
		width: 11px;
		height: 11px;
		margin-top: -4px;
		background: var(--text-secondary);
	}
	:global(.library) input[type='range']:not(.compact):is(:hover, :active)::-webkit-slider-thumb {
		background: var(--accent-primary);
	}

	input.compact {
		height: 28px;
		background: transparent;
		border: 0;
		cursor: ew-resize;
	}
	.compact::-webkit-slider-runnable-track {
		height: 4px;
		border-radius: 4px;
		background: linear-gradient(
			to right,
			var(--accent-primary) var(--fill),
			var(--border-color) var(--fill)
		);
	}
	.compact:dir(rtl)::-webkit-slider-runnable-track {
		background: linear-gradient(
			to left,
			var(--accent-primary) var(--fill),
			var(--border-color) var(--fill)
		);
	}
	input.compact::-webkit-slider-thumb {
		height: 12px;
		width: 12px;
		margin-top: -4px;
		border: 0;
		background: var(--text-primary);
	}
	.measurement:focus-within {
		border-color: var(--accent-primary);
	}
	.measurement input:focus {
		outline: none;
		box-shadow: none;
	}

	.measurement {
		display: flex;
		align-items: center;
		gap: 3px;
		border: 1px solid var(--border-color);
		border-radius: 6px;
		background: var(--bg-primary);
		font-size: 11px;
		color: var(--text-secondary);
		padding-inline: 4px;
		white-space: nowrap;
	}
	.measurement input {
		appearance: textfield;
		flex: 1;
		width: 0;
		min-width: 0;
		text-align: right;
		padding: 4px 0;
		border: none;
		background: none;
		color: var(--text-primary);
		font-size: 12px;
	}
	.measurement input::-webkit-inner-spin-button {
		appearance: none;
	}
</style>
