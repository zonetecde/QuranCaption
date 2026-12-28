<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import StudioSelection from '../StudioSelection.svelte';

	import Item from '$lib/components/shared/MenuItem.svelte';
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import EffectSetting from './EffectSetting.svelte';
	import StackActions from './StackActions.svelte';
	import EmptySearch from '../EmptySearch.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { editDocument } from '$lib/editor/session/projectSession';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import {
		cameraDefaults,
		cameraKinds,
		editFreeCamera,
		freeCameraFields,
		freeFields,
		type FreeField,
		type CameraMotion
	} from '$lib/core/cameraMotion';
	import { sampleCurve, writeKey } from '$lib/core/keyframes';
	import { screenRanges, screenTiming } from '$lib/services/styles/TimedOverlayRanges';
	import NumberControl from '../styleEditor/controls/NumberControl.svelte';
	import KeyframeControls from '../styleEditor/KeyframeControls.svelte';
	import KeyframeMenu from '../styleEditor/KeyframeMenu.svelte';
	import EasingIcon from './EasingIcon.svelte';
	import { animationLabels as labels, freeCameraLabels } from './animationLabels';
	import {
		favoriteRank,
		screenLabels as common,
		animationFilters,
		focusLibraryItem
	} from './animationUi.svelte';
	import InspectorHeading from '../../InspectorHeading.svelte';
	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import { layerCopy } from '../../videoPreview/layers';
	import LL from '$lib/i18n/i18n-svelte';
	import AnimationCard from './AnimationCard.svelte';
	import { animationScope } from '$lib/editor/styles/animations';
	import TimedRangesControl from '../styleEditor/controls/TimedRangesControl.svelte';

	let {
		layer,
		controls = false,
		query = '',
		clear
	}: {
		layer: string;
		controls?: boolean;
		query?: string;
		clear?: () => void;
	} = $props();
	const choices = $derived(
		cameraKinds
			.filter((kind) => $labels[kind]().toLocaleLowerCase().includes(query))
			.sort((a, b) => favoriteRank('motion:' + a) - favoriteRank('motion:' + b))
	);
	const project = $derived(globalState.currentProject!);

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
			['global', 'overlay', 'video-frame', 'audio-visualizer'].includes(layer) ||
			layer.startsWith('track:')
	);
	/** @param {CameraMotion} item Movement in the stack. @returns {boolean} Respect inherited text locks. */
	function locked(item: CameraMotion): boolean {
		return item.locked || (item.target === 'text' && !!layerFlags(content, item.layer).locked);
	}
	const range = $derived(
		fx && screenRanges(fx, duration, true).findLast((r) => r.startTime <= time)
	);
	const start = $derived(range?.startTime ?? fx?.start ?? 0);
	const local = $derived(Math.max(0, time - start));
	const inside = $derived(range && time < range.endTime);
	const panel = $derived(panelContext(project, 'camera-inspector'));
	let menu: ReturnType<typeof KeyframeMenu>;

	$effect(() => {
		if (!controls || !fx?.curves) return;
		const owner = panel,
			item = fx;
		if (locked(item) || !item.enabled) owner.dragCamera = undefined;
		return () => {
			if (owner.dragCamera === item) owner.dragCamera = undefined;
		};
	});

	/** @param {number} ms Temps de la clé dans la plage. @returns {void} */
	function seek(ms: number): void {
		const timeline = project.projectEditorState.timeline;
		timeline.cursorPosition = timeline.movePreviewTo = start + ms;
	}

	/** @param {FreeField} field Axe à modifier. @param {number} [value] Valeur ou suppression.
	 * @param {boolean} [insert] Activer les clés sur cet axe. @returns {void} */
	function edit(field: FreeField, value?: number, insert = false): void {
		if (locked(fx) || !inside) return;
		editDocument(content, 'edit camera', () => editFreeCamera(fx, field, local, value, insert));
	}

	/** @param {number} i Index of the selected motion. @returns {void} Open the matching settings. */
	function select(i: number): void {
		preferences.cameraIndex = i;
		if (i >= 0) focusLibraryItem(project);
	}
	/** @param {CameraMotion['kind']}  kind Movement type. @returns {number} Matching instance on the chosen target. */
	function motionIndex(kind: CameraMotion['kind']): number {
		/** @param {CameraMotion} item Movement. @returns {boolean} Same destination and type. */
		const matches = (item: CameraMotion) =>
			item.kind === kind && item.target === target && (target !== 'text' || item.layer === layer);
		return fx && matches(fx) ? index : stack.findIndex(matches);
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
		if (controls) select(Math.min(to, stack.length - 1));
		else {
			preferences.cameraIndex = Math.min(index > from ? index - 1 : index, stack.length - 1);
		}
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
	<EffectSetting
		changed={value !== defaults[field]}
		historyLabel="edit camera"
		{name}
		{value}
		{max}
		unit={field.startsWith('fade') ? 'ms' : field === 'seed' ? '' : '%'}
		time={local}
		keys={field === 'intensity' ? fx.keys : undefined}
		toggle={key}
		change={(n) => {
			if (field === 'intensity' && fx.keys.length) key(n);
			else set({ [field]: n });
		}}
		reset={() =>
			field === 'intensity' && fx.keys.length
				? key(defaults.intensity)
				: set({ [field]: defaults[field] })}
	/>
{/snippet}

{#snippet freeControls()}
	<button
		type="button"
		class="btn my-2 flex w-full items-center justify-center gap-2"
		data-free-field="drag"
		aria-pressed={panel.dragCamera === fx}
		disabled={!fx.enabled}
		onclick={() => (panel.dragCamera = panel.dragCamera === fx ? undefined : fx)}
	>
		<span class="material-icons-outlined" aria-hidden="true">open_with</span>
		{$labels.camDrag()}
	</button>
	<KeyframeMenu bind:this={menu} />
	{#each freeFields as field (field)}
		{@const [initial, min, max] = freeCameraFields[field]}
		{@const name = $labels[freeCameraLabels[field]]()}
		{@const keys = fx.curves?.[field] ?? []}
		{@const value = sampleCurve(keys, local, fx[field])}
		{@const previous = keys.findLast(
			(k) => k.time < local && k.time + start < (range?.endTime ?? duration)
		)}
		{@const next = keys.find(
			(k) => k.time > local && k.time + start < (range?.endTime ?? duration)
		)}
		{@const active = keys.some((k) => k.time === local)}
		<div data-free-field={field} class="mb-2">
			<div class="flex items-center flex-wrap gap-1">
				<span class="grow">{name}</span>
				{#if field === 'z'}<StyleInfo description={$labels.camDepthHelp()} />{/if}
				{#if keys.length}
					<button
						class="p-1"
						title={$labels.easing()}
						aria-label={$labels.easing() + ' ' + name}
						onclick={(e) => menu.show(e, [keys])}
					>
						<EasingIcon mode={keys[0].easing ?? 'linear'} />
					</button>
				{/if}
				<KeyframeControls
					{active}
					curves={[keys]}
					hasPrevious={!!previous}
					hasNext={!!next}
					toggleDisabled={!inside}
					onPrevious={() => previous && seek(previous.time)}
					onNext={() => next && seek(next.time)}
					onToggle={() => edit(field, active ? undefined : value, true)}
				/>
				<button
					class="material-icons-outlined"
					title={$common.reset() + ' ' + name}
					disabled={!inside}
					onclick={() => edit(field, initial)}>restart_alt</button
				>
			</div>
			<fieldset
				disabled={!inside}
				class="grid grid-cols-[minmax(0,1fr)_80px] items-center gap-3 min-w-0"
			>
				<NumberControl
					historyLabel="edit camera"
					inspectorLabel={name}
					style={{ valueMin: min, valueMax: max, step: 0.1 }}
					sliderMax={max}
					unit={['rotation', 'pitch', 'yaw', 'fov'].includes(field) ? '°' : '%'}
					value={Number(value.toFixed(2))}
					onChange={(n) => {
						if (n !== '' && Number.isFinite(Number(n))) edit(field, Number(n));
					}}
				/>
			</fieldset>
		</div>
	{/each}
{/snippet}

{#snippet targetPicker()}
	<div class="flex items-center gap-2">
		<Select
			class="camera-target flex-1"
			label={$labels.cameraMotion()}
			value={target}
			disabled={controls && locked(fx)}
			options={Object.entries(targets).map(([id, label]) => ({
				value: id as CameraMotion['target'],
				label,
				disabled: id === 'text' && blocked
			}))}
			onChange={(target) => {
				if (controls) set({ target, layer });
				else preferences.cameraTarget = target;
			}}
		/>

		<StyleInfo description={$labels.camHelp()} />
	</div>
	{#if blocked && target === 'text'}<p class="text-secondary">{$labels.camSelect()}</p>{/if}
{/snippet}

<section
	class="camera flex flex-col min-h-0 w-full text-xs bg-secondary text-primary"
	class:h-full={controls}
>
	{#if !controls}
		<div
			use:rememberScroll={panelContext(project, 'camera-library')}
			class="overflow-y-auto overflow-x-hidden px-(--studio-pad) pb-3"
		>
			<div class="mb-2">{@render targetPicker()}</div>

			<div class="grid grid-cols-2 gap-2">
				{#each choices as kind (kind)}
					{@const id = 'motion:' + kind}

					{@const existing = motionIndex(kind)}
					{@const motion = {
						...cameraDefaults(kind, time),
						target: preferences.cameraTarget,
						layer
					}}
					<fieldset disabled={existing < 0 && motion.target === 'text' && blocked} class="min-w-0">
						<AnimationCard
							scope={animationScope(project, layer)}
							family={-1}
							variant={0}
							{id}
							name={$labels[kind]()}
							combo={{
								animations: {},
								look: {},
								camera: {
									cameraMotion: [
										stack[existing] ??
											(kind === 'freeCamera'
												? {
														...motion,
														end: 3200,
														curves: {
															zoom: [
																{ time: 0, value: 100, easing: 'easeInOut' },
																{ time: 1600, value: 150 },
																{ time: 3200, value: 100 }
															]
														}
													}
												: motion)
									],
									append: true
								}
							}}
							selected={existing >= 0}
							muted={existing >= 0 && !stack[existing].enabled}
							ondeselect={existing >= 0 && !locked(stack[existing])
								? () => move(0, existing)
								: undefined}
							onselect={() => (existing < 0 ? add(motion) : select(existing))}
						/>
					</fieldset>{:else}{#if clear}<div class="col-span-full">
							<EmptySearch filters {clear} />
						</div>{/if}{/each}
			</div>
		</div>
	{:else if fx}
		{#key fx}
			<div
				use:rememberScroll={panel}
				class="min-h-0 overflow-y-auto px-(--studio-pad) pb-3 text-[13px]"
			>
				<StudioSelection
					title={$labels.cameraMotion()}
					name={$labels[fx.kind]()}
					id={'motion:' + fx.kind}
					src={fx.kind === 'freeCamera'
						? undefined
						: '/styles/animations/thumb-' + fx.kind + '.jpg'}
					strip
					multiple
					open={() => (animationFilters(project).gallery = true)}
					muted={!fx.enabled}
					locked={locked(fx)}
					toggle={() => set({ enabled: !fx.enabled })}
					count={stack.length}
					{index}
					next={() => select((index + 1) % stack.length)}
				>
					{#snippet actions()}
						{#each stack as item, i (item)}
							{#if i !== index}<Item onclick={() => select(i)}
									>{i + 1} {$labels[item.kind]()} {targets[item.target]}</Item
								>{/if}
						{/each}
						<Item onclick={() => set({ locked: !fx.locked })}
							>{fx.locked ? $layerCopy.layerUnlock() : $layerCopy.layerLock()}</Item
						><StackActions
							locked={locked(fx)}
							canUp={!!stack[index - 1] && !locked(stack[index - 1])}
							canDown={!!stack[index + 1] && !locked(stack[index + 1])}
							move={(step) => move(step)}
							duplicate={() => add(fx)}
							remove={() => move(0)}
						/>
					{/snippet}</StudioSelection
				>
				{@render targetPicker()}
				<fieldset disabled={locked(fx)} class="min-w-0">
					{#if fx.curves}
						{@render freeControls()}
					{:else}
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
					{/if}
					{#if target !== 'text'}
						<div class="flex items-center gap-2 my-3">
							{$labels.camEdge()}
							{#if fx.edge === 0}<StyleInfo description={$labels.edgeHelp()} />{/if}
							<Select
								class="grow"
								label={$labels.camEdge()}
								value={fx.edge}
								options={[
									$labels.camCrop(),
									$labels.camMirror(),
									$labels.camRepeat(),
									$common.blur(),
									$labels.camStretch(),
									$LL.common.none()
								].map((label, value) => ({ label, value }))}
								onChange={(edge) => set({ edge })}
							/>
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
					{#if !fx.curves}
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
									<Select
										value={Math.ceil(fx.rotation / 20)}
										options={[0, 1, 2, 3, 4, 5].map((value) => ({ value, label: String(value) }))}
										onChange={(turns) => set({ rotation: turns * 20 })}
									/>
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
					{/if}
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
	[data-free-field='drag'][aria-pressed='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
		box-shadow: inset 0 0 0 1px currentColor;
	}
	button:enabled:hover {
		color: var(--accent-primary);
	}
	button {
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
	@media (any-pointer: coarse) {
		.material-icons-outlined {
			min-height: 44px;
			min-width: 44px;
		}
	}

	details {
		border-block-start: 1px solid var(--border-color);
	}

	@media (any-pointer: coarse) {
		.material-icons-outlined {
			padding: 11px;
		}
	}
</style>
