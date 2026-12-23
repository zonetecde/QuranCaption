<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { pickColor } from '../../colorPicker';
	import { type Track } from '$lib/classes/timeline/tracks';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { frameRate, frameTime, playbackFps, toMs } from '$lib/core/time';
	import {
		transitionCatalog,
		type TrackTransition,
		type TransitionAlignment,
		type TransitionEffect
	} from '$lib/core/transitions';
	import { planTransition, transitionCuts } from '$lib/editor/timeline/transitionPlan';
	import { setTransition } from '$lib/editor/timeline/timelineTransitions';
	import LL from '$lib/i18n/i18n-svelte';
	import { transitionLabels as labels } from '$lib/i18n/touchTimeline';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { inputHistory } from '../../inputHistory';
	import { inspector } from '../../timeline/timelineAssetClipboard.svelte';

	let { selected }: { selected: { track: Track; transition: TrackTransition } } = $props();
	const project = $derived(globalState.currentProject!);
	const track = $derived(selected.track);
	const transition = $derived(selected.transition);
	const rate = $derived(frameRate(playbackFps(globalState.getExportState.fps)));
	const frameCount = $derived(
		Math.round((transition.duration * rate.fps) / (1000 * rate.fpsDenominator))
	);
	const kind = $derived(transitionCatalog[transition.effect].kind);
	const cut = $derived(
		transitionCuts(project, track).find(
			(item) =>
				item.outgoingId === transition.outgoingId && item.incomingId === transition.incomingId
		)
	);
	const maximum = $derived(
		cut
			? planTransition(project, track, cut, transition, transition.duration, transition.alignment)
					?.maximum
			: undefined
	);
	const alignments = ['end', 'center', 'start'] as const;
	const presets = {
		linear: [1 / 3, 2 / 3],
		easeIn: [0, 0],
		easeOut: [1, 1],
		smooth: [0, 1]
	} as const;
	const curveMode = $derived(
		(Object.keys(presets) as (keyof typeof presets)[]).find(
			(name) => presets[name][0] === transition.curve[0] && presets[name][1] === transition.curve[1]
		) ?? 'custom'
	);
	const effects = Object.keys(transitionCatalog) as TransitionEffect[];
	const angles: TransitionEffect[] = [
		'push',
		'slide',
		'edge-wipe',
		'clock-wipe',
		'barn-door',
		'diamond-iris',
		'rectangle-iris'
	];
	const softness: TransitionEffect[] = [
		'edge-wipe',
		'clock-wipe',
		'barn-door',
		'circle-iris',
		'diamond-iris',
		'rectangle-iris'
	];
	const strength: TransitionEffect[] = ['blur-dissolve', 'zoom-in', 'zoom-out'];
	let saving = $state(false);
	let presetName = $state('');

	/** @param {Partial<TrackTransition>} changes Inspector edit. @returns {void} */
	function change(changes: Partial<TrackTransition>): void {
		if (track.locked || !cut) return;
		const next = { ...transition, ...changes };
		const plan = planTransition(project, track, cut, next, next.duration, next.alignment);
		if (plan) setTransition(project, track, plan.transition);
	}

	/** @param {0|1} index Control point. @param {number} point Progress ordinate in [0, 1]. @returns {void} */
	function updateCurve(index: 0 | 1, point: number): void {
		const curve: [number, number] = [...transition.curve];
		curve[index] = point;
		if (curve[0] > curve[1]) curve[index === 0 ? 1 : 0] = point;
		change({ curve });
	}

	/** @param {number} duration Requested duration in milliseconds. @param {HTMLInputElement} field Edited control. @returns {void} */
	function changeDuration(duration: number, field: HTMLInputElement): void {
		if (Number.isFinite(duration) && duration > 0) change({ duration });
		const current = track.transitions.find(
			(item) =>
				item.outgoingId === transition.outgoingId && item.incomingId === transition.incomingId
		);
		if (current)
			field.value = String(
				field.name === 'frames'
					? Math.round((current.duration * rate.fps) / (1000 * rate.fpsDenominator))
					: current.duration / 1000
			);
	}

	/** @returns {void} Stores the selected look and timing as a user preset. */
	function save(): void {
		const name = presetName.trim();
		if (!name) return;
		const preferences = globalState.settings!.transitionSettings;
		preferences.presets = [
			...preferences.presets,
			{
				id: crypto.randomUUID(),
				name,
				effect: transition.effect,
				curve: [...transition.curve],
				settings: { ...transition.settings },
				duration: transition.duration,
				alignment: transition.alignment
			}
		];
		presetName = '';
		saving = false;
		void Settings.save();
	}
</script>

<aside class="flex h-full min-h-0 flex-col overflow-hidden bg-secondary">
	<header class="flex items-center justify-between border-b border-color px-3 py-2">
		<strong class="flex items-center gap-2 text-sm"
			><span class="material-icons-outlined text-base text-accent" aria-hidden="true">gradient</span
			>{$labels.title()}</strong
		>
		{#if display.compact}<button
				type="button"
				class="material-icons-outlined text-lg"
				aria-label={$LL.common.close()}
				onclick={() => (inspector.open = false)}>close</button
			>{/if}
	</header>
	<fieldset
		disabled={track.locked}
		class="min-h-0 space-y-3 overflow-y-auto p-3 text-sm"
		data-transition-inspector
	>
		<label class="control">
			<span>{$labels.effects[transition.effect]()}</span>
			<select
				class="input"
				value={transition.effect}
				onchange={({ currentTarget }) =>
					change({ effect: currentTarget.value as TransitionEffect, settings: {} })}
			>
				{#each effects.filter((effect) => transitionCatalog[effect].kind === kind) as effect (effect)}
					<option value={effect}>{$labels.effects[effect]()}</option>
				{/each}
			</select>
		</label>
		<div class="grid grid-cols-2 gap-2">
			<label class="control"
				>{$labels.duration()}
				<input
					class="input w-full min-w-0"
					type="number"
					dir="ltr"
					min={0.001}
					step="any"
					value={transition.duration / 1000}
					max={maximum === undefined ? undefined : maximum / 1000}
					onchange={({ currentTarget }) =>
						changeDuration(currentTarget.valueAsNumber * 1000, currentTarget)}
				/>
			</label>
			<label class="control"
				>{$labels.frames()}
				<input
					class="input w-full min-w-0"
					name="frames"
					type="number"
					dir="ltr"
					min={1}
					step={1}
					value={frameCount}
					onchange={({ currentTarget }) => {
						const frames = currentTarget.valueAsNumber;
						const ceiling = Math.ceil(
							((maximum ?? transition.duration) * rate.fps) / (1000 * rate.fpsDenominator)
						);
						changeDuration(
							Number.isSafeInteger(frames) && frames > 0
								? toMs(frameTime(Math.min(frames, ceiling), rate))
								: 0,
							currentTarget
						);
					}}
				/>
			</label>
		</div>
		{#if maximum !== undefined}<p class="text-xs text-secondary">
				{$labels.maxDuration()}
				{Number((maximum / 1000).toFixed(3))} s
			</p>{/if}
		<label class="control"
			>{$labels.alignment()}
			<select
				class="input"
				value={transition.alignment}
				onchange={({ currentTarget }) => {
					change({ alignment: currentTarget.value as TransitionAlignment });
					currentTarget.value =
						track.transitions.find((item) => item.outgoingId === transition.outgoingId)
							?.alignment ?? transition.alignment;
				}}
			>
				{#each alignments as alignment (alignment)}
					<option
						value={alignment}
						disabled={!cut ||
							!planTransition(project, track, cut, transition, transition.duration, alignment)}
					>
						{$labels[alignment]()}
					</option>
				{/each}
			</select>
		</label>
		<label class="control"
			>{$labels.interpolation()}
			<select
				class="input"
				value={curveMode}
				onchange={({ currentTarget }) => {
					const preset = presets[currentTarget.value as keyof typeof presets];
					if (preset) change({ curve: [...preset] });
					else change({ curve: [0.2, 0.8] });
				}}
			>
				{#each Object.keys(presets) as name (name)}
					<option value={name}>{$labels[name as keyof typeof presets]()}</option>
				{/each}
				<option value="custom">{$labels.custom()}</option>
			</select>
		</label>
		<div class="curve" role="img" aria-label={$labels.interpolation()}>
			<div class="curve-grid" aria-hidden="true">
				{#each Array.from({ length: 33 }, (_, i) => i / 32) as t (t)}
					{@const y =
						3 * (1 - t) ** 2 * t * transition.curve[0] +
						3 * (1 - t) * t ** 2 * transition.curve[1] +
						t ** 3}
					<span style:left={t * 100 + '%'} style:bottom={y * 100 + '%'}></span>
				{/each}
			</div>
		</div>
		{#if curveMode === 'custom'}
			{#each [0, 1] as index (index)}
				<label class="control"
					>{index === 0 ? $labels.curveStart() : $labels.curveEnd()}
					<input
						type="range"
						min={0}
						max={1}
						step={0.01}
						value={transition.curve[index]}
						use:inputHistory={'edit transition curve'}
						oninput={({ currentTarget }) =>
							updateCurve(index as 0 | 1, currentTarget.valueAsNumber)}
					/>
				</label>
			{/each}
		{/if}
		{#each [{ id: 'angle', label: 'direction', visible: angles, value: 0, min: 0, max: 360, step: 1 }, { id: 'softness', label: 'softness', visible: softness, value: 0.1, min: 0, max: 1, step: 0.01 }, { id: 'strength', label: 'strength', visible: strength, value: 0.5, min: 0, max: 1, step: 0.01 }] as parameter (parameter.id)}
			{#if parameter.visible.includes(transition.effect)}
				{@const key = parameter.id as 'angle' | 'softness' | 'strength'}
				<label class="control">
					<span
						>{$labels[parameter.label as 'direction' | 'softness' | 'strength']()}
						{transition.settings[key] ?? parameter.value}</span
					>
					<input
						type="range"
						min={parameter.min}
						max={parameter.max}
						step={parameter.step}
						value={transition.settings[key] ?? parameter.value}
						use:inputHistory={'edit transition parameter'}
						oninput={({ currentTarget }) =>
							change({ settings: { ...transition.settings, [key]: currentTarget.valueAsNumber } })}
					/>
				</label>
			{/if}
		{/each}
		{#if transition.effect === 'dip-to-color'}
			<label class="control"
				>{$labels.color()}
				<input
					class="input"
					type="color"
					onclick={pickColor}
					value={transition.settings.color ?? '#000000'}
					use:inputHistory={'edit transition color'}
					oninput={({ currentTarget }) =>
						change({ settings: { ...transition.settings, color: currentTarget.value } })}
				/>
			</label>
		{/if}
		{#if saving}
			<form
				class="flex gap-2"
				onsubmit={(event) => {
					event.preventDefault();
					save();
				}}
			>
				<input
					class="input min-w-0 flex-1"
					aria-label={$labels.presetName()}
					placeholder={$labels.presetName()}
					maxlength={70}
					bind:value={presetName}
				/>
				<button class="btn shrink-0" type="submit" disabled={!presetName.trim()}
					>{$labels.savePreset()}</button
				>
			</form>
		{:else}
			<button class="btn" type="button" onclick={() => (saving = true)}
				>{$labels.savePreset()}</button
			>
		{/if}
	</fieldset>
</aside>

<style>
	.control {
		display: grid;
		gap: 0.25rem;
	}
	.curve {
		padding: 0.4rem;
		border: 1px solid var(--border-color);
		border-radius: 0.35rem;
		background: var(--bg-primary);
	}
	.curve-grid {
		position: relative;
		height: 2rem;
	}
	.curve-grid span {
		position: absolute;
		width: 0.18rem;
		height: 0.18rem;
		border-radius: 50%;
		background: var(--accent-primary);
	}
</style>
