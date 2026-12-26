<script lang="ts">
	import InspectorHeading from '../../InspectorHeading.svelte';
	import ColorControl from '../styleEditor/controls/ColorControl.svelte';
	import NumberControl from '../styleEditor/controls/NumberControl.svelte';
	import StyleToggle from '../styleEditor/controls/StyleToggle.svelte';
	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import {
		animationDesign,
		designBounds,
		type AnimationDesign,
		subtitleEchoes,
		type Animation
	} from '$lib/classes/styles/definitions/animations';
	import {
		updateAnimation,
		defaultAnimation,
		animationFields,
		supportsVariant,
		wordEffectTiming,
		animationUnit
	} from '$lib/editor/styles/animations';
	import type { EffectScope } from '$lib/editor/styles/styleEffects';
	import EasingIcon from './EasingIcon.svelte';
	import { animationLabels as labels, fieldLabel } from './animationLabels';
	import { getWordByWordHintTarget } from '../styleEditor/styleDependencies';
	import MaddTiming from './MaddTiming.svelte';
	import WordTimingActions from '../subtitlesEditor/WordTimingActions.svelte';
	import MarkMissingWbwTimestamps from '../subtitlesEditor/MarkMissingWbwTimestamps.svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	let {
		scope,
		family,
		animation: a,
		quick = false
	}: { scope: EffectScope; family: number; animation: Animation; quick?: boolean } = $props();
	const prefix = $props.id();
	const easingOptions = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'bezier'] as const;
	const defaultsDesign = $derived(animationDesign(family, a.variant));
	const designKeys = $derived(Object.keys(defaultsDesign ?? {}) as (keyof AnimationDesign)[]);
	const edge = $derived(family < 2);
	const ayah = $derived(!!scope.styles && scope.project.kind === 'recitation');
	const sync = $derived(a.sync ?? (edge ? 'fixed' : 'clip'));
	const easing = $derived(a.easing ?? (edge ? 'easeOut' : 'linear'));
	const unit = $derived(animationUnit(family, a));
	const hint = $derived(sync === 'word' ? getWordByWordHintTarget(scope) : null);
	const timedOnly = $derived(defaultAnimation(family, a.variant).sync === 'word');
	const fields = $derived(animationFields(scope, family, a));
	const origin = $derived(a.origin ?? [edge && a.variant === 11 ? 0 : 0.5, 0.5]);
	/** @param {Partial<Animation>} patch Fields edited in this panel. @returns {void} */
	function change(patch: Partial<Animation>): void {
		updateAnimation(scope, family, { ...a, ...patch });
	}

	type Curve = Extract<Animation['easing'], number[]>;
	let draft = $state.raw<Curve>();
	const curve = $derived(draft ?? (Array.isArray(easing) ? easing : undefined));
	/** @param {PointerEvent} event Captured control point. @param {number} index X coordinate in the curve.
	 * @returns {void} Preview both coordinates and commit once on release. */
	function movePoint(event: PointerEvent, index: number): void {
		const button = event.currentTarget as HTMLButtonElement;
		if (!button.hasPointerCapture(event.pointerId) || !curve) return;
		const rect = button.parentElement!.getBoundingClientRect();
		const next: Curve = [...curve];
		next[index] = Math.max(
			0,
			Math.min(1, Math.round((100 * (event.clientX - rect.left)) / rect.width) / 100)
		);
		next[index + 1] = Math.max(
			0,
			Math.min(1, Math.round((100 * (rect.bottom - event.clientY)) / rect.height) / 100)
		);
		draft = next;
	}
</script>

{#snippet caption(key: string, label: string, help: string)}
	<span class="flex items-center gap-1 min-w-0">
		<label class="min-w-0" for="{prefix}-{key}">{label}</label>
		<StyleInfo description={help} />
	</span>
{/snippet}

{#snippet number(
	key:
		| 'duration'
		| 'delay'
		| 'repeat'
		| 'intensity'
		| 'stagger'
		| 'fadeIn'
		| 'fadeOut'
		| 'echoSize'
		| 'echoOpacity'
		| 'echoX'
		| 'echoY'
		| 'maddMin'
		| 'maddMax'
		| 'maddReveal'
		| 'maddReturn'
		| 'moveDuration',
	value: number,
	min: number,
	max: number,
	sliderMax: number
)}
	{@const name = fieldLabel(family, a, key)}
	{@const percent =
		key === 'maddMax' || key === 'intensity' || key === 'stagger' || key.startsWith('echo')}
	{@const label = $labels[name]()}
	<div class="field" data-field={key}>
		{@render caption(key, label, $labels[(name + 'Help') as keyof typeof $labels]())}
		<div class="numeric">
			<NumberControl
				id={prefix + '-' + key}
				inspectorLabel={label}
				style={{ valueMin: min, valueMax: max, step: 1 }}
				{sliderMax}
				unit={percent ? '%' : key === 'repeat' ? '' : $labels.ms()}
				value={percent ? Number((value * 100).toFixed(8)) : value}
				onChange={(v) => {
					if (v === '' || !Number.isFinite(Number(v))) return;
					const n = Math.max(min, Math.min(max, Number(v)));
					change({ [key]: percent ? n / 100 : key === 'repeat' ? Math.round(n) : n });
				}}
			/>
		</div>
	</div>
{/snippet}
{#snippet toggle(
	key: 'maddFixed' | 'maddVisible' | 'wholeAyah' | 'continuous' | 'pingPong' | 'reverse'
)}
	<div class="field" data-field={key}>
		{@render caption(key, $labels[key](), $labels[`${key}Help`]())}
		<div class="flex justify-end">
			<StyleToggle
				id={prefix + '-' + key}
				label={$labels[key]()}
				mixed={false}
				checked={key === 'continuous' ? a.repeat === 0 : (a[key] ?? key === 'maddFixed')}
				onChange={(v) => change(key === 'continuous' ? { repeat: v ? 0 : 1 } : { [key]: v })}
			/>
		</div>
	</div>
{/snippet}
<div class="controls">
	{#if defaultsDesign}
		<details open>
			<InspectorHeading title={$labels.designLook()} />
			<p class="text-xs text-secondary py-2">
				{defaultsDesign.borderWidth !== undefined ? $labels.designHint() : $labels.designScale()}
			</p>
			{#each designKeys as key (key)}
				{@const value = a.design?.[key] ?? defaultsDesign[key]!}
				{@const label = $labels[`design${key}`]()}
				<div class="field" data-field={'design' + key}>
					<label for={prefix + '-' + key}>{label}</label>
					{#if typeof value === 'boolean'}
						<div class="flex justify-end">
							<StyleToggle
								id={prefix + '-' + key}
								{label}
								mixed={false}
								checked={value}
								onChange={(v) =>
									change({ design: { ...defaultsDesign, ...a.design, borderEnabled: v } })}
							/>
						</div>
					{:else if typeof value === 'string'}
						<ColorControl
							{value}
							onChange={(v) => {
								if (typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v))
									change({ design: { ...defaultsDesign, ...a.design, [key]: v } });
							}}
						/>
					{:else}
						{@const bounds = designBounds[key as keyof typeof designBounds]}
						<div class="numeric">
							<NumberControl
								id={prefix + '-' + key}
								inspectorLabel={label}
								style={{ valueMin: bounds[0], valueMax: bounds[1], step: 1 }}
								unit={key === 'travel' ? $labels.ms() : key === 'count' ? '' : '%'}
								{value}
								onChange={(v) => {
									if (v !== '' && Number.isFinite(Number(v)))
										change({
											design: {
												...defaultsDesign,
												...a.design,
												[key]: Math.max(bounds[0], Math.min(bounds[1], Math.round(Number(v))))
											}
										});
								}}
							/>
						</div>
					{/if}
				</div>
			{/each}
		</details>
	{/if}
	{#if family === 12}
		{@const defaults = defaultAnimation(family, a.variant)}
		{@const colors =
			a.echoColors ??
			subtitleEchoes[a.variant].layers.map(
				(layer) =>
					layer.color ??
					String(scope.styles?.getEffectiveValue('text-color', scope.clips[0]) ?? '#ffffff')
			)}
		<details open>
			<InspectorHeading title={$labels.wholeSubtitle()} />
			{#each colors as color, i}
				<div class="field" data-field="echoColors">
					<span>{$labels.echoColors()}{colors.length > 1 ? ' ' + (i + 1) : ''}</span>
					<ColorControl
						value={color}
						onChange={(value) => {
							if (typeof value !== 'string' || !/^#[a-f0-9]{6}$/i.test(value)) return;
							change({
								echoColors: colors.map((current, index) => (index === i ? value : current))
							});
						}}
					/>
				</div>
			{/each}
			{@render number('echoSize', a.echoSize ?? defaults.echoSize!, 25, 400, 250)}
			{@render number('echoOpacity', a.echoOpacity ?? defaults.echoOpacity!, 0, 100, 100)}
			{@render number('echoX', a.echoX ?? defaults.echoX!, -400, 400, 400)}
			{@render number('echoY', a.echoY ?? defaults.echoY!, -400, 400, 400)}
		</details>
	{/if}
	<details open>
		<InspectorHeading title={$labels.timing()} />
		{#if fields.sync}
			<div class="field" data-field="sync">
				{@render caption('sync', $labels.sync(), $labels.syncHelp())}
				{#if timedOnly}<span class="text-secondary">{$labels.word()}</span>{:else}
					<select
						id="{prefix}-sync"
						value={sync}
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
					</select>{/if}
			</div>
		{:else if supportsVariant(scope, family, a.variant)}
			<MaddTiming {scope} minimum={a.maddMin ?? 500} enabled={a.enabled !== false} />
			{@render number('maddMin', a.maddMin ?? 500, 100, 10000, 2000)}
			{@render number('maddMax', a.maddMax ?? 3, 10, 1000, 600)}
			<div class="field" data-field="maddEnd">
				{@render caption('maddEnd', $labels.maddEnd(), $labels.maddEndHelp())}
				<select
					id="{prefix}-maddEnd"
					value={a.maddEnd ?? 'keep'}
					onchange={(e) => change({ maddEnd: e.currentTarget.value as Animation['maddEnd'] })}
				>
					<option value="keep">{$labels.maddKeep()}</option>
					<option value="shrink">{$labels.maddShrink()}</option>
					<option value="next">{$labels.maddNext()}</option>
				</select>
			</div>
			{#if fields.maddReturn}
				{@render number('maddReturn', a.maddReturn ?? 420, 20, 3000, 1000)}
			{/if}
			{@render toggle('maddFixed')}
			{@render toggle('maddVisible')}
			{#if fields.maddReveal}
				{@render number('maddReveal', a.maddReveal ?? 300, 20, 600, 600)}
			{/if}
		{/if}
		{#if fields.sync && hint}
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
					{#if ayah && family === 11}
						<WordTimingActions
							inline
							disabled={scope.project.content.timeline.getRecitationTrack().isLocked()}
						/>
					{:else if ayah}<MarkMissingWbwTimestamps />{:else}<button
							type="button"
							class="text-accent"
							onclick={() =>
								(scope.project.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor)}
							>{$LL.status.subtitlesEditor()} ↗</button
						>{/if}
				{/if}
			</div>
		{/if}

		{#if fields.fadeIn}
			{@const timing = wordEffectTiming(a)}
			{@render number('fadeIn', timing.fadeIn, 0, 3600000, 1000)}
			{@render number('fadeOut', timing.fadeOut, 0, 3600000, 1000)}
			{#if timing.moveDuration !== undefined}
				{@render number('moveDuration', timing.moveDuration, 0, 3600000, 1000)}
			{/if}
		{/if}
		{#if fields.duration}{@render number(
				'duration',
				a.duration ?? (edge ? 1000 : 500),
				1,
				3600000,
				3000
			)}{/if}
		{#if fields.delay}{@render number('delay', a.delay ?? 0, 0, 3600000, 2000)}{/if}
		{#if fields.repeat}{@render number('repeat', a.repeat ?? 1, 1, 1000, 20)}{/if}
		{#if fields.continuous}{@render toggle('continuous')}{/if}
		{#if fields.wholeAyah}{@render toggle('wholeAyah')}{/if}
	</details>
	{#if fields.intensity || (!quick && (fields.direction || fields.origin || fields.unit || fields.easing))}
		<details open>
			<InspectorHeading title={$labels.motion()} />
			{#if fields.intensity}{@render number('intensity', a.intensity ?? 1, 0, 500, 200)}{/if}
			{#if !quick}
				{#if fields.direction}
					<div class="field" data-field="direction">
						{@render caption('direction', $labels.direction(), $labels.directionHelp())}
						<div class="segments" dir="ltr">
							{#each ['textDirection', 'ltr', 'rtl'] as option, i (option)}
								{@const reverse = [undefined, false, true][i]}
								<button
									type="button"
									class="material-icons-outlined"
									aria-label={$labels[option as keyof typeof $labels]()}
									title={$labels[option as keyof typeof $labels]()}
									aria-pressed={a.reverse === reverse}
									onclick={() => change({ reverse })}
									>{['format_align_justify', 'arrow_forward', 'arrow_back'][i]}</button
								>
							{/each}
						</div>
					</div>
				{/if}
				{#if fields.unit}
					<div class="field" data-field="unit">
						{@render caption('unit', $labels.unit(), $labels.unitHelp())}
						<div class="segments">
							{#each ['block', 'line', 'word'] as option, i (option)}
								<button
									type="button"
									aria-pressed={unit === option}
									onclick={() => change({ unit: option as Animation['unit'] })}
									>{[$labels.block(), $labels.line(), $labels.words()][i]}</button
								>
							{/each}
						</div>
					</div>
				{/if}
				{#if fields.stagger}{@render number('stagger', a.stagger ?? 0.6, 0, 99, 99)}{/if}
				{#if fields.easing}
					<div class="field" data-field="easing">
						{@render caption('easing', $labels.easing(), $labels.easingHelp())}
						<div class="segments curves" dir="ltr">
							{#each easingOptions as option (option)}
								{@const label = $labels[option]()}
								<button
									type="button"
									aria-label={label}
									title={label}
									aria-pressed={(Array.isArray(easing) ? 'bezier' : easing) === option}
									onclick={() =>
										change({
											easing:
												option === 'bezier'
													? Array.isArray(easing)
														? easing
														: [0.25, 0.1, 0.25, 1]
													: option
										})}
								>
									<EasingIcon mode={option} /><span>{label}</span></button
								>
							{/each}
						</div>
					</div>
					{#if curve}
						<div class="graph" dir="ltr">
							<svg
								viewBox="0 0 100 100"
								preserveAspectRatio="none"
								fill="none"
								stroke="currentColor"
							>
								<path
									vector-effect="non-scaling-stroke"
									d="M0 100 L{curve[0] * 100} {100 - curve[1] * 100} M100 0 L{curve[2] * 100} {100 -
										curve[3] * 100}"
								/>
								<path
									vector-effect="non-scaling-stroke"
									stroke="var(--accent-primary)"
									stroke-width="2"
									d="M0 100 C{curve[0] * 100} {100 - curve[1] * 100} {curve[2] * 100} {100 -
										curve[3] * 100} 100 0"
								/>
							</svg>
							{#each [0, 2] as index (index)}
								<button
									type="button"
									title={index === 0 ? $labels.firstPointHelp() : $labels.secondPointHelp()}
									style:left={curve[index] * 100 + '%'}
									style:bottom={curve[index + 1] * 100 + '%'}
									onpointerdown={(e) => {
										if (e.button === 0 && e.isPrimary)
											e.currentTarget.setPointerCapture(e.pointerId);
									}}
									onpointermove={(e) => movePoint(e, index)}
									onpointerup={() => {
										if (draft) change({ easing: draft });
										draft = undefined;
									}}
									onlostpointercapture={() => (draft = undefined)}
								></button>
							{/each}
						</div>
						{#each curve as value, i (i)}
							{@const label = ['x₁', 'y₁', 'x₂', 'y₂'][i]}
							<div class="field" dir="ltr">
								{@render caption(
									'point' + i,
									label,
									i < 2 ? $labels.firstPointHelp() : $labels.secondPointHelp()
								)}
								<div class="numeric">
									<NumberControl
										id="{prefix}-point{i}"
										inspectorLabel={label}
										style={{ valueMin: 0, valueMax: 1, step: 0.01 }}
										sliderMax={1}
										unit=""
										{value}
										onChange={(v) => {
											if (!Array.isArray(easing) || v === '' || !Number.isFinite(Number(v))) return;
											const points: typeof easing = [...easing];
											points[i] = Math.max(0, Math.min(1, Number(v)));
											change({ easing: points });
										}}
									/>
								</div>
							</div>
						{/each}
					{/if}
				{/if}

				{#if fields.reverse}{@render toggle('reverse')}{/if}
				{#if fields.pingPong}{@render toggle('pingPong')}{/if}
				{#if fields.origin}<div class="field" data-field="origin">
						<span class="flex items-center gap-1"
							>{$labels.origin()}<StyleInfo description={$labels.originHelp()} /></span
						>
						<div class="grid justify-self-end grid-cols-3 gap-1" dir="ltr">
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
		</details>{/if}
</div>

<style>
	.graph {
		height: 105px;
		position: relative;
		margin: 18px 10px;
		color: var(--text-secondary);
		background: var(--bg-primary);
		border-radius: 5px;
	}
	.graph svg {
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.graph button {
		position: absolute;
		transform: translate(-50%, 50%);
		width: 14px;
		height: 14px;
		border: 2px solid var(--text-primary);
		border-radius: 50%;
		background: var(--accent-primary);
		cursor: grab;
		touch-action: none;
	}
	.graph button:active {
		cursor: grabbing;
	}

	.controls {
		container-type: inline-size;
		font-size: 12px;
		color: var(--text-secondary);
	}
	details {
		border-top: 1px solid var(--border-color);
	}
	.field {
		display: grid;
		grid-template-columns: minmax(0, 39%) minmax(0, 1fr);
		align-items: center;
		gap: 6px;
		margin: 6px 0 10px;
		overflow-wrap: break-word;
		min-height: 28px;
	}
	.numeric {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 80px;
		gap: 7px;
		align-items: center;
	}
	.segments {
		display: flex;
		padding: 3px;
		background: var(--bg-primary);
		border-radius: 7px;
	}
	.segments button {
		flex: 1;
		min-width: 0;
		padding: 5px 1px;
		border-radius: 5px;
		cursor: pointer;
		font-size: 11px;
		display: grid;
		justify-items: center;
		align-content: start;
		gap: 2px;
	}
	.segments .material-icons-outlined {
		font-size: 17px;
	}
	.segments button:hover {
		color: var(--accent-primary);
	}
	.segments button[aria-pressed='true'] {
		background: color-mix(in srgb, var(--accent-primary) 32%, transparent);
		color: var(--text-primary);
	}
	.curves span {
		font-size: 10px;
		line-height: 1.1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.field[data-field='maddEnd'] {
		grid-template-columns: minmax(0, 1fr);
	}
	@container (max-width: 315px) {
		.field[data-field='echoColors'] {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@container (width > 410px) {
		.field[data-field='easing'] {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@container (max-width:410px) {
		.curves span {
			display: none;
		}
	}
	.controls :global(.style-info-trigger) {
		overflow: clip;
	}
	@media (hover: hover) and (pointer: fine) {
		.field:not(:hover, :focus-within) :global(.style-info-trigger) {
			opacity: 0;
		}
	}
	select {
		background: var(--bg-primary);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		border-radius: 6px;
		font-size: 12px;
		min-width: 0;
		height: 30px;
		padding: 3px 6px;
		width: 100%;
		padding-inline-end: 18px;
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
