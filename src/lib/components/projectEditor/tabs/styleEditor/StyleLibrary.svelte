<script lang="ts">
	import { tick } from 'svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import {
		applyEffect,
		availableEffects,
		effectScope,
		effectValues,
		type EffectGroup,
		type SavedEffect
	} from '$lib/editor/styles/styleEffects';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { effectPreview, previewEffect } from './effectPreview.svelte';
	import { effectThumbnail } from './effectThumbnail';
	import { studioLabels as copy } from './studioLabels';
	import PresetLibrary from './presets/components/PresetLibrary.svelte';

	let { layer }: { layer: string } = $props();
	const project = $derived(globalState.currentProject!);
	const settings = $derived(globalState.settings!);
	const presets = $derived(globalState.presetLibrary.libraryOpen);
	const scope = $derived(effectScope(project, layer));
	const groups = $derived(availableEffects(scope));
	const selected = $derived(
		groups.some((g) => g.category === inspector.category) ? inspector.category : ''
	);
	let search = $state('');
	let hover = $state(true);
	let timer: ReturnType<typeof setTimeout>;
	let list = $state<HTMLDivElement>();
	const query = $derived(search.trim().toLocaleLowerCase());
	const sections = $derived(
		groups
			.filter((g) => !selected || selected === g.category)
			.map((group) => {
				const title = label(group);
				const items = [
					...group.presets.map(({ name, values }) => ({
						id: name,
						name: name === 'none' ? $LL.common.none() : $copy[name as keyof typeof $copy](),
						values,
						saved: undefined as SavedEffect | undefined
					})),
					...settings.effectPresets
						.filter((p) => p.category === group.category)
						.map((saved) => ({ ...saved, saved }))
				];
				return {
					group,
					title,
					items,
					visible: items.filter((i) => (title + ' ' + i.name).toLocaleLowerCase().includes(query))
				};
			})
			.filter((section) => section.visible.length)
	);

	/** @param {EffectGroup} group Effect family. @returns {string} Localized inspector label. */
	function label(group: EffectGroup): string {
		return group.category === 'effects' ? $copy.filters() : getStyleName(group.category, $LL);
	}

	/** @returns {void} Cancel delayed work and drop the preview-only patch. */
	function clear(): void {
		clearTimeout(timer);
		effectPreview.value = undefined;
	}

	$effect(() => {
		void layer;
		void scope.styles?.target;
		void scope.clips.join(',');
		void hover;
		void presets;
		void search;
		return clear;
	});
	$effect(() => {
		void inspector.category;
		search = '';
		list?.scrollTo(0, 0);
	});

	/** @param {EffectGroup} group Chosen category. @param {SavedEffect['values']} values Category values. @returns {Promise<void>} Reveal the matching inspector section. */
	async function apply(group: EffectGroup, values: SavedEffect['values']): Promise<void> {
		clear();
		applyEffect(scope, group, values);
		inspector.open = true;
		const state = project.projectEditorState.stylesEditor;
		state.searchQuery = '';
		state.scrollAndHighlight = scope.styles ? group.category : layer;
		if (scope.styles) return;
		await tick();
		document
			.querySelector<HTMLElement>(
				'.inspector [data-style="' + (group.toggle ?? group.keys[0]) + '"]'
			)
			?.scrollIntoView({ block: 'center' });
	}

	/** @param {EffectGroup} group Owning category. @param {SavedEffect} [existing] Preset to rename. @returns {Promise<void>} Store the current uniform values or rename an existing preset. */
	async function save(group: EffectGroup, existing?: SavedEffect): Promise<void> {
		clear();
		const values = existing?.values ?? effectValues(scope, group);
		if (!values) return;
		const name = (
			await ModalManager.inputModal($LL.style.presetName(), existing?.name ?? '', 56)
		)?.trim();
		if (!name) return;
		if (existing) existing.name = name;
		else
			settings.effectPresets.push({
				id: crypto.randomUUID(),
				category: group.category,
				name,
				values
			});
		await Settings.save();
	}
</script>

<svelte:window onblur={clear} />
<aside
	class="library flex h-full min-h-0 flex-col bg-secondary text-primary border border-color rounded-lg overflow-hidden"
>
	<div class="flex items-center px-3 gap-2 h-10 shrink-0">
		<span class="material-icons-outlined text-accent">grid_view</span><strong class="grow"
			>{$copy.library()}</strong
		>
		{#if !presets}
			<button
				type="button"
				class="icon"
				title={$copy.hoverPreview()}
				aria-pressed={hover}
				onclick={() => (hover = !hover)}
				><span class="material-icons-outlined">{hover ? 'visibility' : 'visibility_off'}</span
				></button
			>
		{/if}
		<button
			type="button"
			class="icon"
			title={shortcutTitle(
				$LL.common.close(),
				settings.shortcuts.EDITING.TOGGLE_STYLE_LIBRARY.keys
			)}
			onclick={() => (inspector.libraryOpen = false)}
			><span class="material-icons-outlined">close</span></button
		>
	</div>
	<nav class="mx-2 flex rounded-md bg-primary p-1 gap-1">
		<button
			type="button"
			aria-pressed={presets}
			onclick={() => (globalState.presetLibrary.libraryOpen = true)}
			>{$LL.editor.presetsLabel()}</button
		>
		<button
			type="button"
			aria-pressed={!presets}
			onclick={() => (globalState.presetLibrary.libraryOpen = false)}>{$copy.effects()}</button
		>
	</nav>
	{#if presets}
		<div class="min-h-0 flex-1">
			<PresetLibrary onBack={() => (globalState.presetLibrary.libraryOpen = false)} />
		</div>
	{:else if !groups.length}
		<p class="p-4 text-secondary">{$copy.chooseText()}</p>
	{:else}
		<div class="grid gap-2 px-2 py-2 border-b border-color">
			<input
				type="search"
				aria-label={$LL.common.search()}
				placeholder={$LL.common.search()}
				bind:value={search}
			/>
			<select
				aria-label={$LL.common.filter()}
				value={selected}
				onchange={(event) => (inspector.category = event.currentTarget.value)}
			>
				<option value="">{$LL.common.all()}</option>
				{#each groups as group (group.category)}<option value={group.category}
						>{label(group)}</option
					>{/each}
			</select>
		</div>
		<div class="overflow-y-auto min-h-0 px-2 pb-3" bind:this={list}>
			{#each sections as { group, title, items, visible } (group.category)}
				{@const current = effectValues(scope, group)}
				{@const active =
					current &&
					items.find((item) =>
						Object.entries(item.values).every(
							([key, v]) => current[key as keyof typeof current] === v
						)
					)}
				<section data-effect-group={group.category}>
					<div class="flex items-center gap-1 py-1.5">
						<h3 class="grow font-semibold">{title}</h3>
						{#if !active}<span class="text-accent text-[11px]"
								>{current ? $LL.common.custom() : $LL.style.mixedValue()}</span
							>{/if}
						<button
							type="button"
							class="icon"
							disabled={!current || (!!group.toggle && !current[group.toggle])}
							title={$LL.style.savePreset()}
							onclick={() => save(group)}><span class="material-icons-outlined">add</span></button
						>
					</div>
					<div class="cards">
						{#each visible as item (item.id + JSON.stringify(item.values))}
							{@const saved = item.saved}
							<div class="relative">
								<button
									type="button"
									class="card"
									title={item.name}
									aria-pressed={active?.id === item.id}
									onpointerenter={(event) => {
										clear();
										if (hover && event.pointerType !== 'touch' && !event.buttons)
											timer = setTimeout(() => previewEffect(scope, group, item.values), 110);
									}}
									onpointerleave={clear}
									onpointercancel={clear}
									onclick={() => apply(group, item.values)}
								>
									{#if item.id === 'none'}<span
											class="sample material-icons-outlined text-secondary">block</span
										>
									{:else}<span class="sample" use:effectThumbnail={item.values}></span>{/if}
									<span class="block truncate px-1 py-1">{item.name}</span>
								</button>
								{#if saved}
									<div class="manage">
										<button
											type="button"
											class="icon"
											title={$LL.common.edit()}
											onclick={() => save(group, saved)}
											><span class="material-icons-outlined">edit</span></button
										>
										<button
											type="button"
											class="icon"
											disabled={!current}
											title={$LL.style.updatePreset()}
											onclick={() => {
												if (current) {
													saved.values = current;
													void Settings.save();
												}
											}}><span class="material-icons-outlined">save</span></button
										>
										<button
											type="button"
											class="icon"
											title={$LL.common.delete()}
											onclick={async () => {
												if (
													await ModalManager.confirmModal(
														$LL.common.delete() + ' · ' + saved.name + '?'
													)
												) {
													settings.effectPresets = settings.effectPresets.filter(
														(p) => p.id !== saved.id
													);
													await Settings.save();
												}
											}}><span class="material-icons-outlined">delete_outline</span></button
										>
									</div>
								{/if}
							</div>
						{/each}
					</div>
				</section>
			{:else}<p class="py-4 text-center text-secondary">{$LL.style.noMatchingStyles()}</p>{/each}
		</div>
	{/if}
</aside>

<style>
	.library {
		font-size: 13px;
	}
	.material-icons-outlined {
		font-size: 18px;
	}
	.icon {
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border-radius: 4px;
		color: var(--text-secondary);
	}
	.icon:disabled {
		opacity: 0.35;
	}
	.icon:hover,
	.icon[aria-pressed='true'] {
		color: var(--accent-primary);
		background: var(--bg-accent);
	}
	nav button {
		flex: 1;
		padding: 5px;
		border-radius: 4px;
		font-weight: 600;
	}
	nav button[aria-pressed='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	input,
	select {
		background-color: var(--bg-primary);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		border-radius: 5px;
		width: 100%;
		font-size: 12px;
		min-width: 0;
		height: 32px;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 104px), 1fr));
		gap: 7px;
	}
	.card {
		width: 100%;
		overflow: hidden;
		display: block;
		border: 1px solid var(--border-color);
		border-radius: 6px;
		background: var(--bg-primary);
		font-size: 12px;
	}
	.card:hover,
	.card[aria-pressed='true'] {
		border-color: var(--accent-primary);
	}
	.card[aria-pressed='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
		box-shadow: inset 0 0 0 1px var(--accent-primary);
	}
	.sample {
		display: grid;
		place-items: center;
		aspect-ratio: 2.1;
		background-size: cover;
		background-position: center;
		background-color: #354960;
		color: #ced8e2;
		font-size: 26px;
	}
	.manage {
		display: flex;
		position: absolute;
		inset-block-start: 2px;
		inset-inline-end: 2px;
		background: var(--bg-primary);
		border-radius: 4px;
		opacity: 0;
	}
	.relative:hover .manage,
	.manage:focus-within {
		opacity: 1;
	}
</style>
