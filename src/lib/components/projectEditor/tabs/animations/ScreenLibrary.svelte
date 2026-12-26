<script lang="ts">
	import GalleryLimit from './GalleryLimit.svelte';
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import EmptySearch from '../EmptySearch.svelte';
	import { createCardPreview } from '../cardPreview';
	const cardPreview = createCardPreview();
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import Settings from '$lib/classes/settings/Settings.svelte';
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
		animationUi,
		toggleAnimationFavorite,
		animationFilters,
		focusLibraryItem,
		inspectScreen,
		screenInstance,
		screenPreview,
		screenLabels as labels
	} from './animationUi.svelte';

	let { clear, query, favorites }: { clear: () => void; query: string; favorites: boolean } =
		$props();
	const project = $derived(globalState.currentProject!);
	const settings = $derived(globalState.settings!);
	const selected = $derived(project.projectEditorState.stylesEditor.screenId);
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
		screenKinds.filter(
			(k) =>
				(!favorites || settings.animationFavorites.includes('screen:' + k)) &&
				($labels[k]() + ' ' + $labels[screenCatalogue[k].category]())
					.toLocaleLowerCase()
					.includes(query)
		)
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
		void favorites;
		return stop;
	});
	/** @param {string} id Screen layer to customize. @returns {void} Keep the library visible on mobile. */
	function select(id: string): void {
		if (!display.compact || project.content.layerFlags[id]?.locked)
			return inspectScreen(project, id);
		stop();
		project.projectEditorState.stylesEditor.screenId = id;
		focusLibraryItem(project, false);
	}
	/** @param {ScreenEffect[]} effects Ordered preset layers. @returns {Promise<void>} */
	async function applyPreset(effects: ScreenEffect[]): Promise<void> {
		const target = project;
		stop();
		if (!(await ModalManager.confirmModal($labels.stacks())) || target !== project) return;
		select(addScreens(target.content, effects, true));
	}
	/** @param {string} id Active screen layer. @returns {void} Keep locked effects selected. */
	function removeScreen(id: string): void {
		stop();
		deselectScreen(project.content, id);
		if (display.compact && id === selected && !effects[id])
			animationFilters(project).inspectorHint = 0;
	}
	/** @param {number} index Personal preset. @returns {Promise<void>} */
	async function remove(index: number): Promise<void> {
		if (
			await ModalManager.confirmModal(
				$LL.common.delete() + ' “' + settings.screenPresets[index].name + '” ?'
			)
		) {
			settings.screenPresets.splice(index, 1);
			await Settings.save();
		}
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
{#if display.compact || active.length}
	<div
		class="active flex items-center gap-1 overflow-x-auto shrink-0 mx-2 mt-2"
		class:invisible={!active.length}
	>
		<button
			class="material-icons-outlined"
			title={$labels.compare()}
			aria-pressed={screenPreview.bypass}
			onclick={() => (screenPreview.bypass = !screenPreview.bypass)}>compare</button
		>
		{#each active as id (id)}
			<button
				aria-pressed={selected === id}
				class:muted={project.content.layerFlags[id]?.hidden}
				onclick={() => (selected === id ? inspectScreen(project, id) : select(id))}
				>{$labels[effects[id].kind]()}</button
			>
		{/each}
	</div>
{/if}
<div
	use:rememberScroll={panelContext(project, 'screen-library')}
	class="screens min-h-0 overflow-y-auto p-3 flex-1"
>
	<GalleryLimit count={choices.length} />{#each groups as group (group)}
		{@const kinds = (animationUi.expanded ? choices : choices.slice(0, 8)).filter(
			(k) => screenCatalogue[k].category === group
		)}
		{#if kinds.length}
			<h4>{$labels[group]()}</h4>
			<div class="grid grid-cols-3 gap-2">
				{#each kinds as k (k)}
					{@const used = screenInstance(project, k, active)}
					{@const actions = used
						? {
								inspect: () => inspectScreen(project, used),
								remove: project.content.layerFlags[used]?.locked
									? undefined
									: () => removeScreen(used)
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
							aria-pressed={effects[selected]?.kind === k}
							use:cardPreview={{
								apply: () =>
									select(used || addScreens(project.content, [screenChoice(project.content, k)])),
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
		{/if}
	{/each}
	{#if !choices.length}<EmptySearch filters {clear} />{/if}
	{#if !favorites && !query && animationUi.expanded}
		<h4>{$LL.editor.presetsLabel()}</h4>
		<div class="grid grid-cols-2 gap-2">
			{#each Object.keys(looks) as key (key)}
				{@const name = key as keyof typeof looks}
				{@render presetCard(
					$labels[name](),
					looks[name].map(([kind, intensity]) => ({ ...screenDefaults(kind), intensity }))
				)}
			{/each}
			{#each settings.screenPresets as preset, i (preset)}
				<div class="relative">
					{@render presetCard(preset.name, preset.effects)}
					<button
						class="material-icons-outlined absolute top-1 end-1 rounded bg-primary p-1"
						title={$LL.common.delete()}
						onclick={() => remove(i)}>delete_outline</button
					>
				</div>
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
	.tile,
	.active button {
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 7px;
		overflow: hidden;
	}
	.active button {
		padding: 7px;
	}
	.active button {
		flex-shrink: 0;
		white-space: nowrap;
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
	.material-icons-outlined {
		font-size: 16px;
	}
	.active button[aria-pressed='true'] {
		border-color: var(--accent-primary);
		color: var(--accent-primary);
	}
</style>
