<script lang="ts">
	import HoverPreviewToggle from '../../HoverPreviewToggle.svelte';
	import TextScope from '../videoEditor/TextScope.svelte';
	import StyleTarget from './StyleTarget.svelte';
	import StyleElements from './StyleElements.svelte';
	import StyleControl from './Style.svelte';
	import EffectResults from './EffectResults.svelte';
	import {
		getWordByWordHintTarget,
		isStyleInactive,
		advancedEffects,
		supportsEffectKey,
		effectResults
	} from './styleDependencies';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import {
		applyEffect,
		origins,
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
	const tab = $derived(globalState.presetLibrary.tab);
	const scope = $derived(effectScope(project, layer));
	const groups = $derived(availableEffects(scope));

	let hover = $state(true);
	let timer: ReturnType<typeof setTimeout>;
	let toggleControl = $state<ReturnType<typeof StyleControl>>();
	let list = $state<HTMLDivElement>();
	const query = $derived(inspector.effectSearch.trim().toLocaleLowerCase());
	const hits = $derived(effectResults(scope, query, $LL));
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
					name: $copy[name as keyof typeof $copy](),
					values,
					saved: undefined as SavedEffect | undefined
				})),
				...settings.effectPresets
					.filter((p) => p.category === group.category)
					.map((saved) => ({ ...saved, saved }))
			].filter((item) => layer === 'arabic' || !item.values['wbw-show-current-word-only']);
			const sources = origins(scope, group);
			const original = items.find((item) => sources.every((source) => source?.id === item.id));
			const active =
				original && matchesEffect(scope, group, original.values)
					? original
					: items.find((item) => matchesEffect(scope, group, item.values));
			const toggle = property(scope, group.toggle)!;
			const disabled = (scope.clips.length ? scope.clips : [undefined]).every((clip) => {
				const frames = scope.styles?.getEffectiveKeyframes(group.toggle, clip) ?? toggle.keyframes;
				return frames.length
					? frames.every((f) => !f.value)
					: !(scope.styles?.getEffectiveValue(group.toggle, clip) ?? toggle.value);
			});
			const advanced = advancedEffects(group);
			return {
				active,
				current,
				original,
				advanced,
				canRecall: sources.every((source) => !!source?.custom),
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
		if (group.category === 'word-by-word-highlight') return $copy['word-by-word-highlight']();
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
		void tab;
		void inspector.effectSearch;
		return clear;
	});
	$effect(() => {
		void inspector.category;
		const key = inspector.effectKey;
		if (list && tab === 'effects') {
			list.scrollTo(0, 0);
			if (key) list.querySelector('.focused')?.scrollIntoView({ block: 'nearest' });
		}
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
		{#if inspector.open === false}<StyleTarget {layer} />{:else}<span
				class="material-icons-outlined text-accent">grid_view</span
			><strong class="grow">{$copy.library()}</strong>
		{/if}{#if tab === 'effects'}
			<HoverPreviewToggle
				label={$copy.hoverPreview()}
				enabled={hover}
				onclick={() => (hover = !hover)}
			/>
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
	{#if inspector.open === false}<TextScope {layer} />{/if}
	<nav class="mx-2 flex rounded-md bg-primary p-1 gap-1">
		{#each ['presets', 'effects', 'elements'] as id}
			<button
				type="button"
				aria-pressed={tab === id}
				onclick={() => (globalState.presetLibrary.tab = id as typeof tab)}
			>
				{id === 'presets'
					? $LL.editor.presetsLabel()
					: id === 'effects'
						? $copy.effects()
						: $copy.elements()}
			</button>
		{/each}
	</nav>
	{#if tab === 'elements'}
		<StyleElements {layer} />
	{:else if tab === 'presets'}
		<div class="min-h-0 flex-1">
			<PresetLibrary onBack={() => (globalState.presetLibrary.tab = 'effects')} />
		</div>
	{:else if !groups.length}
		<p class="p-4 text-secondary">{$copy.chooseText()}</p>
	{:else}
		<div class="px-2 pt-2">
			<input
				type="search"
				aria-label={$LL.common.search()}
				placeholder={$LL.common.search()}
				bind:value={inspector.effectSearch}
				oninput={() => (inspector.effectKey = undefined)}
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
					onclick={() => {
						inspector.effectKey = undefined;
						inspector.category = section.group.category;
					}}
					><span class="material-icons-outlined">{section.group.icon}</span>{section.title}</button
				>
			{/each}
		</div>
		<div class="flex-1 overflow-x-hidden overflow-y-auto min-h-0 px-3 pb-3" bind:this={list}>
			<EffectResults results={hits} />
			{#if chosen}
				{#key chosen.group.category}
					{@const { group, visible, active, current, original, advanced } = chosen}
					{@const toggle = group.toggle && property(scope, group.toggle)}
					{@const target = scope.styles?.target}
					{@const focus = inspector.category === group.category ? inspector.effectKey : undefined}
					<section data-effect-group={group.category}>
						<div class="flex items-center gap-1 py-2">
							<strong class="grow truncate" title={label(group)}>{chosen.title}</strong>
							<button
								type="button"
								class="icon"
								disabled={!current || (!!group.toggle && !current[group.toggle])}
								title={$LL.style.savePreset()}
								onclick={() => save(group)}><span class="material-icons-outlined">add</span></button
							>
							{#if toggle}<StyleControl
									bind:this={toggleControl}
									style={toggle}
									{target}
									headerControl
									disabled={false}
									applyValueSimple={(v) => (toggle.value = v)}
								/>{/if}
						</div>
						<h5>{$copy.quick()}</h5>
						<div class="cards" class:many={visible.length > 3}>
							<button
								type="button"
								class="card none"
								title={$LL.common.none()}
								aria-pressed={chosen.disabled}
								onclick={() => {
									clear();
									if (!chosen.disabled) toggleControl?.applyValue(false);
								}}
							>
								<span class="sample material-icons-outlined">block</span>
								<span class="block truncate px-1 py-1">{$LL.common.none()}</span>
							</button>
							{#each visible as item (item.id)}
								{@const saved = item.saved}
								<div class="relative">
									<button
										type="button"
										class="card"
										title={item.name}
										aria-pressed={!chosen.disabled && active?.id === item.id}
										onpointerenter={(event) => {
											clear();
											if (hover && event.pointerType !== 'touch' && !event.buttons)
												timer = setTimeout(() => previewEffect(scope, group, item.values), 110);
										}}
										onpointerleave={clear}
										onpointercancel={clear}
										onclick={() => {
											clear();
											applyEffect(
												scope,
												group,
												item.values,
												item.id,
												false,
												!active && (!chosen.disabled || !!original) ? chosen.items : undefined
											);
										}}
									>
										<img
											class="sample"
											alt=""
											src={saved?.thumbnail ?? '/effects/' + item.id + '.jpg'}
										/><span class="block truncate px-1 py-1">{item.name}</span>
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
															$LL.common.delete() + ' Â· ' + saved.name + '?'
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
							<button
								type="button"
								class="card custom"
								aria-pressed={!chosen.disabled && !active && !!current}
								onclick={() => {
									clear();
									if (chosen.canRecall && active) applyEffect(scope, group, {}, 'custom');
									else {
										if (chosen.disabled) toggleControl?.applyValue(true);
										list
											?.querySelector<HTMLElement>(
												'.style-control-list input,.style-control-list select'
											)
											?.focus();
									}
								}}
								><span class="sample material-icons-outlined">tune</span><span
									class="block truncate px-1 py-1">{$LL.common.custom()}</span
								></button
							>
						</div>
						{#if !chosen.disabled || (focus && focus !== group.toggle)}<div
								class="flex items-center gap-2 py-2"
							>
								<h5 class="grow">{current ? $copy.controls() : $LL.style.mixedValue()}</h5>
								{#if !active && original}<button
										type="button"
										class="icon material-icons-outlined"
										title={$copy.restore() + ' Â· ' + original.name}
										onclick={() => applyEffect(scope, group, original.values, original.id, true)}
										>restart_alt</button
									>{/if}
							</div>
							{#snippet control(key: (typeof group.keys)[number])}
								{@const style = property(scope, key)}
								{@const inactive =
									chosen.disabled ||
									(!!scope.styles &&
										isStyleInactive(
											target!,
											group.category,
											key,
											(id) =>
												(scope.clips.length ? scope.clips : [undefined]).map((clip) =>
													scope.styles!.getEffectiveValue(id as typeof key, clip)
												),
											false
										))}
								{#if style && supportsEffectKey(layer, key) && (key === focus || !inactive)}
									<div data-effect-property={key} class:focused={key === focus} inert={inactive}>
										<StyleControl
											{style}
											{target}
											showControl
											disabled={inactive ||
												(['wbw-line-background-height', 'wbw-line-background-position'].includes(
													key
												) &&
													!!scope.styles?.getEffectiveValue(
														'line-background-enable',
														scope.clips[0]
													))}
											applyValueSimple={(v) => (style.value = v)}
										/>
									</div>{/if}
							{/snippet}
							{#if group.category === 'word-by-word-highlight' && getWordByWordHintTarget()}<p
									class="text-xs text-secondary py-2"
								>
									{layer === 'arabic'
										? $LL.style.wbwMissingInfo()
										: $LL.style.translationWbwMissingMappingInfo()}
								</p>{/if}
							<div class="style-control-list">
								{#each group.keys as key (key)}{#if key !== group.toggle && !advanced.includes(key)}{@render control(
											key
										)}{/if}{/each}
								{#if advanced.length && (!chosen.disabled || (focus && advanced.includes(focus)))}<details
										open={!!focus && advanced.includes(focus)}
									>
										<summary>{$LL.style.groupAdvanced()}</summary
										>{#each advanced as key (key)}{@render control(
												key as typeof group.toggle
											)}{/each}
									</details>{/if}
							</div>
						{/if}
					</section>
				{/key}
			{:else if !hits.length}<p>{$LL.style.noMatchingStyles()}</p>{/if}
		</div>
		<footer
			class="flex shrink-0 items-center gap-2 whitespace-nowrap border-t border-color px-3 py-1 text-xs"
		>
			<strong class="text-secondary">{$copy.active()}:</strong>
			<div class="flex gap-1 overflow-x-auto">
				{#each applied as item (item.group.category)}
					<button
						class="chip"
						type="button"
						onclick={() => {
							inspector.effectSearch = '';
							inspector.effectKey = undefined;
							inspector.category = item.group.category;
						}}>{item.active?.name ?? item.title}</button
					>
				{:else}
					<span class="text-secondary">&mdash;</span>
				{/each}
			</div>
		</footer>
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
	.card[aria-pressed='true']:after {
		content: '\2713';
		position: absolute;
		inset-block-start: 3px;
		inset-inline-end: 3px;
		border-radius: 50%;
		background: var(--accent-primary);
		color: var(--bg-primary);
		width: 16px;
		line-height: 16px;
	}
	.style-control-list {
		display: grid;
		gap: 8px;
		grid-template-columns: minmax(0, 1fr);
	}

	.categories {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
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
	.chip {
		padding: 3px 6px;
	}
	.chip:hover {
		color: var(--accent-primary);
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
	@container (width <= 365px) or (height <= 680px) {
		.categories {
			padding: 5px;
			gap: 2px;
		}
		.categories button {
			display: flex;
			align-items: center;
			text-align: start;
			min-height: 32px;
			padding: 2px 6px;
			line-height: 1.2;
		}
		.categories .material-icons-outlined {
			font-size: 15px;
		}
		.categories .enabled:after {
			top: 2px;
			inset-inline-end: 2px;
			width: 4px;
			height: 4px;
		}
	}
	@container (width < 310px) {
		.card .truncate {
			padding-inline: 2px;
			font-size: 11px;
		}

		.categories button {
			justify-content: center;
			text-align: center;
			padding-inline: 3px;
		}
		.categories .material-icons-outlined {
			display: none;
		}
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

	.focused {
		outline: 1px solid var(--accent-primary);
		outline-offset: 3px;
		border-radius: 5px;
		margin: 5px;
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
	nav button {
		min-width: 0;
		overflow-wrap: anywhere;
		flex: 1;
		font-size: clamp(11px, 3.8cqw, 13px);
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
		height: 34px;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 7px;
	}
	@container (max-width:365px) {
		.cards {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	@container (min-width:395px) {
		.cards:not(.many) {
			grid-template-columns: repeat(5, minmax(0, 1fr));
		}
	}
	@container (min-width:440px) {
		.cards.many {
			grid-template-columns: repeat(auto-fit, minmax(95px, 1fr));
		}
	}
	.card .truncate {
		white-space: normal;
		overflow-wrap: anywhere;
		line-height: 15px;
		display: grid;
		place-items: center;
		min-height: 26px;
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
	@container (width <= 365px) or (height <= 680px) {
		.cards {
			gap: 5px;
		}
		.sample {
			height: 34px;
			aspect-ratio: auto;
			font-size: 20px;
		}
		.card .truncate {
			min-height: 22px;
			padding-block: 2px;
		}
		.card[aria-pressed='true']:after {
			width: 13px;
			line-height: 13px;
			font-size: 10px;
		}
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
