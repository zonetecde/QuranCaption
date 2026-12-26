<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { editDocument } from '$lib/editor/session/projectSession';
	import { environmentDefaults, environments, type Environment } from '$lib/core/cameraMotion';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { animationLabels as labels } from './animationLabels';
	import { screenLabels as common, animationUi } from './animationUi.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import FavoriteButton from '$lib/components/shared/FavoriteButton.svelte';
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import NumberControl from '../styleEditor/controls/NumberControl.svelte';
	import { inputHistory } from '../../inputHistory';

	let {
		controls = false,
		query = '',
		favorites = false
	}: { controls?: boolean; query?: string; favorites?: boolean } = $props();
	const project = $derived(globalState.currentProject!);
	const settings = $derived(globalState.settings!);
	const content = $derived(project.content);
	const env = $derived(content.environment);
	const duration = $derived(content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms);
	const fields = $derived({
		parallax: $labels.mediaParallax(),
		panX: $common.x(),
		panY: $common.y(),
		zoom: $labels.camZoom(),
		brightness: $labels.camBrightness(),
		blur: $labels.camBlur(),
		edgeBlur: $common.blur(),
		opacity: $common.opacity(),
		follow: $labels.followScene(),
		depth: $common.depth(),
		light: $labels.sceneLight(),
		floor: $labels.sceneFloor(),
		fog: $common.fog(),
		dust: $labels.sceneDust(),
		reflection: $common.reflection(),
		seed: $common.seed(),
		start: $common.start(),
		end: $common.end()
	});
	/** @param {Partial<Environment>} patch Options du décor actif. @returns {void} */
	function set(patch: Partial<Environment>): void {
		editDocument(content, 'edit environment', () => Object.assign(env, patch));
	}
	/** @param {string} id Identifiant stable du décor. @returns {void} */
	function favorite(id: string): void {
		const list = settings.animationFavorites;
		settings.animationFavorites = list.includes(id) ? list.filter((v) => v !== id) : [...list, id];
		void Settings.save();
	}
</script>

<section
	class="min-h-0 overflow-y-auto p-3 text-xs bg-secondary text-primary"
	class:h-full={controls}
>
	{#if !controls}
		<div class="grid grid-cols-2 gap-2">
			{#each environments as kind}
				{@const id = 'environment:' + kind}
				{#if (!favorites || settings.animationFavorites.includes(id)) && $labels[kind]()
						.toLocaleLowerCase()
						.includes(query)}
					<div class="relative">
						<button
							class="btn w-full"
							aria-pressed={kind === env.kind}
							onclick={() => {
								if (env.kind !== kind)
									set({
										...environmentDefaults(kind),
										mode: kind === 'staticScene' && env.mode === 1 ? 0 : env.mode,
										parallax: env.parallax,
										pilot: env.pilot
									});
								inspector.open = true;
								animationUi.inspectorHint++;
							}}>{$labels[kind]()}</button
						>
						<FavoriteButton
							floating
							label={$transitionLabels.favorites()}
							active={settings.animationFavorites.includes(id)}
							onclick={() => favorite(id)}
						/>
					</div>
				{/if}
			{/each}
		</div>
		{#if env.kind === 'staticScene'}
			<label
				><input
					type="checkbox"
					checked={env.mode === 2}
					onchange={(e) => set({ mode: e.currentTarget.checked ? 2 : 0 })}
				/>{$labels.mediaParallax()}</label
			>
		{:else}
			<label
				>{$labels.backgroundMode()}
				<select value={env.mode} onchange={(e) => set({ mode: +e.currentTarget.value })}>
					<option value={0}>{$labels.replaceBackground()}</option><option value={1}
						>{$labels.sceneOverlay()}</option
					><option value={2}>{$labels.videoBackground()}</option></select
				>
			</label>
		{/if}
		<p class="text-secondary mt-3">{$labels.sceneHelp()}</p>
	{:else}
		<strong>{$labels[env.kind]()}</strong>
		{#if env.kind === 'staticScene'}
			<label
				><input
					type="checkbox"
					checked={env.mode === 2}
					onchange={(e) => set({ mode: e.currentTarget.checked ? 2 : 0 })}
				/>{$labels.mediaParallax()}</label
			>
		{:else}
			<label
				>{$labels.backgroundMode()}
				<select value={env.mode} onchange={(e) => set({ mode: +e.currentTarget.value })}>
					<option value={0}>{$labels.replaceBackground()}</option><option value={1}
						>{$labels.sceneOverlay()}</option
					><option value={2}>{$labels.videoBackground()}</option></select
				>
			</label>
		{/if}
		{#if env.kind !== 'staticScene' || env.mode === 2}
			{#if env.mode === 2}<label
					>{$labels.camEdge()}
					<select value={env.edge} onchange={(e) => set({ edge: +e.currentTarget.value })}>
						{#each [$labels.camCrop(), $labels.camMirror(), $labels.camRepeat(), $common.blur(), $labels.camStretch(), $LL.common.none()] as label, i}<option
								value={i}>{label}</option
							>{/each}
					</select></label
				>
				{#if env.edge === 0}<small>{$labels.edgeHelp()}</small>{/if}
			{:else if env.mode === 1}
				<label
					>{$common.blend()}<select
						value={env.blend}
						onchange={(e) => set({ blend: +e.currentTarget.value })}
						><option value={0}>{$common.normal()}</option><option value={1}
							>{$common.lighten()}</option
						></select
					></label
				>
			{/if}
			<label
				>{$labels.scenePilot()}
				<select value={env.pilot} onchange={(e) => set({ pilot: e.currentTarget.value })}>
					<option value="arabic">{$LL.editor.arabic()}</option>
					{#each content.projectTranslation.addedTranslationEditions as edition}<option
							value={edition.name}>{edition.name}</option
						>{/each}
				</select></label
			>
			{#if env.kind !== 'staticScene'}
				<label
					>{$common.color()}<input
						type="color"
						value={env.tint}
						use:inputHistory={'edit environment'}
						oninput={(e) => set({ tint: e.currentTarget.value })}
					/></label
				>
			{/if}
			{#each Object.entries(fields) as [name, label]}
				{@const k = name as keyof typeof fields}
				{@const ms = k === 'start' || k === 'end'}
				{@const max = ms
					? duration
					: k === 'seed'
						? 9999
						: ['follow', 'depth', 'light', 'zoom', 'brightness'].includes(k)
							? 200
							: 100}
				{#if ms || ['follow', 'depth'].includes(k) || (['panX', 'panY', 'zoom', 'brightness', 'blur', 'parallax', 'edgeBlur'].includes(k) ? env.mode === 2 && (k !== 'edgeBlur' || env.edge === 3) : env.kind !== 'staticScene' && (k !== 'opacity' || env.mode !== 0) && (env.kind !== 'darkness' || !['floor', 'reflection'].includes(k)))}
					<div class="mt-2">{label}</div>
					<NumberControl
						historyLabel="edit environment"
						inspectorLabel={label}
						style={{
							valueMin: k === 'depth' ? 25 : k === 'zoom' ? 100 : 0,
							valueMax: max,
							step: 1
						}}
						sliderMax={max}
						unit={ms ? 'ms' : k === 'seed' ? '' : '%'}
						value={env[k] ?? duration}
						onChange={(v) => {
							if (v !== '' && Number.isFinite(+v)) {
								const n = Math.max(
									k === 'depth' ? 25 : k === 'zoom' ? 100 : 0,
									Math.min(max, Math.round(+v))
								);
								if (
									(k === 'start' && n >= (env.end ?? duration)) ||
									(k === 'end' && n <= env.start)
								)
									return;
								set({ [k]: k === 'end' && n === duration ? null : n });
							}
						}}
					/>
				{/if}
			{/each}
			<button class="btn w-full my-2" onclick={() => set(environmentDefaults(env.kind))}
				>{$common.reset()}</button
			>
			<button class="btn w-full" onclick={() => set(environmentDefaults('staticScene'))}
				>{$labels.staticScene()}</button
			>
		{/if}
	{/if}
</section>

<style>
	label {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-block: 10px;
		gap: 6px;
	}
	select {
		min-width: 0;
		padding: 6px;
		background: var(--bg-primary);
		color: inherit;
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: var(--bg-accent);
	}
</style>
