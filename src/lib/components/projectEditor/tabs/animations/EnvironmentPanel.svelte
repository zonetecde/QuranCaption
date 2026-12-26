<script lang="ts">
	import GalleryLimit from './GalleryLimit.svelte';
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import EmptySearch from '../EmptySearch.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { editDocument } from '$lib/editor/session/projectSession';
	import {
		environmentDefaults,
		environments,
		sceneCatalog,
		sceneCapabilities,
		type Environment
	} from '$lib/core/cameraMotion';
	import { animationLabels as labels } from './animationLabels';
	import {
		animationUi,
		saveCamera,
		screenLabels as common,
		focusLibraryItem,
		animationFilters
	} from './animationUi.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import AnimationCard from './AnimationCard.svelte';
	import { animationScope } from '$lib/editor/styles/animations';
	import NumberControl from '../styleEditor/controls/NumberControl.svelte';
	import { inputHistory } from '../../inputHistory';

	let {
		controls = false,
		query = '',
		favorites = false,
		clear
	}: {
		controls?: boolean;
		query?: string;
		clear?: () => void;
		favorites?: boolean;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const settings = $derived(globalState.settings!);
	const content = $derived(project.content);
	const env = $derived(content.environment);
	const duration = $derived(content.timeline.getLongestTrackDuration().ms);
	const scope = $derived(animationScope(project, 'arabic'));
	let panel = $state<HTMLElement>();
	const categories = [
		'allScenes',
		'architectureScenes',
		'natureScenes',
		'skyScenes',
		'abstractScenes',
		'waterScenes',
		'booksScenes'
	] as const;
	const memory = $derived(panelContext(project, 'environment-library'));
	const category = $derived(memory.criteria ?? 'allScenes');
	const choices = $derived(
		environments.filter(
			(kind) =>
				(category === 'allScenes' || sceneCatalog[kind].category === category) &&
				(!favorites || settings.animationFavorites.includes('environment:' + kind)) &&
				$labels[kind]().toLocaleLowerCase().includes(query)
		)
	);
	const defaults = $derived(environmentDefaults(env.kind));
	const features = $derived(sceneCapabilities(env.kind));
	const palettes = $derived({
		sceneOriginal: {
			tint: defaults.tint,
			light: defaults.light,
			fog: defaults.fog,
			dust: defaults.dust
		},
		royalBlue: { tint: '#4585ff', light: 105, fog: 32, dust: 18 },
		emeraldGreen: { tint: '#20db98', light: 97, fog: 38, dust: 14 },
		roseGold: { tint: '#ff9e8d', light: 108, fog: 56, dust: 17 },
		pureWhite: { tint: '#ffffff', light: 116, fog: 48, dust: 8 },
		midnightBlue: { tint: '#5854d6', light: 74, fog: 21, dust: 24 },
		blackSilver: { tint: '#c4ccda', light: 68, fog: 12, dust: 6 }
	});
	const paletteKeys = $derived(Object.keys(palettes) as (keyof typeof palettes)[]);
	const palette = $derived(
		paletteKeys.find((key) => {
			const p = palettes[key];
			return (
				p.tint === env.tint && p.light === env.light && p.fog === env.fog && p.dust === env.dust
			);
		})
	);
	/** @param {keyof typeof palettes} key Palette du décor. @returns {string} Nom localisé. */
	function paletteName(key: keyof typeof palettes): string {
		return $labels[key === 'sceneOriginal' && env.kind === 'goldenHall' ? 'classicGold' : key]();
	}
	const fields = $derived({
		ambientStrength: $labels.ambientStrength(),
		ambientSpeed: $common.speed(),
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
	/** @param {keyof typeof fields} k Propriété de la scène. @returns {boolean} Réglage utilisé par le matériau ou la vidéo. */
	function visible(k: keyof typeof fields): boolean {
		const scene = env.kind !== 'staticScene';
		const video = env.mode === 2;
		const motion = scene || (video && env.parallax > 0);
		switch (k) {
			case 'ambientStrength':
			case 'ambientSpeed':
				return motion && env.ambient !== 0;
			case 'follow':
				return motion;
			case 'depth':
				return (video && env.parallax > 0) || (scene && (env.dust > 0 || features.depth));
			case 'start':
			case 'end':
				return true;
			case 'edgeBlur':
				return video && env.edge === 3;
			case 'parallax':
			case 'panX':
			case 'panY':
			case 'zoom':
			case 'brightness':
			case 'blur':
				return video;
			case 'opacity':
				return scene && env.mode === 1;
			case 'reflection':
			case 'floor':
				return features[k];
			case 'fog':
				return features.fog === 'always' || (video && features.fog === 'video');
			case 'seed':
				return scene && (env.dust > 0 || features.seed);
			default:
				return scene;
		}
	}
	/** @param {Partial<Environment>} patch Options du décor actif. @returns {void} */
	function set(patch: Partial<Environment>): void {
		editDocument(content, 'edit environment', () => Object.assign(env, patch));
	}
</script>

{#snippet backgroundMode()}
	<label
		>{$labels.backgroundMode()}
		<select value={env.mode} onchange={(e) => set({ mode: +e.currentTarget.value })}>
			<option value={0}>{$labels.replaceBackground()}</option><option value={1}
				>{$labels.sceneOverlay()}</option
			><option value={2}>{$labels.videoBackground()}</option></select
		>
	</label>
{/snippet}

{#if !controls}
	<div
		onwheel={(e) => {
			if (!e.deltaX && !e.shiftKey && !e.ctrlKey) {
				e.currentTarget.scrollLeft +=
					e.deltaY * (getComputedStyle(e.currentTarget).direction === 'rtl' ? -1 : 1);
			}
		}}
		use:choiceKeys
		class="categories flex shrink-0 gap-1 overflow-x-auto mx-2 mt-2 pb-1"
	>
		{#each categories as group (group)}
			<button
				type="button"
				class="rounded-md shrink-0 px-3 py-2"
				aria-pressed={category === group}
				onclick={(e) => {
					if (category === group) return;
					memory.criteria = group;
					panel?.scrollTo(0, 0);
					e.currentTarget.scrollIntoView({
						block: 'nearest',
						inline: 'nearest',
						container: 'nearest'
					} as ScrollIntoViewOptions);
				}}>{$labels[group]()}</button
			>
		{/each}
	</div>
{/if}
<section
	bind:this={panel}
	use:rememberScroll={panelContext(
		project,
		controls ? 'environment-inspector' : 'environment-library'
	)}
	class="min-h-0 overflow-y-auto p-3 text-xs bg-secondary text-primary"
	class:h-full={controls}
>
	{#if !controls}
		{@render backgroundMode()}<GalleryLimit count={choices.length} />
		<div class="grid grid-cols-2 gap-2">
			{#each animationUi.expanded ? choices : choices.slice(0, 8) as kind (kind)}
				{@const id = 'environment:' + kind}
				{@const environment =
					env.kind === kind
						? env
						: {
								...env,
								...environmentDefaults(kind),
								panX: env.panX,
								panY: env.panY,
								zoom: env.zoom,
								blur: env.blur,
								edge: env.edge,
								edgeBlur: env.edgeBlur,
								depth: env.depth,
								follow: env.follow,
								ambient: env.ambient,
								ambientStrength: env.ambientStrength,
								ambientSpeed: env.ambientSpeed,
								brightness:
									env.kind === 'staticScene' && env.mode !== 2
										? environmentDefaults(kind).brightness
										: env.brightness,
								kind,
								mode: env.mode,
								parallax: env.parallax,
								pilot: env.pilot,
								start: env.start,
								end: env.end
							}}
				<AnimationCard
					{scope}
					family={-1}
					variant={kind === 'staticScene' ? 'cut' : 0}
					{id}
					name={$labels[kind]()}
					selected={env.kind === kind}
					ondeselect={kind !== 'staticScene'
						? () => {
								set({ kind: 'staticScene' });
								animationFilters(project).inspectorHint = 0;
							}
						: undefined}
					combo={{ animations: {}, look: {}, camera: { environment } }}
					onselect={() => {
						const current = env.kind === kind;
						if (!current) set(environment);
						focusLibraryItem(project, current);
					}}
				/>
			{:else}
				{#if clear}<div class="col-span-full">
						<EmptySearch
							filters
							message={$labels.noSceneMatch()}
							clear={() => {
								memory.criteria = 'allScenes';
								clear?.();
							}}
						/>
					</div>{/if}
			{/each}
		</div>
		<p class="text-secondary mt-3">{$labels.sceneHelp()}</p>
	{:else}
		<strong>{$labels[env.kind]()}</strong>
		{#if env.kind !== 'staticScene' || env.mode === 2}<button
				class="material-icons-outlined"
				title={$LL.style.savePreset()}
				onclick={() => saveCamera({ environment: env })}>bookmark_add</button
			>{/if}
		{@render backgroundMode()}
		{#if env.kind !== 'staticScene' || env.mode === 2}
			{#if env.mode === 2}<label
					>{$labels.camEdge()}
					<select value={env.edge} onchange={(e) => set({ edge: +e.currentTarget.value })}>
						{#each [$labels.camCrop(), $labels.camMirror(), $labels.camRepeat(), $common.blur(), $labels.camStretch(), $LL.common.none()] as label, i (i)}<option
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
			{#if visible('follow')}
				<label
					>{$labels.scenePilot()}
					{#if env.pilot !== 'arabic' && !content.projectTranslation.addedTranslationEditions.some((e) => e.name === env.pilot)}<small
							>{$labels.sceneFallback()}</small
						>{/if}
					<select value={env.pilot} onchange={(e) => set({ pilot: e.currentTarget.value })}>
						<option value="arabic">{$LL.editor.arabic()}</option>
						{#each content.projectTranslation.addedTranslationEditions as edition (edition.name)}<option
								value={edition.name}>{edition.name}</option
							>{/each}
					</select></label
				>
				<label
					>{$labels.ambient()}
					<select value={env.ambient} onchange={(e) => set({ ambient: +e.currentTarget.value })}>
						<option value={0}>{$labels.ambientOff()}</option>
						<option value={1}>{$labels.ambientAuto()}</option>
						<option value={2}>{$labels.ambientAlways()}</option>
					</select>
				</label>
				<p class="text-secondary leading-relaxed">{$labels.ambientHelp()}</p>
			{/if}
			{#if env.kind !== 'staticScene'}
				<div class="mt-3 flex justify-between">
					{$labels.sceneStyle()}<span class="text-secondary"
						>{palette ? paletteName(palette) : $labels.sceneCustom()}</span
					>
				</div>
				<div use:choiceKeys class="palettes grid grid-cols-7 gap-1 mt-1">
					{#each paletteKeys as key (key)}
						<button
							type="button"
							title={paletteName(key)}
							aria-label={paletteName(key)}
							aria-pressed={palette === key}
							onclick={() => set(palettes[key])}
						>
							<span style:background={palettes[key].tint}></span>
						</button>
					{/each}
				</div>
				<label
					>{$common.color()}<input
						type="color"
						value={env.tint}
						use:inputHistory={'edit environment'}
						oninput={(e) => set({ tint: e.currentTarget.value })}
					/></label
				>
			{/if}
			{#each Object.entries(fields) as [name, label] (name)}
				{@const k = name as keyof typeof fields}
				{@const ms = k === 'start' || k === 'end'}
				{@const max = ms
					? duration
					: k === 'seed'
						? 9999
						: ['follow', 'depth', 'light', 'zoom', 'brightness'].includes(k)
							? 200
							: 100}
				{#if visible(k)}
					<div class="mt-2">{label}</div>
					<div class="grid grid-cols-[minmax(0,1fr)_80px] items-center gap-2">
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
					</div>
				{/if}
			{/each}
			<button class="btn w-full my-2" onclick={() => set(environmentDefaults(env.kind))}
				>{$common.reset()}</button
			>
			<button
				class="btn w-full"
				onclick={() => set({ ...environmentDefaults('staticScene'), mode: 0 })}
				>{$labels.restoreVideo()}</button
			>
		{/if}
	{/if}
</section>

<style>
	section {
		container-type: inline-size;
	}
	@container (max-width: 280px) {
		label:has(select) {
			flex-wrap: wrap;
		}
		select {
			width: 100%;
		}
	}
	.categories + section {
		padding-top: 0;
	}
	.categories {
		scrollbar-width: thin;
	}
	@media (hover: hover) {
		.categories:not(:hover):not(:has(:focus-visible)) {
			scrollbar-color: color-mix(in srgb, var(--text-secondary) 14%, transparent) transparent;
		}
	}
	.categories button,
	.palettes button {
		background: var(--bg-primary);
		cursor: pointer;
	}
	.categories button:hover {
		background: var(--bg-accent);
	}
	.categories button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: var(--bg-accent);
	}
	.palettes button {
		padding: 5px;
		border-radius: 6px;
		min-height: 34px;
	}
	.palettes span {
		display: block;
		height: 22px;
		border-radius: 3px;
	}
	.palettes button:hover {
		background: var(--bg-accent);
	}
	.palettes button[aria-pressed='true'] {
		box-shadow: inset 0 0 0 2px var(--accent-primary);
	}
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
</style>
