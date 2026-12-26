<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { editDocument } from '$lib/editor/session/projectSession';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { cameraDefaults, movements, type CameraMotion } from '$lib/core/cameraMotion';
	import { sampleCurve, writeKey } from '$lib/core/keyframes';
	import { screenRanges, screenTiming } from '$lib/services/styles/TimedOverlayRanges';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { animationLabels as labels } from './animationLabels';
	import { screenLabels as common, animationUi } from './animationUi.svelte';
	import { layerCopy } from '../../videoPreview/layers';
	import { actionLabel } from '$lib/i18n/shortcutKey';
	import LL from '$lib/i18n/i18n-svelte';
	import AnimationCard from './AnimationCard.svelte';
	import { animationScope } from '$lib/editor/styles/animations';
	import { saveCamera } from './animationUi.svelte';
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
	const duration = $derived(
		Math.max(1, content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms)
	);
	const stack = $derived(content.cameraMotion);
	const index = $derived(Math.min(preferences.cameraIndex, stack.length - 1));
	const fx = $derived(stack[index]);
	const target = $derived(fx?.target ?? preferences.cameraTarget);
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
	const locked = $derived(
		fx?.locked || (fx?.target === 'text' && layerFlags(content, fx.layer).locked)
	);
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

	/** @param {number} i Stack index. @returns {void} Keep controls accessible on touch. */
	function select(i: number): void {
		preferences.cameraIndex = i;
		if (i >= 0) {
			inspector.open = true;
			animationUi.inspectorHint++;
		}
	}
	/** @param {Partial<CameraMotion>} patch Settings for one movement. @returns {void} */
	function set(patch: Partial<CameraMotion>): void {
		if (!fx || (locked && patch.locked === undefined)) return;
		editDocument(content, 'edit camera', () => Object.assign(fx, patch));
	}
	/** @param {CameraMotion} motion Fresh movement or copy. @returns {void} */
	function add(motion: CameraMotion): void {
		editDocument(content, 'add camera', () => stack.push(JSON.parse(JSON.stringify(motion))));
		select(stack.length - 1);
	}
	/** @param {number} step Direction or zero to remove. @returns {void} */
	function move(step: number): void {
		const to = index + step;
		if (locked || !stack[to] || stack[to].locked) return;
		editDocument(content, 'edit camera', () => {
			const [item] = stack.splice(index, 1);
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
	<div class="flex items-center justify-between">
		{name}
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
	</div>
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
{/snippet}

<section
	class="camera flex flex-col gap-2 min-h-0 overflow-y-auto p-3 text-xs bg-secondary text-primary"
	class:h-full={controls}
>
	<select
		aria-label={$labels.cameraMotion()}
		disabled={locked}
		value={target}
		onchange={(e) => {
			const target = e.currentTarget.value as CameraMotion['target'];
			if (fx) set({ target, layer });
			else preferences.cameraTarget = target;
		}}
	>
		{#each Object.entries(targets) as [id, label]}<option
				value={id}
				disabled={id === 'text' && blocked}>{label}</option
			>{/each}
	</select>
	{#if !controls}
		<p class="text-secondary">{$labels.camHelp()}</p>
		{#if blocked}<p>{$labels.camSelect()}</p>{/if}
		{#each stack as item, i}
			<button class="btn" aria-pressed={index === i} onclick={() => select(i)}>
				{item.enabled ? '' : '○ '}{i + 1}
				{$labels[item.kind]()}
				{targets[item.target]}
				{item.target === 'text' ? item.layer : ''}
				{item.end === null
					? $common.entire()
					: screenRanges(item, duration)
							.map(
								(r) => Math.round(r.startTime) / 1000 + '–' + Math.round(r.endTime) / 1000 + ' s'
							)
							.join(', ')}
			</button>
		{/each}
		<button class="btn" aria-pressed={!fx} onclick={() => select(-1)}>+ {$labels.camAdd()}</button>
		<div class="grid grid-cols-2 gap-2">
			{#each movements as kind}
				{@const id = 'motion:' + kind}
				{#if (!favorites || settings.animationFavorites.includes(id)) && $labels[kind]()
						.toLocaleLowerCase()
						.includes(query)}
					{@const motion = {
						...cameraDefaults(kind, time),
						target: preferences.cameraTarget,
						layer
					}}
					<fieldset disabled={motion.target === 'text' && blocked} class="min-w-0">
						<AnimationCard
							scope={animationScope(project, layer)}
							family={-1}
							variant={0}
							{hover}
							{id}
							name={$labels[kind]()}
							combo={{ animations: {}, look: {}, camera: { cameraMotion: [motion], append: true } }}
							onselect={() => add(motion)}
						/>
					</fieldset>
				{/if}
			{/each}
		</div>
	{:else if fx}
		<div class="flex items-center justify-between">
			<strong>{$labels[fx.kind]()}</strong>
			<button
				class="material-icons-outlined"
				title={$LL.style.savePreset()}
				onclick={() => saveCamera({ cameraMotion: [fx], append: true })}>bookmark_add</button
			>
			<button
				class="material-icons-outlined"
				disabled={locked}
				title={fx.enabled ? $layerCopy.layerHide() : $layerCopy.layerShow()}
				onclick={() => set({ enabled: !fx.enabled })}
				>{fx.enabled ? 'visibility' : 'visibility_off'}</button
			>
			<button
				class="material-icons-outlined"
				title={fx.locked ? $layerCopy.layerUnlock() : $layerCopy.layerLock()}
				onclick={() => set({ locked: !fx.locked })}>{fx.locked ? 'lock' : 'lock_open'}</button
			>
		</div>
		<fieldset disabled={locked} class="min-w-0 flex flex-col gap-2">
			<div class="flex justify-around">
				{#each [-1, 1] as step}
					<button
						class="material-icons-outlined"
						disabled={!stack[index + step] || stack[index + step].locked}
						title={actionLabel(step === 1 ? 'LAYER_FORWARD' : 'LAYER_BACKWARD')}
						onclick={() => move(step)}>{step === 1 ? 'arrow_downward' : 'arrow_upward'}</button
					>
				{/each}
				<button class="material-icons-outlined" title={$common.duplicate()} onclick={() => add(fx)}
					>content_copy</button
				>
				<button class="material-icons-outlined" title={$LL.common.delete()} onclick={() => move(0)}
					>delete_outline</button
				>
			</div>
			{@render slider('intensity', $common.intensity())}
			{@render slider('speed', $common.speed(), 300)}
			{#if ['impact', 'bounce', 'whipPan', 'pan', 'spin'].includes(fx.kind)}{@render slider(
					'direction',
					$common.direction()
				)}{/if}
			{#if ['impact', 'bounce', 'whipPan'].includes(fx.kind)}{@render slider(
					'damping',
					$labels.camDamping()
				)}{/if}
			{#if fx.kind === 'punch'}{@render slider('hold', $labels.camHold())}{/if}
			{#if target !== 'text'}<label
					>{$labels.camEdge()}
					<select value={fx.edge} onchange={(e) => set({ edge: +e.currentTarget.value })}>
						{#each [$labels.camCrop(), $labels.camMirror(), $labels.camRepeat(), $common.blur(), $labels.camStretch(), $LL.common.none()] as label, i}<option
								value={i}>{label}</option
							>{/each}
					</select></label
				>
				{#if fx.edge === 0}<small>{$labels.edgeHelp()}</small>{/if}
				{#if fx.edge === 3}{@render slider('edgeBlur', $common.blur())}{/if}{/if}
			<details open>
				<summary>{$common.timing()}</summary>
				<label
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
				<summary>{$common.advanced()}</summary>
				{#if !['breathing', 'zoomIn', 'zoomOut', 'punch', 'pendulum', 'roll', 'spin', 'wobble'].includes(fx.kind)}
					{@render slider('x', $labels.camX())}
					{@render slider('y', $labels.camY())}
				{/if}
				{#if !['breathing', 'zoomIn', 'zoomOut', 'punch', 'pan'].includes(fx.kind)}{@render slider(
						'rotation',
						$labels.camAngle()
					)}{/if}
				{@render slider('pivotX', $labels.camPivotX())}
				{@render slider('pivotY', $labels.camPivotY())}
				{@render slider('seed', $common.seed(), 9999)}
			</details>
			<button
				class="btn"
				onclick={() =>
					set({
						...cameraDefaults(fx.kind, time),
						target: fx.target,
						layer: fx.layer,
						additionalRanges: []
					})}>{$common.reset()}</button
			>
		</fieldset>
	{:else}<p>{$labels.camAdd()}</p>{/if}
</section>

<style>
	.camera > * {
		flex-shrink: 0;
	}
	select,
	summary {
		padding: 8px;
		background: var(--bg-primary);
		border-radius: 6px;
		color: inherit;
		cursor: pointer;
	}
	summary {
		font-weight: 600;
		margin-block: 6px;
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: var(--bg-accent);
	}
	button:disabled {
		opacity: 0.45;
	}
	.material-icons-outlined {
		font-size: 19px;
		padding: 6px;
	}
</style>
