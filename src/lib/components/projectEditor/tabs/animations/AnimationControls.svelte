<script lang="ts">
	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import type { Animation } from '$lib/classes/styles/definitions/animations';
	import { applyAnimation, defaultAnimation } from '$lib/editor/styles/animations';
	import type { EffectScope } from '$lib/editor/styles/styleEffects';
	import { animationLabels as labels } from './animationLabels';
	import { getWordByWordHintTarget } from '../styleEditor/styleDependencies';
	import MarkMissingWbwTimestamps from '../subtitlesEditor/MarkMissingWbwTimestamps.svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	let {
		scope,
		family,
		animation: a,
		quick = false
	}: { scope: EffectScope; family: number; animation: Animation; quick?: boolean } = $props();
	const prefix = $props.id();
	const edge = $derived(family < 2);
	const ayah = $derived(!!scope.styles && scope.project.kind === 'recitation');
	const sync = $derived(a.sync ?? (edge ? 'fixed' : 'clip'));
	const easing = $derived(a.easing ?? (edge ? 'easeOut' : 'linear'));
	const unit = $derived(a.unit ?? 'block');
	const hint = $derived(sync === 'word' ? getWordByWordHintTarget(scope) : null);
	const timedOnly = $derived(defaultAnimation(family, a.variant).sync === 'word');
	const strength = $derived.by(() => {
		switch (family) {
			case 0:
			case 1:
				return !([0, 26, 31].includes(a.variant) || (a.variant >= 14 && a.variant <= 23));
			case 3:
				return false;
			case 5:
				return a.variant >= 3;
			case 6:
				return [4, 5].includes(a.variant);
			case 7:
				return [2, 3, 4, 6].includes(a.variant);
			case 11:
				return [4, 5, 7].includes(a.variant);
			default:
				return true;
		}
	});
	const directional = $derived(
		[
			[2, 10],
			[3, 5],
			[4, 3],
			[5, 2, 4, 5],
			[7, 0, 2],
			[9, 4, 6],
			[10, 3]
		].some(([slot, ...variants]) => family === slot && variants.includes(a.variant))
	);
	const reversible = $derived(
		!edge ||
			unit !== 'block' ||
			(a.variant >= 1 && a.variant <= 7) ||
			[11, 12, 16, 17, 21, 22, 27, 28, 29, 31].includes(a.variant)
	);
	const pivot = $derived(
		edge
			? (a.variant >= 8 && a.variant <= 15) || a.variant === 28
			: family === 2 && ![1, 2, 3, 6, 8, 10].includes(a.variant)
	);
	const origin = $derived(a.origin ?? [edge && a.variant === 11 ? 0 : 0.5, 0.5]);
	/** @param {Partial<Animation>} patch Fields edited in this panel. @returns {void} */
	function change(patch: Partial<Animation>): void {
		applyAnimation(scope, family, { ...a, ...patch });
	}
</script>

{#snippet caption(key: string, label: string, help: string)}
	<span class="flex items-center gap-1 min-w-0">
		<label for="{prefix}-{key}">{label}</label>
		<StyleInfo description={help} />
	</span>
{/snippet}

{#snippet number(
	label: string,
	help: string,
	key: 'duration' | 'delay' | 'repeat' | 'intensity' | 'stagger',
	value: number,
	min: number,
	max: number,
	step: number
)}
	<div class="field">
		{@render caption(key, label, help)}
		<input
			id="{prefix}-{key}"
			type="number"
			{min}
			{max}
			{step}
			{value}
			onchange={(e) => {
				const n = e.currentTarget.valueAsNumber;
				if (Number.isFinite(n))
					change({ [key]: Math.min(max, Math.max(min, key === 'repeat' ? Math.round(n) : n)) });
				else e.currentTarget.value = String(value);
			}}
		/>
	</div>
{/snippet}
<div class="controls">
	<div class="field">
		{@render caption('sync', $labels.sync(), $labels.syncHelp())}
		<select
			id="{prefix}-sync"
			value={sync}
			disabled={timedOnly}
			onchange={(e) =>
				change({
					sync: e.currentTarget.value as Animation['sync'],
					wholeAyah: undefined,
					delay: e.currentTarget.value === 'word' ? 0 : a.delay,
					repeat: e.currentTarget.value === 'word' ? 1 : a.repeat
				})}
		>
			<option value="fixed">{$labels.fixed()}</option>
			<option value="clip">{$labels.clip()}</option>
			{#if ayah}<option value="ayah">{$labels.ayah()}</option>{/if}
			{#if scope.styles}<option value="word">{$labels.word()}</option>{/if}
		</select>
	</div>
	{#if hint}
		<div class="rounded-md p-2 bg-primary text-xs">
			{#if hint === 'translation'}
				<p>{$LL.style.translationWbwMissingMappingInfo()}</p>
				<button
					type="button"
					class="text-accent"
					onclick={() =>
						(scope.project.projectEditorState.currentTab = ProjectEditorTabs.Translations)}
					>{$LL.status.translations()} ↗</button
				>
			{:else}
				<p>{$labels.missing()}</p>
				{#if ayah}<MarkMissingWbwTimestamps />{:else}<button
						type="button"
						class="text-accent"
						onclick={() =>
							(scope.project.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor)}
						>{$LL.status.subtitlesEditor()} ↗</button
					>{/if}
			{/if}
		</div>
	{/if}
	{#if sync === 'fixed' || a.repeat === 0}
		{@render number(
			$labels.duration(),
			$labels.durationHelp(),
			'duration',
			a.duration ?? 500,
			1,
			3600000,
			1
		)}
	{/if}
	{#if sync !== 'word'}
		{@render number(
			family === 1 ? $labels.endDelay() : $labels.delay(),
			family === 1 ? $labels.endDelayHelp() : $labels.delayHelp(),
			'delay',
			a.delay ?? 0,
			0,
			3600000,
			1
		)}
		{#if edge && ayah && sync !== 'ayah'}
			<div class="field">
				{@render caption('wholeAyah', $labels.wholeAyah(), $labels.wholeAyahHelp())}
				<input
					id="{prefix}-wholeAyah"
					type="checkbox"
					checked={!!a.wholeAyah}
					onchange={(e) => change({ wholeAyah: e.currentTarget.checked })}
				/>
			</div>
		{/if}
		{#if !edge}
			{#if a.repeat !== 0}{@render number(
					$labels.repeat(),
					$labels.repeatHelp(),
					'repeat',
					a.repeat ?? 1,
					1,
					1000,
					1
				)}{/if}
			<div class="field">
				{@render caption('continuous', $labels.continuous(), $labels.continuousHelp())}
				<input
					id="{prefix}-continuous"
					type="checkbox"
					checked={a.repeat === 0}
					onchange={(e) => change({ repeat: e.currentTarget.checked ? 0 : 1 })}
				/>
			</div>
		{/if}
	{/if}
	{#if strength}
		{@render number(
			edge && a.variant < 8 ? $labels.distance() : $labels.intensity(),
			edge && a.variant < 8 ? $labels.distanceHelp() : $labels.intensityHelp(),
			'intensity',
			a.intensity ?? 1,
			0,
			5,
			0.05
		)}
	{/if}
	{#if !quick}
		{#if !edge && sync !== 'word'}
			<div class="field">
				{@render caption('pingPong', $labels.pingPong(), $labels.pingPongHelp())}
				<input
					id="{prefix}-pingPong"
					type="checkbox"
					checked={!!a.pingPong}
					onchange={(e) => change({ pingPong: e.currentTarget.checked })}
				/>
			</div>
		{/if}
		{#if directional}
			<div class="field">
				{@render caption('direction', $labels.direction(), $labels.directionHelp())}
				<select
					id="{prefix}-direction"
					value={a.reverse === undefined ? 'auto' : a.reverse ? 'rtl' : 'ltr'}
					onchange={(e) => {
						const direction = e.currentTarget.value;
						change({ reverse: direction === 'auto' ? undefined : direction === 'rtl' });
					}}
				>
					<option value="auto">{$labels.textDirection()}</option>
					<option value="ltr">{$labels.ltr()}</option>
					<option value="rtl">{$labels.rtl()}</option>
				</select>
			</div>
		{/if}
		{#if sync !== 'word'}
			{#if reversible && !directional}
				<div class="field">
					{@render caption('reverse', $labels.reverse(), $labels.reverseHelp())}
					<input
						id="{prefix}-reverse"
						type="checkbox"
						checked={!!a.reverse}
						onchange={(e) => change({ reverse: e.currentTarget.checked })}
					/>
				</div>
			{/if}
			<div class="field">
				{@render caption('easing', $labels.easing(), $labels.easingHelp())}
				<select
					id="{prefix}-easing"
					value={Array.isArray(easing) ? 'bezier' : easing}
					onchange={(e) =>
						change({
							easing:
								e.currentTarget.value === 'bezier'
									? [0.25, 0.1, 0.25, 1]
									: (e.currentTarget.value as Animation['easing'])
						})}
				>
					{#each ['linear', 'easeIn', 'easeOut', 'easeInOut', 'bezier'] as option (option)}
						<option value={option}>{$labels[option as keyof typeof $labels]()}</option>
					{/each}
				</select>
			</div>
			{#if Array.isArray(easing)}
				<div class="flex gap-1" dir="ltr">
					{#each easing as value, i (i)}
						<div class="point field">
							{@render caption(
								'point' + i,
								['x₁', 'y₁', 'x₂', 'y₂'][i],
								i < 2 ? $labels.firstPointHelp() : $labels.secondPointHelp()
							)}
							<input
								id="{prefix}-point{i}"
								type="number"
								min="0"
								max="1"
								step=".05"
								{value}
								onchange={(e) => {
									if (!Array.isArray(easing) || !Number.isFinite(e.currentTarget.valueAsNumber))
										return;
									const curve: typeof easing = [...easing];
									curve[i] = Math.max(0, Math.min(1, e.currentTarget.valueAsNumber));
									change({ easing: curve });
								}}
							/>
						</div>
					{/each}
				</div>
			{/if}
		{/if}
		{#if family < 3 && scope.layer !== 'ayah-container'}
			<div class="field">
				{@render caption('unit', $labels.unit(), $labels.unitHelp())}
				<select
					id="{prefix}-unit"
					value={unit}
					onchange={(e) => change({ unit: e.currentTarget.value as Animation['unit'] })}
				>
					<option value="block">{$labels.block()}</option>
					<option value="line">{$labels.line()}</option>
					<option value="word">{$labels.words()}</option>
				</select>
			</div>
			{#if unit !== 'block' && !(edge && sync === 'word' && unit === 'word')}{@render number(
					$labels.stagger(),
					$labels.staggerHelp(),
					'stagger',
					a.stagger ?? 0.6,
					0,
					0.99,
					0.05
				)}{/if}
		{/if}{#if pivot}<div class="field">
				<span class="flex items-center gap-1"
					>{$labels.origin()}<StyleInfo description={$labels.originHelp()} /></span
				>
				<div class="grid grid-cols-3 gap-1" dir="ltr">
					{#each [0, 0.5, 1] as y (y)}{#each [0, 0.5, 1] as x (x)}
							<button
								type="button"
								class="pivot"
								aria-pressed={x === origin[0] && y === origin[1]}
								aria-label={$labels.origin() + ' ' + x * 100 + '% / ' + y * 100 + '%'}
								onclick={() => change({ origin: [x, y] })}
							></button>
						{/each}{/each}
				</div>
			</div>{/if}
	{/if}
</div>

<style>
	.controls {
		display: grid;
		gap: 8px;
		font-size: 12px;
		color: var(--text-secondary);
	}
	@media (hover: hover) and (pointer: fine) {
		.field:not(:hover, :focus-within) :global(.style-info-trigger) {
			opacity: 0;
		}
	}
	.field {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
		min-width: 0;
		min-height: 26px;
	}
	input[type='number'],
	select {
		background: var(--bg-primary);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		border-radius: 6px;
		font-size: 12px;
		min-width: 0;
		height: 30px;
		padding: 3px 6px;
	}
	input[type='number'] {
		width: 90px;
	}
	select {
		width: 53%;
		padding-inline-end: 18px;
	}
	.point {
		display: grid;
		justify-content: stretch;
		gap: 2px;
	}
	.point input {
		width: 100%;
	}
	.pivot {
		width: 20px;
		height: 17px;
		border-radius: 4px;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
	}
	.pivot:hover,
	.pivot[aria-pressed='true'] {
		background: var(--accent-primary);
	}
</style>
