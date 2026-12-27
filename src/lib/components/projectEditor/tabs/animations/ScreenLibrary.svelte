<script lang="ts">
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import EmptySearch from '../EmptySearch.svelte';
	import { createCardPreview } from '../cardPreview';
	const cardPreview = createCardPreview();

	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { transitionLabels } from '$lib/i18n/touchTimeline';

	import DeselectButton from '$lib/components/shared/DeselectButton.svelte';
	import FavoriteButton from '$lib/components/shared/FavoriteButton.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import {
		screenCatalogue,
		screenKinds,
		screenDefaults,
		type ScreenEffect
	} from '$lib/core/screenEffects';
	import { addScreens, deselectScreen, screenChoice } from '$lib/editor/styles/screenEffects';
	import {
		favoriteRank,
		toggleAnimationFavorite,
		inspectScreen,
		screenInstance,
		screenPreview,
		screenLabels as labels
	} from './animationUi.svelte';

	let { clear, query }: { clear: () => void; query: string } = $props();
	let category = $state('');
	const project = $derived(globalState.currentProject!);
	const settings = $derived(globalState.settings!);

	const effects = $derived(project.content.screenEffects);
	const active = $derived(globalState.overlayOrder.filter((id) => effects[id]).reverse());
	const groups = [...new Set(screenKinds.map((k) => screenCatalogue[k].category))];
	const looks = {
		peace: [
			['fog', 30],
			['rain', 47]
		],
		winter: [
			['rays', 23],
			['snow', 72]
		],
		golden: [
			['leak', 31],
			['dust', 72]
		],
		nights: [
			['stars', 76],
			['meteors', 65]
		],
		vintage: [
			['archive', 64],
			['grain', 22]
		],
		window: [
			['fog', 25],
			['glass', 90]
		]
	} as const;
	const choices = $derived(
		screenKinds
			.filter(
				(k) =>
					(!category || !!query || screenCatalogue[k].category === category) &&
					($labels[k]() + ' ' + $labels[screenCatalogue[k].category]())
						.toLocaleLowerCase()
						.includes(query)
			)
			.sort((a, b) => favoriteRank('screen:' + a) - favoriteRank('screen:' + b))
	);

	/** @returns {void} Clear temporary changes on blur and navigation. */
	function stop(): void {
		screenPreview.effect = undefined;
		screenPreview.preset = undefined;
		screenPreview.held = undefined;
		screenPreview.bypass = false;
	}
	$effect(() => {
		void project;
		void query;

		return stop;
	});

	/** @param {ScreenEffect[]} effects Ordered preset layers. @returns {Promise<void>} */
	async function applyPreset(effects: ScreenEffect[]): Promise<void> {
		const target = project;
		stop();
		if (!(await ModalManager.confirmModal($labels.stacks())) || target !== project) return;
		inspectScreen(target, addScreens(target.content, effects, true));
	}
	/** @param {string} id Active screen layer. @returns {void} Keep locked effects selected. */
	function removeScreen(id: string): void {
		stop();
		deselectScreen(project.content, id);
	}
</script>

{#snippet presetCard(name: string, effects: ScreenEffect[])}
	<button
		type="button"
		class="tile library-choice"
		use:cardPreview={{
			show: () => {
				screenPreview.preset = effects;
			},
			clear: () => (screenPreview.preset = undefined)
		}}
		onclick={() => applyPreset(effects)}
	>
		<div class="cover">
			{#each effects.slice(-2).reverse() as fx, i (i)}
				<img loading="lazy" src={'/styles/screens/' + fx.kind + '.jpg'} alt="" />
			{/each}
		</div>
		<span>{name}</span>
	</button>
{/snippet}

<svelte:window onblur={stop} />

<div
	use:rememberScroll={panelContext(project, 'screen-library')}
	class="screens min-h-0 overflow-y-auto px-(--studio-pad) pb-3 flex-1"
>
	<div class="categories flex flex-wrap gap-1.5 mb-3">
		{#each ['', ...groups] as group (group)}
			<button
				type="button"
				class="rounded-md border border-color px-2 py-1.5"
				aria-pressed={category === group}
				onclick={() => (category = group)}
				>{group ? $labels[group as (typeof groups)[number]]() : $LL.common.all()}</button
			>
		{/each}
	</div>
	<div class="grid grid-cols-3 gap-2">
		{#each choices as k (k)}
			{@const used = screenInstance(project, k, active)}
			{@const actions = used
				? {
						inspect: () => inspectScreen(project, used),
						remove: project.content.layerFlags[used]?.locked ? undefined : () => removeScreen(used)
					}
				: undefined}
			<div class="relative effect-card">
				<button
					type="button"
					class="tile library-choice"
					data-screen={k}
					class:used={!!used}
					class:muted={!!used && !!project.content.layerFlags[used]?.hidden}
					aria-label={used ? $labels[k]() + ' ' + $LL.common.enabled() : $labels[k]()}
					aria-pressed={!!used}
					use:cardPreview={{
						apply: () =>
							inspectScreen(
								project,
								used || addScreens(project.content, [screenChoice(project.content, k)])
							),
						actions,
						show: (held) => {
							const effect = used || screenChoice(project.content, k);
							if (held) screenPreview.held = effect;
							else screenPreview.effect = effect;
						},
						clear: () => {
							screenPreview.effect = undefined;
							screenPreview.held = undefined;
						}
					}}
				>
					<img loading="lazy" src={'/styles/screens/' + k + '.jpg'} alt="" />
					<span>{$labels[k]()}</span></button
				>
				{#if actions?.remove}
					<DeselectButton name={$labels[k]()} onclick={actions.remove} />
				{/if}
				<FavoriteButton
					floating
					label={$transitionLabels.favorites()}
					active={settings.animationFavorites.includes('screen:' + k)}
					onclick={() => toggleAnimationFavorite('screen:' + k)}
				/>
			</div>
		{/each}
	</div>
	{#if !choices.length}<EmptySearch
			filters
			clear={() => {
				category = '';
				clear();
			}}
		/>{/if}
	{#if !category && !query}
		<h4>{$LL.editor.presetsLabel()}</h4>
		<div class="grid grid-cols-2 gap-2">
			{#each Object.keys(looks) as key (key)}
				{@const name = key as keyof typeof looks}
				{@render presetCard(
					$labels[name](),
					looks[name].map(([kind, intensity]) => ({ ...screenDefaults(kind), intensity }))
				)}
			{/each}
		</div>
	{/if}
</div>

<style>
	h4 {
		font-size: 11px;
		font-weight: 650;
		letter-spacing: 0.07em;
		color: var(--text-secondary);
		text-transform: uppercase;
		margin: 16px 0 8px;
	}
	h4:lang(ar) {
		letter-spacing: normal;
	}
	h4:first-child {
		margin-top: 0;
	}
	button {
		cursor: pointer;
	}
	.tile {
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 7px;
		overflow: hidden;
	}
	.muted {
		opacity: 0.55;
	}
	.tile {
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		-webkit-tap-highlight-color: transparent;
		user-select: none;
	}
	.tile img {
		pointer-events: none;
		width: 100%;
		aspect-ratio: 1.55;
		object-fit: cover;
	}
	.cover {
		display: grid;
		isolation: isolate;
	}
	.cover img {
		grid-area: 1 / 1;
		object-fit: cover;
	}
	.cover img + img {
		mix-blend-mode: screen;
		opacity: 0.55;
	}
	.tile span {
		padding: 6px 2px;
		overflow-wrap: anywhere;
		margin: auto;
		font-weight: 500;
		line-height: 1.2;
	}
	.categories button[aria-pressed='true'],
	.tile[aria-pressed='true'] {
		border-color: var(--accent-primary);
		color: var(--accent-primary);
	}
</style>
