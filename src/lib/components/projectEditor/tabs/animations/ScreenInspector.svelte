<script lang="ts">
	import InspectorHeading from '../../InspectorHeading.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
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
	import NumberControl from '../styleEditor/controls/NumberControl.svelte';
	import { inputHistory } from '../../inputHistory';
	import { actionLabel } from '$lib/i18n/shortcutKey';
	import { layerCopy } from '../../videoPreview/layers';
	import LayersPanel from '../../videoPreview/LayersPanel.svelte';
	import { inspectScreen, screenLabels as labels } from './animationUi.svelte';

	const project = $derived(globalState.currentProject!);
	const content = $derived(project.content);
	const editor = $derived(project.projectEditorState);
	const ids = $derived(globalState.overlayOrder.filter((k) => content.screenEffects[k]).reverse());
	const id = $derived(
		content.screenEffects[editor.stylesEditor.screenId] ? editor.stylesEditor.screenId : ids[0]
	);
	const fx = $derived(content.screenEffects[id]);
	const flags = $derived(content.layerFlags[id]);
	const defaults = $derived(fx && screenDefaults(fx.kind));
	const duration = $derived(
		Math.max(1, content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms)
	);
	const local = $derived.by(() => {
		if (!fx) return 0;
		const time = editor.timeline.cursorPosition;
		const range = screenRanges(fx, duration, true).findLast((r) => r.startTime <= time);
		return Math.max(0, time - (range?.startTime ?? fx.start));
	});
	const keyed = $derived(fx?.keys.some((k) => k.time === local));
	const blends = ['normal', 'lighten', 'add', 'multiply'] as const;
	let layers = $state(false);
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
	/** @returns {Promise<void>} Store visible layers in compositing order. */
	async function save(): Promise<void> {
		const effects = ids
			.filter((k) => !content.layerFlags[k]?.hidden)
			.reverse()
			.map((k) => content.screenEffects[k]);
		const name = (await ModalManager.inputModal($LL.style.presetName(), '', 56))?.trim();
		if (!name || !effects.length) return;
		globalState.settings!.screenPresets.push({
			name,
			effects: JSON.parse(JSON.stringify(effects))
		});
		await Settings.save();
	}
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
	<div class="setting">
		<div class="flex items-center gap-1">
			<span class="grow">{$labels[field]()}</span>
			{#if field === 'intensity'}
				<button
					title={$labels.key()}
					aria-pressed={keyed}
					onclick={() => key(keyed ? undefined : current)}>{keyed ? '◆' : '◇'}</button
				>
			{/if}

			<button
				class="material-icons-outlined"
				title={$labels.reset() + ' ' + $labels[field]()}
				onclick={() => update(field, reset)}>restart_alt</button
			>
		</div>
		<div class="numeric">
			<NumberControl
				historyLabel="edit screen"
				inspectorLabel={$labels[field]()}
				style={{ valueMin: 0, valueMax: max / factor, step: 1 / factor }}
				sliderMax={max / factor}
				unit={field === 'speed' ? '×' : unit}
				value={current / factor}
				onChange={(v) => {
					if (v !== '' && Number.isFinite(Number(v)))
						update(field, Math.min(max, Math.max(0, Math.round(Number(v) * factor))));
				}}
			/>
		</div>
	</div>
{/snippet}

{#if display.compact && layers}
	<button class="p-2" onclick={() => (layers = false)}>{$LL.common.close()}</button>
	<LayersPanel onClose={() => (layers = false)} />
{:else}
	<aside
		class="screen-inspector h-full min-h-0 overflow-y-auto p-3 bg-secondary text-primary text-xs"
	>
		{#if !fx}<p class="text-secondary">{$labels.empty()}</p>
		{:else}
			<div class="flex gap-2 items-center">
				<select
					class="min-w-0 grow"
					aria-label={$labels.active()}
					value={id}
					onchange={(e) => inspectScreen(project, e.currentTarget.value)}
				>
					{#each ids as k, i (k)}<option value={k}
							>{i + 1} {$labels[content.screenEffects[k].kind]()}</option
						>{/each}
				</select>
				{#if display.compact}<button
						class="material-icons-outlined"
						title={$layerCopy.layersAll()}
						onclick={() => (layers = true)}>layers</button
					>{/if}
				<button
					class="material-icons-outlined"
					title={flags?.hidden ? $layerCopy.layerShow() : $layerCopy.layerHide()}
					onclick={() => toggleLayer(content, id, 'hidden')}
					>{flags?.hidden ? 'visibility_off' : 'visibility'}</button
				>
				<button
					class="material-icons-outlined"
					title={flags?.locked ? $layerCopy.layerUnlock() : $layerCopy.layerLock()}
					onclick={() => toggleLayer(content, id, 'locked')}
					>{flags?.locked ? 'lock' : 'lock_open'}</button
				>
			</div>
			<fieldset disabled={flags?.locked}>
				<div class="flex gap-1 my-2 items-center">
					<strong class="grow text-sm">{$labels[fx.kind]()}</strong>
					{#each [1, -1] as step}
						<button
							class="material-icons-outlined"
							aria-label={step === 1 ? actionLabel('LAYER_FORWARD') : actionLabel('LAYER_BACKWARD')}
							onclick={() => moveOverlayLayer(content, id, step)}
							>{step === 1 ? 'arrow_upward' : 'arrow_downward'}</button
						>
					{/each}
					<button
						class="material-icons-outlined"
						title={$labels.duplicate()}
						onclick={() => inspectScreen(project, addScreens(content, [fx]))}>content_copy</button
					>
					<button
						class="material-icons-outlined"
						class:trash={display.compact}
						title={$LL.common.delete()}
						onclick={() => editScreen(content, id)}>delete_outline</button
					>
				</div>
				<label
					><input
						type="checkbox"
						checked={fx.protect}
						onchange={(e) => set({ protect: e.currentTarget.checked })}
					/>{$labels.protect()}</label
				>
				{@render slider('intensity')}
				{@render slider('speed', 300)}
				<details open>
					<InspectorHeading title={$labels.details()} />
					{#each Object.keys(screenCatalogue[fx.kind].controls) as k}
						{@render slider(k as ScreenControl)}
					{/each}
					{#if fx.tint}
						<label
							>{$labels.color()}<input
								type="color"
								value={fx.tint}
								use:inputHistory={'edit screen'}
								oninput={(e) => set({ tint: e.currentTarget.value })}
							/></label
						>
					{/if}
				</details>
				<details>
					<InspectorHeading title={$labels.timing()} />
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
				<details>
					<InspectorHeading title={$labels.advanced()} />
					{@render slider('opacity')}
					{#if fx.tint && fx.kind !== 'glass' && fx.kind !== 'archive'}
						<label
							>{$labels.blend()}<select
								value={fx.blend}
								onchange={(e) => set({ blend: +e.currentTarget.value })}
								>{#each blends as mode, i}<option value={i}>{$labels[mode]()}</option
									>{/each}</select
							></label
						>
					{/if}
					{@render slider('seed', 9999, '')}
					{#if fx.protect}
						{@render slider('strength')}
						{@render slider('margin', 100, 'px')}
					{/if}
				</details>
				<button class="full" onclick={() => set(screenDefaults(fx.kind))}>{$labels.reset()}</button>
			</fieldset>
			<button class="full" disabled={ids.every((k) => content.layerFlags[k]?.hidden)} onclick={save}
				>{$labels.save()}</button
			>
		{/if}
	</aside>
{/if}

<style>
	button,
	select {
		cursor: pointer;
	}
	button:hover,
	button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	.material-icons-outlined {
		font-size: 16px;
		padding: 4px;
	}
	.material-icons-outlined.trash {
		color: var(--danger-color);
		font-size: 20px;
		padding: 8px;
	}
	fieldset {
		min-width: 0;
	}
	button:disabled,
	fieldset:disabled {
		opacity: 0.55;
	}
	select,
	.full {
		padding: 9px 6px;
		font-weight: 600;
	}
	details {
		border-block-start: 1px solid var(--border-color);
	}
	select,
	.full {
		background: var(--bg-primary);
		border-radius: 6px;
		border: 1px solid var(--border-color);
	}
	.setting {
		margin-block: 8px;
	}
	.full {
		width: 100%;
		margin-block: 4px;
	}
	.numeric {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 65px;
		align-items: center;
		gap: 12px;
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
