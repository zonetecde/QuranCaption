<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { editDocument } from '$lib/editor/session/projectSession';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { cameraDefaults, movements, type CameraMotion } from '$lib/core/cameraMotion';
	import { sampleCurve, writeKey } from '$lib/core/keyframes';
	import { screenRanges, screenTiming } from '$lib/services/styles/TimedOverlayRanges';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { animationLabels as labels } from './animationLabels';
	import { screenLabels as common, browseAnimation, saveCamera } from './animationUi.svelte';
	import { display } from '$lib/runes/display.svelte';
	import InspectorHeading from '../../InspectorHeading.svelte';
	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import { layerCopy } from '../../videoPreview/layers';
	import { actionLabel } from '$lib/i18n/shortcutKey';
	import LL from '$lib/i18n/i18n-svelte';
	import AnimationCard from './AnimationCard.svelte';
	import { animationScope } from '$lib/editor/styles/animations';
	import NumberControl from '../styleEditor/controls/NumberControl.svelte';
	import TimedRangesControl from '../styleEditor/controls/TimedRangesControl.svelte';
	import KeyframeMenu from '../styleEditor/KeyframeMenu.svelte';

	let {
		layer,
		controls = false,
		query = '',
		hover = false,
		favorites = false
	}: {
		layer: string;
		controls?: boolean;
		query?: string;
		hover?: boolean;
		favorites?: boolean;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const settings = $derived(globalState.settings!);
	const content = $derived(project.content);
	const preferences = $derived(project.projectEditorState.stylesEditor);
	const time = $derived(project.projectEditorState.timeline.cursorPosition);
	const duration = $derived(Math.max(1, content.timeline.getLongestTrackDuration().ms));
	const stack = $derived(content.cameraMotion);
	const index = $derived(Math.min(Math.max(0, preferences.cameraIndex), stack.length - 1));
	const fx = $derived(stack[index]);
	const target = $derived(controls ? fx?.target : preferences.cameraTarget);
	const defaults = $derived(fx && cameraDefaults(fx.kind));
	const targets = $derived({
		background: $labels.camBackground(),
		text: $labels.camText(),
		composition: $labels.camComposition()
	});
	const blocked = $derived(
		layerFlags(content, layer).locked ||
			['global', 'overlay', 'video-frame'].includes(layer) ||
			layer.startsWith('track:')
	);
	/** @param {CameraMotion} item Movement in the stack. @returns {boolean} Respect inherited text locks. */
	function locked(item: CameraMotion): boolean {
		return item.locked || (item.target === 'text' && !!layerFlags(content, item.layer).locked);
	}
	const local = $derived(
		fx
			? Math.max(
					0,
					time -
						(screenRanges(fx, duration, true).findLast((r) => r.startTime <= time)?.startTime ??
							fx.start)
				)
			: 0
	);
	let menu = $state<ReturnType<typeof KeyframeMenu>>();

	let list = $state<HTMLDivElement>();
	$effect(() => {
		list?.children[index]?.scrollIntoView({
			block: 'nearest',
			container: 'nearest'
		} as ScrollIntoViewOptions);
	});

	/** @param {number} i Stack index. @returns {void} Keep controls accessible on touch. */
	function select(i: number): void {
		preferences.cameraIndex = i;
		if (i >= 0) {
			inspector.open = true;
			project.projectEditorState.videoPreview.showLayers = false;
			if (display.compact) preferences.compactAnimationInspector = true;
		}
	}
	/** @param {Partial<CameraMotion>} patch Settings for one movement.
	 * @param {CameraMotion} [item] Row to update without changing selection. @returns {void} */
	function set(patch: Partial<CameraMotion>, item = fx): void {
		if (!item || (locked(item) && patch.locked === undefined)) return;
		editDocument(content, 'edit camera', () => Object.assign(item, patch));
	}
	/** @param {CameraMotion} motion Fresh movement or copy. @returns {void} */
	function add(motion: CameraMotion): void {
		editDocument(content, 'add camera', () => stack.push(JSON.parse(JSON.stringify(motion))));
		select(stack.length - 1);
	}
	/** @param {number} step Direction or zero to remove.
	 * @param {number} [from] Movement selected in the inspector or on the card. @returns {void} */
	function move(step: number, from = index): void {
		const to = from + step;
		if (!stack[from] || locked(stack[from]) || !stack[to] || locked(stack[to])) return;
		editDocument(content, 'edit camera', () => {
			const [item] = stack.splice(from, 1);
			if (step) stack.splice(to, 0, item);
		});
		select(Math.min(to, stack.length - 1));
	}
	/** @param {number} [value] New intensity or removal. @returns {void} */
	function key(value?: number): void {
		const keys = fx.keys.slice();
		writeKey(keys, local, value);
		set({ keys });
	}
</script>

{#snippet slider(
	field:
		| 'edgeBlur'
		| 'pivotX'
		| 'pivotY'
		| 'damping'
		| 'hold'
		| 'direction'
		| 'intensity'
		| 'speed'
		| 'x'
		| 'y'
		| 'rotation'
		| 'seed'
		| 'fadeIn'
		| 'fadeOut',
	name: string,
	max = 100
)}
	{@const value =
		field === 'intensity' ? Math.round(sampleCurve(fx.keys, local, fx.intensity)) : fx[field]}
	<div class="setting">
		<div class="flex items-center gap-1">
			<span class="grow">{name}</span>
			{#if field === 'intensity'}
				{@const keyed = fx.keys.some((k) => k.time === local)}
				<button
					title={$common.key()}
					oncontextmenu={(e) => menu?.show(e, [fx.keys])}
					aria-pressed={keyed}
					onclick={() => key(keyed ? undefined : value)}>{keyed ? '◆' : '◇'}</button
				>
				<KeyframeMenu bind:this={menu} />
			{/if}
			<button
				class="material-icons-outlined reset"
				title={$common.reset() + ' ' + name}
				onclick={() =>
					field === 'intensity' && fx.keys.length
						? key(defaults.intensity)
						: set({ [field]: defaults[field] })}>restart_alt</button
			>
		</div>
		<div class="grid grid-cols-[minmax(0,1fr)_76px] items-center gap-3">
			<NumberControl
				historyLabel="edit camera"
				inspectorLabel={name}
				style={{ valueMin: 0, valueMax: max, step: 1 }}
				sliderMax={max}
				unit={field.startsWith('fade') ? 'ms' : field === 'seed' ? '' : '%'}
				{value}
				onChange={(v) => {
					if (v !== '' && Number.isFinite(+v)) {
						const n = Math.max(0, Math.min(max, Math.round(+v)));
						if (field === 'intensity' && fx.keys.length) key(n);
						else set({ [field]: n });
					}
				}}
			/>
		</div>
	</div>
{/snippet}

{#snippet targetPicker()}
	<div class="flex items-center gap-2">
		<select
			class="grow min-w-0"
			aria-label={$labels.cameraMotion()}
			disabled={controls && locked(fx)}
			value={target}
			onchange={(e) => {
				const target = e.currentTarget.value as CameraMotion['target'];
				if (controls) set({ target, layer });
				else preferences.cameraTarget = target;
			}}
		>
			{#each Object.entries(targets) as [id, label]}
				<option value={id} disabled={id === 'text' && blocked}>{label}</option>
			{/each}
		</select>
		<StyleInfo description={$labels.camHelp()} />
	</div>
	{#if blocked && target === 'text'}<p class="text-secondary">{$labels.camSelect()}</p>{/if}
{/snippet}

<section
	class="camera flex flex-col min-h-0 w-full text-xs bg-secondary text-primary"
	class:h-full={controls}
>
	{#if !controls}
		<div class="overflow-y-auto overflow-x-hidden p-3">
			<div class="mb-2">{@render targetPicker()}</div>
			<div class="grid grid-cols-2 gap-2">
				{#each movements as kind}
					{@const id = 'motion:' + kind}
					{#if (!favorites || settings.animationFavorites.includes(id)) && $labels[kind]()
							.toLocaleLowerCase()
							.includes(query)}
						{@const existing = fx?.kind === kind ? index : stack.findIndex((m) => m.kind === kind)}
						{@const motion = {
							...cameraDefaults(kind, time),
							target: preferences.cameraTarget,
							layer
						}}
						<fieldset
							disabled={existing < 0 && motion.target === 'text' && blocked}
							class="min-w-0"
						>
							<AnimationCard
								scope={animationScope(project, layer)}
								family={-1}
								variant={0}
								{hover}
								{id}
								name={$labels[kind]()}
								combo={{
									animations: {},
									look: {},
									camera: { cameraMotion: [stack[existing] ?? motion], append: true }
								}}
								selected={existing >= 0}
								ondeselect={existing >= 0 && !locked(stack[existing])
									? () => move(0, existing)
									: undefined}
								onselect={() => (existing < 0 ? add(motion) : select(existing))}
							/>
						</fieldset>
					{/if}
				{/each}
			</div>
		</div>
	{:else if fx}
		<div class="flex items-center px-3 py-1 gap-2">
			<strong class="grow">{$labels.active()} {stack.filter((m) => m.enabled).length}</strong>
			<span class="text-secondary" dir="ltr">{(duration / 1000).toFixed(2)} {$LL.common.sec()}</span
			>
			<button
				class="material-icons-outlined"
				title={$labels.camAdd()}
				onclick={() => browseAnimation(-2)}>add</button
			>
		</div>
		<div class="lanes" bind:this={list}>
			{#each stack as item, i}
				{@const ranges = screenRanges(item, duration)}
				{@const name = $labels[item.kind]()}
				{@const detail = targets[item.target] + (item.target === 'text' ? ' ' + item.layer : '')}
				<div class="lane flex items-center" class:chosen={i === index}>
					<button
						class="flex items-center grow gap-2 text-start min-w-0"
						class:opacity-50={!item.enabled}
						aria-pressed={i === index}
						onclick={() => select(i)}
						title={name +
							' ' +
							detail +
							' ' +
							(item.end === null
								? $common.entire()
								: ranges
										.map(
											(r) =>
												`${Math.round(r.startTime) / 1000}–${Math.round(r.endTime) / 1000} ${$LL.common.sec()}`
										)
										.join(', '))}
					>
						<span class="min-w-0 flex-1">
							<strong class="block truncate">{i + 1} {name}</strong>
							<span class="block truncate text-secondary">{detail}</span>
						</span>
						<span class="track" dir="ltr">
							{#each ranges as range}
								<span
									class="bar"
									style:left={(100 * range.startTime) / duration + '%'}
									style:width={(100 * (range.endTime - range.startTime)) / duration + '%'}
								></span>
							{/each}
							<span class="playhead" style:left={(100 * time) / duration + '%'}></span>
						</span>
					</button>
					<button
						class="material-icons-outlined"
						disabled={locked(item)}
						aria-pressed={item.enabled}
						title={item.enabled ? $layerCopy.layerHide() : $layerCopy.layerShow()}
						aria-label={(item.enabled ? $layerCopy.layerHide() : $layerCopy.layerShow()) +
							' ' +
							(i + 1) +
							' ' +
							name}
						onclick={() => set({ enabled: !item.enabled }, item)}
						>{item.enabled ? 'visibility' : 'visibility_off'}</button
					>
				</div>
			{/each}
		</div>
		{#key fx}
			<div class="overflow-y-auto overflow-x-hidden min-h-0 border-t border-color px-3 pb-3">
				<div class="toolbar flex items-center justify-between py-1">
					<strong class="grow min-w-0 break-words">{index + 1} {$labels[fx.kind]()}</strong>
					<button
						class="material-icons-outlined"
						title={$LL.style.savePreset()}
						onclick={() => saveCamera({ cameraMotion: [fx], append: true })}>bookmark_add</button
					>
					<button
						class="material-icons-outlined"
						title={fx.locked ? $layerCopy.layerUnlock() : $layerCopy.layerLock()}
						onclick={() => set({ locked: !fx.locked })}>{fx.locked ? 'lock' : 'lock_open'}</button
					>
					{#each [-1, 1] as step}
						<button
							class="material-icons-outlined"
							disabled={locked(fx) || !stack[index + step] || locked(stack[index + step])}
							title={actionLabel(step === 1 ? 'LAYER_FORWARD' : 'LAYER_BACKWARD')}
							onclick={() => move(step)}>{step === 1 ? 'arrow_downward' : 'arrow_upward'}</button
						>
					{/each}
					<button
						class="material-icons-outlined"
						disabled={locked(fx)}
						title={$common.duplicate()}
						onclick={() => add(fx)}>content_copy</button
					>
					<button
						class="material-icons-outlined"
						disabled={locked(fx)}
						title={$LL.common.delete()}
						onclick={() => move(0)}>delete_outline</button
					>
				</div>
				{@render targetPicker()}
				<fieldset disabled={locked(fx)} class="min-w-0">
					{@render slider('intensity', $common.intensity())}
					{@render slider('speed', $common.speed(), 300)}
					{#if ['impact', 'bounce', 'whipPan', 'pan'].includes(fx.kind)}{@render slider(
							'direction',
							$common.direction()
						)}{/if}
					{#if ['impact', 'bounce', 'whipPan'].includes(fx.kind)}{@render slider(
							'damping',
							$labels.camDamping()
						)}{/if}
					{#if fx.kind === 'punch'}{@render slider('hold', $labels.camHold())}{/if}
					{#if target !== 'text'}
						<div class="flex items-center gap-2 my-3">
							{$labels.camEdge()}
							{#if fx.edge === 0}<StyleInfo description={$labels.edgeHelp()} />{/if}
							<select
								class="grow min-w-0"
								aria-label={$labels.camEdge()}
								value={fx.edge}
								onchange={(e) => set({ edge: +e.currentTarget.value })}
							>
								{#each [$labels.camCrop(), $labels.camMirror(), $labels.camRepeat(), $common.blur(), $labels.camStretch(), $LL.common.none()] as label, i}<option
										value={i}>{label}</option
									>{/each}
							</select>
						</div>
						{#if fx.edge === 3}{@render slider('edgeBlur', $common.blur())}{/if}{/if}
					<details open>
						<InspectorHeading title={$common.timing()} />
						{#if fx.kind === 'zoomIn' || fx.kind === 'zoomOut'}
							<label class="flex items-center gap-2 mb-2">
								<input
									type="checkbox"
									checked={fx.keepZoom}
									onchange={(e) => set({ keepZoom: e.currentTarget.checked })}
								/>
								{$labels.camKeepZoom()}
							</label>
						{/if}
						<label class="flex items-center gap-2 mb-2"
							><input
								type="checkbox"
								checked={fx.end === null}
								onchange={(e) =>
									set(
										screenTiming(
											e.currentTarget.checked
												? []
												: [{ startTime: time, endTime: Math.min(duration, time + 3000) }]
										)
									)}
							/>
							{$common.entire()}</label
						>
						{#if fx.end !== null}<TimedRangesControl
								value={screenRanges(fx, duration)}
								onChange={(v) => set(screenTiming(v))}
							/>{/if}
						{@render slider('fadeIn', $common.fadeIn(), 10000)}
						{@render slider('fadeOut', $common.fadeOut(), 10000)}
					</details>
					<details>
						<InspectorHeading title={$common.advanced()} />
						{#if !['breathing', 'zoomIn', 'zoomOut', 'punch', 'pendulum', 'roll', 'spin', 'wobble'].includes(fx.kind)}
							{@render slider('x', $labels.camX())}
							{#if fx.kind !== 'swing'}{@render slider('y', $labels.camY())}{/if}
						{/if}
						{#if fx.kind === 'spin'}
							<label class="flex items-center gap-2 my-2"
								><input
									type="checkbox"
									checked={fx.direction >= 50}
									onchange={(event) => set({ direction: event.currentTarget.checked ? 100 : 0 })}
								/>{$labels.reverse()}</label
							>
							<label class="flex items-center justify-between my-2"
								>{$labels.turnCount()}
								<select
									value={Math.ceil(fx.rotation / 20)}
									onchange={(event) => set({ rotation: +event.currentTarget.value * 20 })}
								>
									{#each [0, 1, 2, 3, 4, 5] as turns}<option value={turns}>{turns}</option>{/each}
								</select>
							</label>
						{:else if !['breathing', 'zoomIn', 'zoomOut', 'punch', 'pan'].includes(fx.kind)}{@render slider(
								'rotation',
								$labels.camAngle()
							)}{/if}
						{#if fx.kind !== 'pan'}
							{@render slider('pivotX', $labels.camPivotX())}
							{@render slider('pivotY', $labels.camPivotY())}
						{/if}
						{#if ['handheld', 'shake', 'earthquake', 'drift', 'wobble'].includes(fx.kind)}
							{@render slider('seed', $common.seed(), 9999)}
						{/if}
					</details>
					<button
						class="btn w-full py-2"
						onclick={() =>
							set({
								...cameraDefaults(fx.kind, time),
								target: fx.target,
								layer: fx.layer,
								additionalRanges: []
							})}>{$common.reset()}</button
					>
				</fieldset>
			</div>
		{/key}
	{:else}
		<div class="p-5 text-secondary text-center">
			<span class="material-icons-outlined text-3xl! mb-2" aria-hidden="true">animation</span>
			<p>{$labels.emptyMovement()}</p>
		</div>
	{/if}
</section>

<style>
	.camera {
		container-type: inline-size;
	}
	@container (width < 314px) {
		.toolbar {
			flex-wrap: wrap;
		}
		.toolbar strong {
			width: 100%;
			padding-block: 4px;
		}
	}
	.lanes {
		max-height: 32%;
		flex-shrink: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 0 6px 6px;
	}
	.lane {
		padding-inline-start: 6px;
		border: 1px solid transparent;
		border-radius: 6px;
		font-size: 11px;
		line-height: 16px;
	}
	.lane > button:first-child {
		padding-block: 4px;
	}
	.lane:hover,
	.material-icons-outlined:enabled:hover {
		background: var(--bg-accent);
	}
	.lane.chosen {
		background: color-mix(in srgb, var(--accent-primary) 14%, transparent);
		border-color: color-mix(in srgb, var(--accent-primary) 45%, transparent);
	}
	.chosen strong,
	button:enabled:hover,
	.setting button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	.track {
		position: relative;
		flex: 0 0 52%;
		height: 15px;
		border-radius: 4px;
		overflow: hidden;
		background:
			repeating-linear-gradient(
				to right,
				transparent 0 calc(25% - 1px),
				var(--border-color) calc(25% - 1px) 25%
			),
			var(--bg-primary);
	}
	.bar,
	.playhead {
		position: absolute;
		height: 100%;
	}
	.bar {
		min-width: 3px;
		border-radius: 4px;
		background: var(--accent-primary);
	}
	.lane:not(.chosen) .bar {
		opacity: 0.61;
	}
	.playhead {
		width: 1px;
		background: #ff6868;
	}
	button,
	select {
		cursor: pointer;
	}
	button:disabled,
	fieldset:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.material-icons-outlined {
		font-size: 17px;
		padding: 7px;
		border-radius: 5px;
	}
	.reset {
		font-size: 14px;
		padding: 4px;
	}
	.setting {
		margin-block: 10px;
	}
	details {
		border-block-start: 1px solid var(--border-color);
	}
	select {
		padding: 8px;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 6px;
		font-weight: 600;
		color: inherit;
	}
	@media (any-pointer: coarse) {
		.material-icons-outlined {
			padding: 11px;
		}
		.reset {
			padding: 7px;
		}
	}
</style>
