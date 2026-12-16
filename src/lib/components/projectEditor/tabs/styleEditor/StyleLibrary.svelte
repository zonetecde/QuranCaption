<script lang="ts">
	import StyleControl from './Style.svelte';
	import { isStyleInactive } from './styleDependencies';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import {
		applyEffect,
		effectId,
		matchesEffect,
		property,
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
	import { renderThumbnail } from './effectThumbnail';
	import { studioLabels as copy } from './studioLabels';
	import PresetLibrary from './presets/components/PresetLibrary.svelte';

	let { layer }: { layer: string } = $props();
	const project = $derived(globalState.currentProject!);
	const settings = $derived(globalState.settings!);
	const presets = $derived(globalState.presetLibrary.libraryOpen);
	const scope = $derived(effectScope(project, layer));
	const groups = $derived(availableEffects(scope));
	let search = $state('');
	let hover = $state(true);
	let timer: ReturnType<typeof setTimeout>;
	let list = $state<HTMLDivElement>();
	const query = $derived(search.trim().toLocaleLowerCase());
	const sections = $derived(
		groups.map((group) => {
			const title =
				group.category === 'effects'
					? $copy.filters()
					: $copy[group.category as keyof typeof $copy]();
			const current = effectValues(scope, group);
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
			const source = effectId(scope, group);
			const original = items.find((i) => i.id === source);
			const disabled = matchesEffect(scope, group, items[0].values);
			const active = disabled
				? items[0]
				: original?.id !== 'none' && original
					? original
					: items.slice(1).find((i) => matchesEffect(scope, group, i.values));
			const modified = !!active && !matchesEffect(scope, group, active.values);
			return {
				active,
				current,
				modified,
				disabled,
				group,
				title,
				items,
				visible: items.filter((i) =>
					(title + ' ' + label(group) + ' ' + i.name).toLocaleLowerCase().includes(query)
				)
			};
		})
	);

	const results = $derived(sections.filter((item) => item.visible.length));
	const chosen = $derived(
		results.find((item) => item.group.category === inspector.category) ?? results[0]
	);
	const applied = $derived(sections.filter((item) => !item.disabled));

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
		list?.scrollTo(0, 0);
	});

	/** @param {SavedEffect} saved Personal preset. @param {SavedEffect['values']} values New appearance. @returns {Promise<void>} Replace the image and values together. */
	async function update(saved: SavedEffect, values: SavedEffect['values']): Promise<void> {
		const thumbnail = await renderThumbnail(values);
		Object.assign(saved, { values, thumbnail });
		await Settings.save();
	}
	/** @param {EffectGroup} group Owning category. @param {SavedEffect} [existing] Preset to rename. @returns {Promise<void>} Store the current uniform values or rename an existing preset. */
	async function save(group: EffectGroup, existing?: SavedEffect): Promise<void> {
		clear();
		const owner = scope;
		const values = existing?.values ?? effectValues(scope, group);
		if (!values) return;
		const name = (
			await ModalManager.inputModal($LL.style.presetName(), existing?.name ?? '', 56)
		)?.trim();
		if (!name) return;
		if (existing) existing.name = name;
		else {
			const id = crypto.randomUUID();
			const thumbnail = await renderThumbnail(values);
			settings.effectPresets.push({ id, thumbnail, category: group.category, name, values });
			if (
				scope === owner &&
				globalState.currentProject === owner.project &&
				matchesEffect(scope, group, values)
			)
				applyEffect(scope, group, {}, id);
		}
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
		<div class="px-2 pt-2">
			<input
				type="search"
				aria-label={$LL.common.search()}
				placeholder={$LL.common.search()}
				bind:value={search}
			/>
		</div>
		<div class="categories">
			{#each sections as section (section.group.category)}
				<button
					type="button"
					data-family={section.group.category}
					class:enabled={!section.disabled}
					aria-pressed={section === chosen}
					title={label(section.group)}
					disabled={!section.visible.length}
					onclick={() => (inspector.category = section.group.category)}
					><span class="material-icons-outlined">{section.group.icon}</span>{section.title}</button
				>
			{/each}
		</div>
		<div class="overflow-y-auto min-h-0 px-3 pb-3" bind:this={list}>
			{#if chosen}
				{#key chosen.group.category}
					{@const { group, visible, active, current, modified } = chosen}
					{@const toggle = group.toggle && property(scope, group.toggle)}
					{@const target = scope.styles?.target}
					<section data-effect-group={group.category}>
						<div class="flex items-center gap-1 py-2">
							<strong class="grow">{label(group)}</strong>
							<button
								type="button"
								class="icon"
								disabled={!current || (!!group.toggle && !current[group.toggle])}
								title={$LL.style.savePreset()}
								onclick={() => save(group)}><span class="material-icons-outlined">add</span></button
							>
							{#if toggle}<StyleControl
									style={toggle}
									{target}
									headerControl
									disabled={false}
									applyValueSimple={(v) => (toggle.value = v)}
								/>{/if}
						</div>
						<div class="cards">
							{#each visible as item (item.id)}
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
										onclick={() => {
											clear();
											applyEffect(scope, group, item.values, item.id);
										}}
									>
										{#if item.id === 'none'}<span class="sample material-icons-outlined">block</span
											>{:else}<img
												class="sample"
												alt=""
												src={saved?.thumbnail ?? '/effects/' + item.id + '.jpg'}
											/>{/if}
										<span class="block truncate px-1 py-1">{item.name}</span>
										{#if active === item && modified}<small class="block text-accent"
												>{$copy.modified()}</small
											>{/if}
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
												disabled={!current || (!!group.toggle && !current[group.toggle])}
												title={$LL.style.updatePreset()}
												onclick={() => current && update(saved, current)}
												><span class="material-icons-outlined">save</span></button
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
								</div>{/each}
						</div>
						<div class="flex items-center gap-2 py-2">
							<strong class="grow truncate"
								>{active?.name ?? (current ? $LL.common.custom() : $LL.style.mixedValue())}</strong
							>
							{#if modified && active}<button
									type="button"
									class="icon material-icons-outlined"
									title={$LL.common.reset() + ' · ' + active.name}
									onclick={() => applyEffect(scope, group, active.values, active.id, true)}
									>restart_alt</button
								>{/if}
						</div>
						{#snippet control(key: (typeof group.keys)[number])}
							{@const style = property(scope, key)}
							{#if style}<StyleControl
									{style}
									{target}
									showControl
									disabled={false}
									applyValueSimple={(v) => (style.value = v)}
								/>{/if}
						{/snippet}
						{#if !chosen.disabled || !toggle}
							{#each group.keys as key (key)}{#if key !== group.toggle && key !== 'background-horizontal-padding'}{@render control(
										key
									)}{/if}{/each}
							{#if group.category === 'background'}
								<details>
									<summary>{$LL.style.groupAdvanced()}</summary>
									{#each ['background-horizontal-padding', 'always-show', 'time-ranges', 'background-css'] as id (id)}
										{#if !isStyleInactive(target!, group.category, id, (key) => (scope.clips.length ? scope.clips : [undefined]).map( (clip) => scope.styles!.getEffectiveValue(key as (typeof group.keys)[number], clip) ), false)}{@render control(
												id as (typeof group.keys)[number]
											)}{/if}
									{/each}
								</details>
							{/if}
						{/if}
					</section>
				{/key}
			{:else}<p>{$LL.style.noMatchingStyles()}</p>{/if}
			<div class="mt-3 pt-3 border-t border-color">
				<strong class="text-xs text-secondary">{$copy.active()} · {applied.length}</strong>
				<div class="flex flex-wrap gap-1 mt-2">
					{#each applied as item (item.group.category)}<button
							class="chip"
							type="button"
							onclick={() => {
								search = '';
								inspector.category = item.group.category;
							}}>• {item.active?.name ?? item.title}{item.modified ? ' *' : ''}</button
						>{/each}
				</div>
			</div>
		</div>
	{/if}
</aside>

<style>
	@container (max-width:320px) {
		.categories.categories {
			padding: 5px;
			gap: 0;
		}
		.categories.categories button {
			padding-inline: 0;
			letter-spacing: -0.25px;
		}
	}
	.categories {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 3px;
		padding: 8px;
		border-bottom: 1px solid var(--border-color);
	}
	.categories button,
	.chip,
	summary {
		padding: 5px 3px;
		border-radius: 6px;
		cursor: pointer;
		font-size: 12px;
	}
	.categories button {
		position: relative;
		display: grid;
		justify-items: center;
		gap: 3px;
		border: 1px solid transparent;
		overflow-wrap: anywhere;
		font-size: clamp(10px, 3.55cqw, 12px);
	}
	.categories button:disabled {
		opacity: 0.4;
	}
	.categories button:hover,
	.chip,
	summary:hover {
		background: var(--bg-accent);
	}
	.categories button[aria-pressed='true'] {
		color: var(--accent-primary);
		border-color: currentColor;
		background: var(--bg-accent);
	}
	.enabled:after {
		content: '';
		position: absolute;
		top: 5px;
		inset-inline-end: 6px;
		background: var(--accent-primary);
		height: 5px;
		width: 5px;
		border-radius: 50%;
	}
	.sample {
		width: 100%;
		object-fit: cover;
	}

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
	input {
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
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 88px), 1fr));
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
		aspect-ratio: 1.75;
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
