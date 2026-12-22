<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import FavoriteButton from '$lib/components/shared/FavoriteButton.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import {
		screenCatalogue,
		screenKinds,
		screenDefaults,
		type ScreenKind,
		type ScreenEffect
	} from '$lib/core/screenEffects';
	import { addScreens } from '$lib/editor/styles/screenEffects';
	import { inspectScreen, screenPreview, screenLabels as labels } from './animationUi.svelte';

	let { hover, query, favorites }: { hover: boolean; query: string; favorites: boolean } = $props();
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
	const trial = $derived(screenPreview.effect);

	/** @returns {void} Clear temporary changes on blur and navigation. */
	function stop(): void {
		screenPreview.effect = undefined;
		screenPreview.bypass = false;
	}
	$effect(() => {
		void project;
		void hover;
		void query;
		void favorites;
		return stop;
	});
	/** @param {ScreenEffect[]} values Ordered layers. @returns {void} Commit a single history entry. */
	function add(values: ScreenEffect[]): void {
		stop();
		inspectScreen(project, addScreens(project.content, values));
	}
	/** @param {ScreenKind} kind Stable key. @returns {void} Save independently of the project. */
	function favorite(kind: ScreenKind): void {
		const key = 'screen:' + kind;
		if (settings.animationFavorites.includes(key))
			settings.animationFavorites = settings.animationFavorites.filter((i) => i !== key);
		else settings.animationFavorites.push(key);
		void Settings.save();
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

<svelte:window onblur={stop} />
{#if active.length}
	<div class="active flex items-center gap-1 overflow-x-auto shrink-0 mx-2 mt-2">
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
				onclick={() => inspectScreen(project, id)}>{$labels[effects[id].kind]()}</button
			>
		{/each}
	</div>
{/if}
{#if display.compact && trial}
	<div class="flex gap-2 items-center mx-2 mt-2">
		<strong class="grow">{$labels[trial.kind]()}</strong>
		<button onclick={stop} aria-label={$LL.common.close()} class="material-icons-outlined"
			>close</button
		>
		<button class="rounded bg-accent text-accent p-2" onclick={() => add([trial])}
			>{$LL.common.apply()}</button
		>
	</div>
{/if}
<div class="screens min-h-0 overflow-y-auto p-3 flex-1">
	{#each groups as group}
		{@const kinds = choices.filter((k) => screenCatalogue[k].category === group)}
		{#if kinds.length}
			<h4>{$labels[group]()}</h4>
			<div class="grid grid-cols-3 gap-2">
				{#each kinds as k (k)}
					{@const used = active.some((id) => effects[id].kind === k)}
					<div
						class="relative"
						onpointerleave={() => {
							if (!display.compact) screenPreview.effect = undefined;
						}}
					>
						<button
							type="button"
							class="tile"
							data-screen={k}
							class:used
							aria-pressed={trial?.kind === k || effects[selected]?.kind === k}
							onpointerenter={(e) => {
								if (hover && !display.compact && e.pointerType === 'mouse' && !used)
									screenPreview.effect = screenDefaults(k);
							}}
							onclick={() => {
								const id = active.find((id) => effects[id].kind === k);
								if (id) inspectScreen(project, id);
								else if (display.compact) screenPreview.effect = screenDefaults(k);
								else add([screenDefaults(k)]);
							}}
						>
							<img loading="lazy" src={'/styles/screens/' + k + '.jpg'} alt="" />
							<span>{$labels[k]()}</span></button
						>
						<FavoriteButton
							floating
							label={$transitionLabels.favorites()}
							active={settings.animationFavorites.includes('screen:' + k)}
							onclick={() => favorite(k)}
						/>
					</div>
				{/each}
			</div>
		{/if}
	{/each}
	{#if !choices.length}<p>{$LL.style.noMatchingStyles()}</p>{/if}
	{#if !favorites && !query}
		<h4>{$labels.stacks()}</h4>
		<div class="looks grid grid-cols-2 gap-2">
			{#each Object.keys(looks) as key}
				{@const name = key as keyof typeof looks}
				<button
					onclick={() =>
						add(looks[name].map(([kind, intensity]) => ({ ...screenDefaults(kind), intensity })))}
					>{$labels[name]()}</button
				>
			{/each}
		</div>
		{#each settings.screenPresets as preset, i}
			<div class="flex items-center mt-2 gap-2">
				<button class="grow p-2 bg-primary rounded truncate" onclick={() => add(preset.effects)}
					>{preset.name}</button
				>
				<button
					class="material-icons-outlined"
					title={$LL.common.delete()}
					onclick={() => remove(i)}>delete_outline</button
				>
			</div>
		{/each}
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
	.active button,
	.looks button {
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 7px;
		overflow: hidden;
	}
	.active button,
	.looks button {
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
	}
	.tile img {
		width: 100%;
		aspect-ratio: 1.55;
		object-fit: cover;
	}
	.tile span {
		padding: 6px 2px;
		overflow-wrap: anywhere;
		margin: auto;
		font-weight: 500;
		line-height: 1.2;
	}
	.tile.used:before {
		content: '✓';
		position: absolute;
		inset-inline-start: 5px;
		top: 5px;
		border-radius: 50%;
		background: var(--accent-primary);
		color: var(--bg-primary);
		width: 18px;
		line-height: 18px;
	}
	.material-icons-outlined {
		font-size: 16px;
	}
	.tile:hover,
	.tile.used,
	.tile[aria-pressed='true'],
	.active button[aria-pressed='true'] {
		border-color: var(--accent-primary);
		color: var(--accent-primary);
	}
	.tile[aria-pressed='true'] {
		box-shadow: 0 0 0 1px var(--accent-primary);
	}
</style>
