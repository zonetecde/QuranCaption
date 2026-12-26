<script lang="ts">
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import { createCardPreview } from '../cardPreview';
	const cardPreview = createCardPreview();
	import DeselectButton from '$lib/components/shared/DeselectButton.svelte';
	import { focusLibraryItem } from '../animations/animationUi.svelte';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { display } from '$lib/runes/display.svelte';
	import WordInspector from './WordInspector.svelte';
	import WordStyles from './WordStyles.svelte';
	import { wordLabels } from './wordLabels';
	import AnimationQuick from '../animations/AnimationQuick.svelte';
	import GalleryLimit from '../animations/GalleryLimit.svelte';
	import HoverPreviewToggle from '../../HoverPreviewToggle.svelte';
	import StyleElements from './StyleElements.svelte';
	import StyleControl from './Style.svelte';

	import EffectControls from './EffectControls.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import {
		applyEffect,
		effectDisabled,
		origins,
		matchesEffect,
		property,
		availableEffects,
		effectScope,
		effectValues,
		type EffectGroup,
		type SavedEffect
	} from '$lib/editor/styles/styleEffects';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { effectPreview, previewCustom, previewEffect } from './effectPreview.svelte';
	import { renderThumbnails, thumbnailSource } from './effectThumbnail';
	import { studioLabels as copy } from './studioLabels';
	import PresetLibrary from './presets/components/PresetLibrary.svelte';

	let { layer }: { layer: string } = $props();
	const project = $derived(globalState.currentProject!);
	const settings = $derived(globalState.settings!);
	const preferences = $derived(project.projectEditorState.stylesEditor);
	let expanded = $state(false);
	let libraryWidth = $state(0);
	const columns = $derived(libraryWidth >= 355 ? 4 : 3);
	// Reserve one card each for None and Custom.
	const limit = $derived(columns * 2 - 2);
	const tab = $derived(preferences.libraryTab);
	const scope = $derived(effectScope(project, layer));
	const groups = $derived(availableEffects(scope));

	let toggleControl = $state<ReturnType<typeof StyleControl>>();
	let list = $state<HTMLDivElement>();
	const filters = $derived(panelContext(project, 'style-effects'));
	const query = $derived(filters.query.trim().toLocaleLowerCase());
	const sections = $derived(
		groups.map((group) => {
			const title =
				group.category === 'word-by-word-highlight'
					? $wordLabels.title()
					: group.category === 'effects'
						? $copy.filters()
						: $copy[group.category as keyof typeof $copy]();
			const current = effectValues(scope, group);
			const items = [
				...group.presets.map(({ name, values }) => ({
					id: name,
					name: $copy[name as keyof typeof $copy](),
					values,
					saved: undefined as SavedEffect | undefined
				})),
				...settings.effectPresets
					.filter(
						(p) => group.category !== 'word-by-word-highlight' && p.category === group.category
					)
					.map((saved) => ({ ...saved, saved }))
			];
			const sources = origins(scope, group);
			const original = items.find((item) => sources.every((source) => source?.id === item.id));
			const active =
				original && matchesEffect(scope, group, original.values)
					? original
					: items.find((item) => matchesEffect(scope, group, item.values));
			return {
				active,
				current,
				original,
				canRecall: sources.every((source) => !!source?.custom),
				disabled: group.category === 'word-by-word-highlight' || effectDisabled(scope, group),
				group,
				title,
				items,
				visible: items.filter((i) =>
					(title + ' ' + label(group) + ' ' + i.name).toLocaleLowerCase().includes(query)
				)
			};
		})
	);

	const results = $derived(
		sections.filter(
			(item) =>
				item.visible.length ||
				(item.group.category === 'word-by-word-highlight' &&
					item.title.toLocaleLowerCase().includes(query))
		)
	);
	const chosen = $derived(
		results.find((item) => item.group.category === preferences.effectCategory) ?? results[0]
	);

	/** @param {EffectGroup} group Effect family. @returns {string} Localized inspector label. */
	function label(group: EffectGroup): string {
		if (group.category === 'word-by-word-highlight') return $wordLabels.title();
		return group.category === 'effects' ? $copy.filters() : getStyleName(group.category, $LL);
	}

	/** @returns {void} Cancel delayed work and drop the preview-only patch. */
	function clear(): void {
		effectPreview.value = undefined;
	}

	/** @param {EffectGroup} group Chosen family. @param {boolean} inspect Open controls on touch.
	 * @returns {void} Use the same inspector for the card and its settings shortcut. */
	function focusEffect(group: EffectGroup, inspect: boolean): void {
		preferences.effectCategory = group.category;
		preferences.currentPanel = 'effect';
		preferences.searchQuery = '';
		preferences.scrollPosition = 0;
		inspector.effectKey = undefined;
		focusLibraryItem(project, inspect);
	}

	/** @returns {void} Disable the current style without replacing its values. */
	function disableEffect(): void {
		clear();
		toggleControl?.applyValue(false);
		filters.inspectorHint = 0;
	}

	$effect(() => {
		void layer;
		void scope.styles?.target;
		void scope.clips.join(',');
		void tab;
		void filters.query;
		return clear;
	});
	$effect(() => {
		void preferences.effectCategory;
		expanded = false;
		void query;
		const key = inspector.effectKey;
		if (list && tab === 'effects') {
			list.scrollTo(0, 0);
			if (display.compact) list.closest('.library')?.scrollTo(0, 0);
			if (key) list.querySelector('.focused')?.scrollIntoView({ block: 'nearest' });
		}
	});

	/** @param {SavedEffect} saved Personal preset. @param {SavedEffect['values']} values New appearance. @returns {Promise<void>} Replace the image and values together. */
	async function update(saved: SavedEffect, values: SavedEffect['values']): Promise<void> {
		const thumbnail = await renderThumbnails(values);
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
			const thumbnail = await renderThumbnails(values);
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
	bind:clientWidth={libraryWidth}
	class="library flex min-h-0 flex-col bg-secondary text-primary"
	class:h-full={tab === 'presets' ||
		tab === 'elements' ||
		preferences.effectCategory === 'word-by-word-highlight'}
>
	{#if tab === 'elements'}
		<StyleElements {layer} />
	{:else if tab === 'presets'}
		<div class="min-h-0 flex-1">
			{#key project}<PresetLibrary onBack={() => (preferences.libraryTab = 'effects')} />{/key}
		</div>
	{:else if !groups.length}
		<p class="p-4 text-secondary">{$copy.chooseText()}</p>
	{:else}
		<div
			class="flex-1 overflow-x-hidden overflow-y-auto min-h-0 px-(--studio-pad) pb-3"
			bind:this={list}
			use:rememberScroll={filters}
		>
			{#if chosen && (!query || chosen.group.category !== 'word-by-word-highlight')}
				{#key chosen.group.category}
					{@const { group, visible, active, current, original } = chosen}
					{@const customSelected = !chosen.disabled && !active && !!current}
					{@const toggle = group.toggle && property(scope, group.toggle)}
					{@const actions = {
						inspect: () => focusEffect(group, true),
						remove: toggle ? disableEffect : undefined
					}}
					{@const target = scope.styles?.target}
					{@const focus =
						preferences.effectCategory === group.category ? inspector.effectKey : undefined}
					<section
						data-effect-group={group.category}
						inert={display.compact &&
							!!layerFlags(project.content, layer).locked &&
							group.category !== 'word-by-word-highlight'}
					>
						{#if group.category === 'word-by-word-highlight'}
							<WordInspector />
							<details class="text-secondary text-xs">
								<summary class="py-2">{$wordLabels.title()}</summary><WordStyles />
							</details>
						{:else}
							<header class="studio-title">
								<strong class="grow truncate" title={label(group)}>{chosen.title}</strong>
								<button
									type="button"
									class="icon"
									disabled={!current || (!!group.toggle && !current[group.toggle])}
									title={$LL.style.savePreset()}
									onclick={() => save(group)}
									><span class="material-icons-outlined">add</span></button
								>
								{#if toggle}<StyleControl
										bind:this={toggleControl}
										style={toggle}
										{target}
										headerControl
										disabled={false}
										applyValueSimple={(v) => (toggle.value = v)}
									/>{/if}
								{#if !display.compact}<HoverPreviewToggle label={$copy.hoverPreview()} />{/if}
							</header>
							<div class="studio-presets">
								<strong>{$transitionLabels.presets()}</strong>
								<GalleryLimit
									count={visible.length}
									hasMore={visible.length > limit}
									bind:expanded
								/>
							</div>
							<div class="cards" style:--columns={columns}>
								<button
									type="button"
									class="card none library-choice"
									title={$LL.common.none()}
									aria-pressed={chosen.disabled}
									use:cardPreview={{
										show: () => previewEffect(scope, group, { [group.toggle]: false }),
										clear
									}}
									onclick={() => !chosen.disabled && disableEffect()}
								>
									<span class="sample material-icons-outlined" aria-hidden="true">block</span>
									<span class="block truncate px-1 py-1">{$LL.common.none()}</span>
								</button>
								{#each expanded ? visible : visible.slice(0, limit) as item (item.id)}
									{@const saved = item.saved}
									{@const selected = !chosen.disabled && active?.id === item.id}
									<div class="relative">
										<button
											type="button"
											class="card library-choice"
											data-effect={item.id}
											title={item.name}
											aria-pressed={selected}
											use:cardPreview={{
												actions: selected ? actions : undefined,
												show: () => previewEffect(scope, group, item.values),
												clear,
												apply: () => {
													applyEffect(
														scope,
														group,
														item.values,
														item.id,
														false,
														!active && (!chosen.disabled || !!original) ? chosen.items : undefined
													);
													focusEffect(group, false);
												}
											}}
										>
											<img
												class="sample"
												alt=""
												src={thumbnailSource(layer, '/styles/effects/' + item.id, saved?.thumbnail)}
											/><span class="block truncate px-1 py-1">{item.name}</span>
										</button>
										{#if selected && actions.remove}
											<DeselectButton name={item.name} onclick={actions.remove} />
										{/if}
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
																$LL.common.delete() + ' “' + saved.name + '” ?'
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
								<div class="relative">
									<button
										type="button"
										class="card custom library-choice"
										aria-pressed={customSelected}
										use:cardPreview={{
											actions: customSelected ? actions : undefined,
											show: () => previewCustom(scope, group, chosen.canRecall && !!active),
											clear,
											apply: () => {
												if (chosen.canRecall && active) applyEffect(scope, group, {}, 'custom');
												else if (chosen.disabled) toggleControl?.applyValue(true);
												focusEffect(group, true);
											}
										}}
										><span class="sample material-icons-outlined">tune</span><span
											class="block truncate px-1 py-1">{$LL.common.custom()}</span
										></button
									>
									{#if customSelected && actions.remove}
										<DeselectButton name={$LL.common.custom()} onclick={actions.remove} />
									{/if}
								</div>
							</div>
							{#if display.compact}<p class="text-center text-xs text-secondary py-2">
									{$copy.holdPreview()}
								</p>{/if}
							{#if !chosen.disabled || (focus && focus !== group.toggle)}
								<div class="flex items-center gap-2 py-2">
									<h5 class="grow">{current ? $copy.controls() : $LL.style.mixedValue()}</h5>
									{#if !active && original}<button
											type="button"
											class="icon material-icons-outlined"
											title={$copy.restore() + ' ' + original.name}
											onclick={() => applyEffect(scope, group, original.values, original.id, true)}
											>restart_alt</button
										>{/if}
								</div>
								<EffectControls {scope} {group} {focus} disabled={chosen.disabled} />
							{/if}
						{/if}
						<AnimationQuick {scope} category={group.category} />
					</section>
				{/key}
			{/if}
		</div>
	{/if}
</aside>

<style>
	h5 {
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.045em;
		text-transform: uppercase;
		color: var(--text-secondary);
		padding: 6px 0;
	}
	.custom {
		border-style: dashed;
	}
	.none .sample,
	.custom .sample {
		background: transparent;
		color: inherit;
	}
	.card {
		position: relative;
	}
	.card.none[aria-pressed='true']:after {
		content: '\2713';
		position: absolute;
		inset-block-start: 2px;
		inset-inline-start: 2px;
		border-radius: 50%;
		background: var(--accent-primary);
		color: var(--bg-primary);
		width: 16px;
		line-height: 16px;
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
	.icon:hover {
		color: var(--accent-primary);
		background: var(--bg-accent);
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
		gap: 7px;
	}
	.card .truncate {
		white-space: normal;
		overflow-wrap: anywhere;
		display: grid;
		place-items: center;
	}
	.card {
		height: 100%;
		display: flex;
		flex-direction: column;
	}
	.card .truncate {
		flex: 1;
	}
	.card {
		width: 100%;
		overflow: hidden;
		border: 1px solid var(--border-color);
		border-radius: 8px;
		background: var(--bg-primary);
		font-size: 12px;
	}
	.card[aria-pressed='true'] {
		background: var(--bg-accent);
	}
	.sample {
		display: grid;
		place-items: center;
		aspect-ratio: 5/3;
		background-size: cover;
		background-position: center;
		background-color: #354960;
		color: #ced8e2;
		font-size: 26px;
	}
	.card.none[aria-pressed='true'] {
		box-shadow: inset 0 0 0 1px var(--accent-primary);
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
