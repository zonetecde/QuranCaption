<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import StudioSelection from '../StudioSelection.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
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
		favoriteRank,
		screenLabels as common,
		focusLibraryItem,
		animationFilters
	} from './animationUi.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import AnimationCard from './AnimationCard.svelte';
	import { animationScope } from '$lib/editor/styles/animations';
	import NumberControl from '../styleEditor/controls/NumberControl.svelte';
	import { pickColor } from '../../colorPicker';
	import { inputHistory } from '../../inputHistory';

	let {
		controls = false,
		query = '',

		clear
	}: {
		controls?: boolean;
		query?: string;
		clear?: () => void;
	} = $props();
	const project = $derived(globalState.currentProject!);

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
		environments
			.filter(
				(kind) =>
					(category === 'allScenes' || sceneCatalog[kind].category === category) &&
					$labels[kind]().toLocaleLowerCase().includes(query)
			)
			.sort(
				(a, b) =>
					Number(b === 'staticScene') - Number(a === 'staticScene') ||
					favoriteRank('environment:' + a) - favoriteRank('environment:' + b)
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
		<Select
			value={env.mode}
			options={[$labels.replaceBackground(), $labels.sceneOverlay(), $labels.videoBackground()].map(
				(label, value) => ({ label, value })
			)}
			onChange={(mode) => set({ mode })}
		/>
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
	class="min-h-0 overflow-y-auto px-(--studio-pad) pb-3 text-[13px] bg-secondary text-primary"
	class:h-full={controls}
>
	{#if !controls}
		{@render backgroundMode()}
		<div class="grid grid-cols-2 gap-2">
			{#each choices as kind (kind)}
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
								if (env.mode !== 2) animationFilters(project).gallery = undefined;
							}
						: undefined}
					combo={{ animations: {}, look: {}, camera: { environment } }}
					onselect={() => {
						const current = env.kind === kind;
						if (!current) set(environment);
						focusLibraryItem(project);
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
		<StudioSelection
			title={$labels.environment()}
			name={env.kind === 'staticScene' ? $labels.videoBackground() : $labels[env.kind]()}
			id={env.kind === 'staticScene' ? undefined : 'environment:' + env.kind}
			src={env.kind === 'staticScene' ? undefined : '/styles/animations/thumb-' + env.kind + '.jpg'}
			strip
			open={() => (animationFilters(project).gallery = true)}
		>
			{#snippet actions()}
				<Item onclick={() => set({ kind: 'staticScene', mode: 0 })}>{$LL.common.remove()}</Item>
			{/snippet}
		</StudioSelection>
		{@render backgroundMode()}
		{#if env.kind !== 'staticScene' || env.mode === 2}
			{#if env.mode === 2}<label
					>{$labels.camEdge()}
					<Select
						value={env.edge}
						options={[
							$labels.camCrop(),
							$labels.camMirror(),
							$labels.camRepeat(),
							$common.blur(),
							$labels.camStretch(),
							$LL.common.none()
						].map((label, value) => ({ label, value }))}
						onChange={(edge) => set({ edge })}
					/></label
				>
				{#if env.edge === 0}<small>{$labels.edgeHelp()}</small>{/if}
			{:else if env.mode === 1}
				<label
					>{$common.blend()}<Select
						value={env.blend}
						options={[$common.normal(), $common.lighten()].map((label, value) => ({
							label,
							value
						}))}
						onChange={(blend) => set({ blend })}
					/></label
				>
			{/if}
			{#if visible('follow')}
				<label
					>{$labels.scenePilot()}
					{#if env.pilot !== 'arabic' && !content.projectTranslation.addedTranslationEditions.some((e) => e.name === env.pilot)}<small
							>{$labels.sceneFallback()}</small
						>{/if}
					<Select
						value={env.pilot}
						placeholder={$LL.editor.arabic()}
						options={[
							{ value: 'arabic', label: $LL.editor.arabic() },
							...content.projectTranslation.addedTranslationEditions.map(({ name }) => ({
								value: name,
								label: name
							}))
						]}
						onChange={(pilot) => set({ pilot })}
					/></label
				>
				<label
					>{$labels.ambient()}
					<Select
						value={env.ambient}
						options={[$labels.ambientOff(), $labels.ambientAuto(), $labels.ambientAlways()].map(
							(label, value) => ({ label, value })
						)}
						onChange={(ambient) => set({ ambient })}
					/>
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
						use:pickColor={(tint) => set({ tint })}
						value={env.tint}
						use:inputHistory={'edit environment'}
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
					<div class="setting">
						<span>{label}</span>
						<div class="grid grid-cols-[minmax(0,1fr)_67px] items-center gap-2">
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
					</div>{/if}{/each}<button
				class="btn w-full my-2"
				onclick={() => set(environmentDefaults(env.kind))}>{$common.reset()}</button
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
	.setting {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.8fr);
		align-items: center;
		gap: 10px;
		min-height: 42px;
	}
	@container (width < 312px) {
		.setting {
			grid-template-columns: 1fr;
			gap: 3px;
			padding-block: 5px;
		}
	}
	section {
		container-type: inline-size;
	}
	@container (max-width: 280px) {
		label:has(:global(.panel-select)) {
			flex-wrap: wrap;
		}
		label :global(.panel-select) {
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
</style>
