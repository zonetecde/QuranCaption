<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import EffectSetting from './EffectSetting.svelte';
	import StackActions from './StackActions.svelte';
	import InspectorHeading from '../../InspectorHeading.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import StudioSelection from '../StudioSelection.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { studioLabels } from '../styleEditor/studioLabels';
	import StyleToggle from '../styleEditor/controls/StyleToggle.svelte';
	import {
		screenDefaults,
		screenCatalogue,
		type ScreenControl,
		type ScreenEffect
	} from '$lib/core/screenEffects';
	import { sampleCurve, writeKey } from '$lib/core/keyframes';
	import { addScreens, editScreen } from '$lib/editor/styles/screenEffects';
	import { moveOverlayLayer, toggleLayer } from '$lib/services/styles/OverlayLayerService';
	import TimedRangesControl from '../styleEditor/controls/TimedRangesControl.svelte';
	import { screenRanges, screenTiming } from '$lib/services/styles/TimedOverlayRanges';
	import { pickColor } from '../../colorPicker';
	import { inputHistory } from '../../inputHistory';
	import { layerCopy } from '../../videoPreview/layers';
	import {
		animationFilters,
		screenPreview,
		inspectScreen,
		screenLabels as labels
	} from './animationUi.svelte';

	const project = $derived(globalState.currentProject!);
	const content = $derived(project.content);
	const editor = $derived(project.projectEditorState);
	const ids = $derived(globalState.overlayOrder.filter((k) => content.screenEffects[k]).reverse());
	const id = $derived(
		content.screenEffects[editor.stylesEditor.screenId] ? editor.stylesEditor.screenId : ids[0]
	);
	const position = $derived(globalState.overlayOrder.indexOf(id));
	const fx = $derived(content.screenEffects[id]);
	const flags = $derived(content.layerFlags[id]);
	const defaults = $derived(fx && screenDefaults(fx.kind));
	const duration = $derived(Math.max(1, content.timeline.getLongestTrackDuration().ms));
	const local = $derived.by(() => {
		if (!fx) return 0;
		const time = editor.timeline.cursorPosition;
		const range = screenRanges(fx, duration, true).findLast((r) => r.startTime <= time);
		return Math.max(0, time - (range?.startTime ?? fx.start));
	});

	const blends = ['normal', 'lighten', 'add', 'multiply'] as const;
	type Field =
		| 'intensity'
		| 'speed'
		| 'opacity'
		| 'seed'
		| 'margin'
		| 'strength'
		| 'fadeIn'
		| 'fadeOut'
		| ScreenControl;

	/** @param {Partial<ScreenEffect>} patch Values of the current layer. @returns {void} */
	function set(patch: Partial<ScreenEffect>): void {
		editScreen(content, id, patch);
	}
	/** @param {number} [value] Intensity or undefined to remove this key. @returns {void} */
	function key(value?: number): void {
		const keys = fx.keys.slice();
		writeKey(keys, local, value);
		set({ keys });
	}
	/** @param {Field} field Control name. @param {number} value Slider value. @returns {void} */
	function update(field: Field, value: number): void {
		if (field === 'intensity' && fx.keys.length) key(value);
		else if (field in fx.controls) set({ controls: { ...fx.controls, [field]: value } });
		else set({ [field]: value });
	}
	$effect(() => () => {
		screenPreview.bypass = false;
	});
</script>

{#snippet slider(field: Field, max = 100, unit = '%')}
	{@const factor = field === 'speed' ? 100 : 1}
	{@const current =
		field === 'intensity'
			? Math.round(sampleCurve(fx.keys, local, fx.intensity))
			: field in fx
				? Number(fx[field as keyof ScreenEffect])
				: fx.controls[field as ScreenControl]!}
	{@const reset =
		field in defaults
			? Number(defaults[field as keyof ScreenEffect])
			: defaults.controls[field as ScreenControl]!}
	<EffectSetting
		{field}
		changed={current !== reset}
		historyLabel="edit screen"
		name={$labels[field]()}
		value={current}
		{factor}
		{max}
		unit={field === 'speed' ? '×' : unit}
		time={local}
		keys={field === 'intensity' ? fx.keys : undefined}
		toggle={key}
		change={(n) => update(field, n)}
		reset={() => update(field, reset)}
	/>
{/snippet}

<aside
	use:rememberScroll={panelContext(project, 'screen-inspector')}
	class="screen-inspector h-full min-h-0 overflow-y-auto px-(--studio-pad) pb-3 bg-secondary text-primary text-[13px]"
>
	{#if !fx}<p class="text-secondary">{$labels.empty()}</p>
	{:else}
		<StudioSelection
			title={$studioLabels.screenEffects()}
			name={$labels[fx.kind]()}
			id={'screen:' + fx.kind}
			src={'/styles/screens/' + fx.kind + '.jpg'}
			multiple
			open={() => (animationFilters(project).gallery = true)}
			muted={!!flags?.hidden || screenPreview.bypass}
			toggle={() =>
				screenPreview.bypass ? (screenPreview.bypass = false) : toggleLayer(content, id, 'hidden')}
			index={ids.indexOf(id)}
			count={ids.length}
			next={() => inspectScreen(project, ids[(ids.indexOf(id) + 1) % ids.length])}
		>
			{#snippet actions()}
				{#each ids as key, i (key)}{#if key !== id}<Item onclick={() => inspectScreen(project, key)}
							>{i + 1} {$labels[content.screenEffects[key].kind]()}</Item
						>{/if}{/each}
				<Item onclick={() => (screenPreview.bypass = !screenPreview.bypass)}
					>{screenPreview.bypass ? '✓ ' : ''}{$labels.compare()}</Item
				>
				<Item onclick={() => toggleLayer(content, id, 'locked')}
					>{flags?.locked ? $layerCopy.layerUnlock() : $layerCopy.layerLock()}</Item
				>
				<Item disabled={flags?.locked} onclick={() => set(screenDefaults(fx.kind))}
					>{$labels.reset()}</Item
				>

				<StackActions
					locked={!!flags?.locked}
					canUp={position >= 0 && position < globalState.overlayOrder.length - 1}
					canDown={position > 0}
					move={(step) => moveOverlayLayer(content, id, step === 1 ? -1 : 1)}
					duplicate={() => inspectScreen(project, addScreens(content, [fx]))}
					remove={() => editScreen(content, id)}
				/>
			{/snippet}
		</StudioSelection>
		<fieldset disabled={flags?.locked}>
			<details open>
				<InspectorHeading title={$studioLabels.controls()} />
				{@render slider('intensity')}
				{@render slider('speed', 300)}
				<div class="flex items-center justify-between min-h-11 gap-2">
					<span>{$labels.protect()}</span><StyleToggle
						mixed={false}
						label={$labels.protect()}
						checked={fx.protect}
						onChange={(v) => set({ protect: v })}
					/>
				</div>
			</details>
			<details open>
				<InspectorHeading title={$labels.details()} />
				{#each Object.keys(screenCatalogue[fx.kind].controls) as k (k)}
					{@render slider(k as ScreenControl)}
				{/each}
			</details>
			<details>
				<InspectorHeading title={$studioLabels.colorBlend()}
					><span class="hint">{$labels.opacity()}</span></InspectorHeading
				>
				{#if fx.tint}
					<label
						>{$labels.color()}<input
							type="color"
							use:pickColor={(tint) => set({ tint })}
							value={fx.tint}
							use:inputHistory={'edit screen'}
						/></label
					>
				{/if}
				{@render slider('opacity')}
				{#if fx.tint && fx.kind !== 'glass' && fx.kind !== 'archive'}
					<label
						>{$labels.blend()}<Select
							value={fx.blend}
							options={blends.map((mode, value) => ({ value, label: $labels[mode]() }))}
							onChange={(blend) => set({ blend })}
						/></label
					>
				{/if}
				{@render slider('seed', 9999, '')}
				{#if fx.protect}
					{@render slider('strength')}
					{@render slider('margin', 100, 'px')}
				{/if}
			</details>
			<details>
				<InspectorHeading title={$studioLabels.timingFades()}
					><span class="hint">{$labels.fadeIn()}, {$labels.fadeOut()}</span></InspectorHeading
				>
				<label
					><input
						type="checkbox"
						checked={fx.end === null}
						onchange={(e) =>
							set(
								screenTiming(
									e.currentTarget.checked
										? []
										: [{ startTime: 0, endTime: Math.min(duration, 3000) }]
								)
							)}
					/>{$labels.entire()}</label
				>
				{#if fx.end !== null}
					<TimedRangesControl
						value={screenRanges(fx, duration)}
						onChange={(ranges) => {
							if (Array.isArray(ranges)) set(screenTiming(ranges));
						}}
					/>
				{/if}
				{@render slider('fadeIn', Math.min(duration, 10000), 'ms')}
				{@render slider('fadeOut', Math.min(duration, 10000), 'ms')}
			</details>
		</fieldset>
	{/if}
</aside>

<style>
	fieldset {
		min-width: 0;
	}
	fieldset:disabled {
		opacity: 0.55;
	}

	details[open] {
		padding-bottom: 12px;
	}
	details[open] .hint {
		display: none;
	}
	.hint {
		max-width: 45%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 12px;
		font-weight: 400;
		color: var(--text-secondary);
	}
	details {
		border-block-start: 1px solid var(--border-color);
	}

	label {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-block: 12px;
	}
	label :not([type='checkbox']) {
		margin-inline-start: auto;
	}
</style>
