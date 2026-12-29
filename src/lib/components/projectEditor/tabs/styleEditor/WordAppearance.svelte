<script lang="ts">
	import { desk } from '../subtitlesEditor/desk';
	import type { EffectScope } from '$lib/editor/styles/styleEffects';
	import type { StyleName } from '$lib/classes/styles';
	import { inputHistory } from '../../inputHistory';
	import { pickColor } from '../../colorPicker';
	import LL from '$lib/i18n/i18n-svelte';
	import { unsupportedNativeCss } from '$lib/render/nativeCss';
	import { wordLimits, type WordAppearance } from '$lib/core/wordAppearance';
	import type { TranslationInlineStyleFlags as Flags } from '$lib/classes/translations/Translation.svelte';
	import NumberControl from './controls/NumberControl.svelte';
	import { wordLabels as copy } from './wordLabels';
	import { progressiveReading } from '$lib/classes/styles/definitions/animations';

	let {
		look = {},
		scope,
		variant,
		flags,
		brush = false,
		change,
		edit
	}: {
		look?: WordAppearance;
		scope?: EffectScope;
		variant?: number;
		flags?: Flags;
		brush?: boolean;
		change: (patch: WordAppearance) => void;
		edit?: (patch: Partial<Flags>) => void;
	} = $props();
	const prefix = $props.id();
	const remembered = $state<Record<string, string | number>>({});
	/** @param {StyleName} key Propriété héritée de la cible. @returns {string|number|boolean|undefined} Valeur au curseur. */
	function effective(key: StyleName) {
		return scope?.styles?.getEffectiveValue(
			key,
			scope.clips[0],
			scope.project.projectEditorState.timeline.cursorPosition
		);
	}
	const line = $derived(variant === 9 && !!effective('line-background-enable'));
	const fontSize = $derived(Number(effective('font-size') ?? 60));
</script>

{#snippet number(key: keyof typeof wordLimits, fallback: number, auto: boolean | 'em' = false)}
	{#if variant !== undefined || auto}
		{@const [min, max] = wordLimits[key]}
		<div class="numeric">
			<label for="{prefix}-{key}">{$copy[key]()}</label>
			{#if auto && look[key] === undefined}
				<button
					type="button"
					class="col-span-2"
					id="{prefix}-{key}"
					onclick={() =>
						change({
							[key]: Math.max(
								min,
								Math.min(max, Math.round(auto === 'em' ? fontSize * fallback : fallback))
							)
						})}
				>
					{$desk.auto()}
					{#if variant !== undefined}
						<bdi>{auto === 'em' ? fallback + ' em' : fallback + ' px'}</bdi>
					{/if}
				</button>
			{:else}
				<NumberControl
					id={prefix + '-' + key}
					inspectorLabel={$copy[key]()}
					style={{ valueMin: min, valueMax: max, step: 1 }}
					sliderMax={max}
					unit=""
					value={look[key] ?? fallback}
					onChange={(v) => {
						if (v === '' || !Number.isFinite(Number(v))) return;
						change({ [key]: Math.max(min, Math.min(max, Number(v))) });
					}}
				/>
				{#if auto}
					<button type="button" class="col-start-3" onclick={() => change({ [key]: undefined })}
						>{$desk.auto()}</button
					>
				{/if}
			{/if}
		</div>
	{:else}
		<div class="field">
			{#if brush && (key === 'size' || key === 'opacity')}
				<input
					type="checkbox"
					checked={look[key] !== undefined}
					aria-label={$copy[key]()}
					onchange={(e) => {
						if (look[key] !== undefined) remembered[key] = look[key];
						change({ [key]: e.currentTarget.checked ? (remembered[key] ?? fallback) : undefined });
					}}
				/>
			{/if}<label class="grow"
				><span>{$copy[key]()}</span><input
					type="number"
					min={wordLimits[key][0]}
					max={wordLimits[key][1]}
					value={look[key] ?? (brush ? remembered[key] : undefined) ?? fallback}
					onchange={(e) => {
						const input = e.currentTarget;
						const [min, max] = wordLimits[key];
						const value = Number.isFinite(input.valueAsNumber)
							? Math.max(min, Math.min(max, input.valueAsNumber))
							: fallback;
						input.value = String(value);
						change({ [key]: value });
					}}
				/></label
			>
		</div>
	{/if}
{/snippet}
{#snippet toggle(
	key: 'keep' | 'instant' | 'verse' | 'applyToVerseNumber' | 'tint' | 'tail',
	fallback = false
)}
	<label
		><input
			type="checkbox"
			checked={look[key] ?? fallback}
			onchange={(e) => change({ [key]: e.currentTarget.checked })}
		/>{$copy[key]()}</label
	>
{/snippet}
{#snippet swatch(
	key:
		| 'outlineColor'
		| 'backgroundColor'
		| 'shadowColor'
		| 'underlineColor'
		| 'color'
		| 'glow'
		| 'unreadColor',
	fallback: string
)}
	{@const label =
		key === 'color' && variant === progressiveReading.variant ? $copy.readColor() : $copy[key]()}
	{@const direct = flags && (key === 'color' || key === 'glow')}
	{@const value = direct ? flags?.[key as 'color' | 'glow'] : look[key as keyof WordAppearance]}
	<div class="field">
		<label class="grow">
			{#if flags}<input
					type="checkbox"
					checked={!!value}
					onchange={(e) => {
						if (brush && value) remembered[key] = String(value);
						const next = e.currentTarget.checked
							? (brush && remembered[key]) || fallback
							: undefined;
						if (direct) edit?.({ [key]: next ?? null });
						else change({ [key]: next });
					}}
				/>{/if}
			{label}</label
		>
		<input
			aria-label={label}
			type="color"
			use:pickColor={(color) => {
				if (brush) return;
				if (direct) edit?.({ [key]: color });
				else change({ [key]: color });
			}}
			value={String(value || (brush && remembered[key]) || fallback)}
			use:inputHistory={'edit word color'}
			onchange={(e) => {
				if (!brush) return;
				if (direct) edit?.({ [key]: e.currentTarget.value });
				else change({ [key]: e.currentTarget.value });
			}}
		/>
	</div>
{/snippet}

<div class="word-fields">
	{#if flags}
		<div class="flex gap-1">
			{#each ['bold', 'italic', 'underline', 'lineBreak'] as key, i}
				{@const name = key as 'bold' | 'italic' | 'underline' | 'lineBreak'}
				<button
					type="button"
					class="material-icons grow"
					title={$copy[name]()}
					aria-label={$copy[name]()}
					aria-pressed={!!flags[name]}
					onclick={() => edit?.({ [name]: !flags?.[name] })}
					>{['format_bold', 'format_italic', 'format_underlined', 'keyboard_return'][i]}</button
				>
			{/each}
		</div>
		{@render swatch('color', '#ff5252')}
		{@render number('size', 100)}
		{@render number('opacity', 100)}
		{#if flags.underline}
			{@render swatch('underlineColor', '#ffffff')}
			{@render number('thickness', 3)}
			{@render number('offset', 18, true)}
		{/if}
		<hr />
		{@render swatch('outlineColor', '#10151f')}
		{#if look.outlineColor}
			{@render number('outlineWidth', 2)}
			{@render number('outlineOpacity', 100)}
		{/if}
		<hr />
		{@render swatch('backgroundColor', '#1a5677')}
		{#if look.backgroundColor}
			{@render number('backgroundOpacity', 65)}
			{@render number('paddingX', 4)}
			{@render number('paddingY', 2)}
			{@render number('radius', 5)}
		{/if}
		<hr />
		{@render swatch('glow', '#ffcc66')}
		{#if flags.glow}
			{@render number('glowRadius', 12)}
			{@render number('glowIntensity', 100)}
		{/if}
		<hr />
		{@render swatch('shadowColor', '#000000')}
		{#if look.shadowColor}
			{@render number('shadowOpacity', 75)}
			{@render number('shadowBlur', 4)}
			{@render number('shadowX', 2)}
			{@render number('shadowY', 3)}
		{/if}
	{:else if variant !== undefined}
		{#if variant === progressiveReading.variant}
			{@render swatch('unreadColor', progressiveReading.unreadColor)}
			{@render swatch('color', progressiveReading.color)}
		{:else if [0, 1, 2, 3, 7, 8, 9].includes(variant)}
			{@render swatch('color', String(effective('wbw-color') ?? '#facc15'))}
		{/if}
		{#if [0, 1, 2, 3, 8, 9, 10, 13].includes(variant) || (variant === 7 && look.tint)}
			{@render number(
				'opacity',
				variant === 3 ? 50 : variant === 8 ? 55 : variant === 10 ? 35 : 100
			)}
		{/if}
		{#if variant === 2}
			{@render toggle('instant')}
			{@render number('thickness', 3)}
			{@render number('offset', 0.46, 'em')}
		{:else if variant === 3 || variant === 8 || variant === 9}
			{#if variant === 3}
				{@render number('paddingX', 0.12, 'em')}
				{@render number('paddingY', 0.1, 'em')}
				{@render number('radius', 0.2, 'em')}
			{:else}
				{@render number('paddingX', 6)}
				{#if variant === 9}
					{@render number(
						'thickness',
						line ? Number(effective('line-background-height')) : 12,
						true
					)}
				{:else}
					{@render number('paddingY', 2)}
				{/if}
				{@render number('radius', 6)}
			{/if}
			{@render number(
				'offset',
				variant === 9 ? (line ? Number(effective('line-background-position')) : 15) : 0,
				variant === 9
			)}
		{:else if variant === 4}{@render number('lift', 15)}
		{:else if variant === 5}{@render number('size', 112)}
		{:else if variant === 6}{@render toggle('verse')}
		{:else if variant === 7}
			{@render toggle('tint', false)}
			{@render number('glowRadius', 22)}
			{@render number('glowIntensity', 100)}
		{:else if variant === 11}
			<p class="text-secondary">{$copy.manual()}</p>
		{:else if variant === 12}
			{@const ignoredCss = unsupportedNativeCss('wbw-current-word-custom-css', look.css ?? '')}
			<label class="flex-col items-start!" data-field="css"
				>{$copy.css()}
				<textarea
					rows="4"
					class="bg-secondary w-full p-2 rounded-md font-mono"
					value={look.css ?? 'color: #ffd17a'}
					onchange={(e) => change({ css: e.currentTarget.value })}
				></textarea>

				{#if ignoredCss.length}<span class="text-amber-400"
						>{$LL.style.unsupportedCss()} {ignoredCss.join(', ')}</span
					>{/if}
			</label>
		{/if}
		{#if variant !== 6 && variant !== 13}{@render toggle('applyToVerseNumber')}{/if}
		{#if [2, 7, 8, 9, 10, 11, 12].includes(variant)}{@render toggle('keep', variant === 11)}{/if}
		{#if ![1, 3, 6, 7, 13, progressiveReading.variant].includes(variant) && !(look.keep ?? variant === 11)}{@render toggle(
				'tail'
			)}{/if}
	{/if}
</div>

<style>
	.word-fields {
		display: grid;
		gap: 6px;
		padding: 0.5rem 0;
		font-size: 13px;
		color: var(--text-primary);
	}
	.numeric {
		display: grid;
		grid-template-columns: minmax(0, 39%) minmax(0, 1fr) 80px;
		align-items: center;
		gap: 7px;
		font-size: 12px;
		color: var(--text-secondary);
		overflow-wrap: anywhere;
	}
	.field,
	label {
		display: flex;
		align-items: center;
		gap: 9px;
		min-height: 32px;
	}
	label span {
		flex: 1;
	}
	input[type='number'],
	button {
		background: var(--bg-secondary);
		border: 1px solid var(--border-color);
		border-radius: 6px;
		padding: 5px 8px;
	}
	input[type='number'] {
		width: 5.25rem;
		font-variant-numeric: tabular-nums;
	}
	input[type='color'] {
		height: 25px;
		width: 42px;
		border-radius: 6px;
		cursor: pointer;
	}
	input[type='checkbox'] {
		accent-color: var(--accent-primary);
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		border-color: currentColor;
	}
	hr {
		border-color: var(--border-color);
		opacity: 0.65;
	}
</style>
