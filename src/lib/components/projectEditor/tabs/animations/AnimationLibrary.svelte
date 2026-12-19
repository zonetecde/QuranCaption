<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import {
		animationScope,
		animationGroups,
		getAnimation,
		animationName,
		animationVariant,
		applyCombination,
		combinationName,
		orientCombination,
		combinationPatch,
		combinations,
		defaultAnimation,
		supportsAnimation,
		variantCount,
		type Combination
	} from '$lib/editor/styles/animations';
	import { animationKeys, animationList } from '$lib/classes/styles/definitions/animations';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import HoverPreviewToggle from '../../HoverPreviewToggle.svelte';
	import EffectCategories from '../styleEditor/EffectCategories.svelte';
	import { effectGroups } from '$lib/editor/styles/styleEffects';
	import StyleTarget from '../styleEditor/StyleTarget.svelte';
	import TextScope from '../videoEditor/TextScope.svelte';
	import { studioLabels as studio } from '../styleEditor/studioLabels';
	import { effectPreview, previewCombination } from '../styleEditor/effectPreview.svelte';
	import { animationLabels as labels, familyNames } from './animationLabels';
	import { animationUi as ui, browseAnimation } from './animationUi.svelte';
	import AnimationCard from './AnimationCard.svelte';
	import { getWordByWordHintTarget } from '../styleEditor/styleDependencies';

	let { layer }: { layer: string } = $props();
	const settings = $derived(globalState.settings!);
	const scope = $derived(animationScope(globalState.currentProject!, layer));
	const tabs = $derived([
		[0, $labels.enter()],
		[2, $labels.loop()],
		[1, $labels.out()],
		[3, $studio.effects()],
		[-1, $labels.mix()]
	] as const);
	const family = $derived(ui.family);
	const effects = $derived(
		effectGroups
			.map((group) => animationGroups.indexOf(group))
			.filter((f) => f >= 3 && supportsAnimation(scope, f))
	);
	const available = $derived(supportsAnimation(scope, 0));
	let hover = $state(true);
	let full = $state(false);
	let selected = $state<string>();
	let confirmation = $state<HTMLDialogElement>();
	$effect(() => {
		if (confirmation && !confirmation.open) confirmation.showModal();
	});
	let list = $state<HTMLDivElement>();
	const query = $derived(ui.search.trim().toLocaleLowerCase());
	const rtl = $derived(
		(scope.layer === 'arabic' && scope.project.kind === 'recitation') ||
			!!scope.styles?.getEffectiveValue('text-direction', scope.clips[0])
	);
	const mixes = $derived([
		...settings.animationPresets.map((combo, i) => ({
			id: combo.id,
			name: combo.name,
			combo,
			variant: i,
			thumbnail: combo.thumbnail,
			personal: true
		})),
		...combinations.map((combo, variant) => ({
			id: 'mix-' + variant,
			name: combinationName(variant),
			combo: orientCombination(combo, rtl),
			variant,
			thumbnail: undefined,
			personal: false
		}))
	]);
	const filtered = $derived(
		mixes.filter(
			(item) =>
				matches(item.id, item.name) &&
				(scope.styles ||
					!Object.values(item.combo.animations)
						.flatMap(animationList)
						.some((a) => a.sync === 'word'))
		)
	);
	const chosen = $derived(filtered.find((item) => item.id === selected));
	const changes = $derived(
		chosen
			? Object.keys(combinationPatch(scope, chosen.combo, full)).map((key) => {
					const slot = animationKeys.findIndex((k) => k === key);
					return slot < 0
						? getStyleName(key, $LL)
						: $familyNames[slot] +
								' · ' +
								animationList(chosen!.combo.animations[slot])
									.map((item) => animationName(slot, animationVariant(slot, item)))
									.join(' + ');
				})
			: []
	);
	const categories = $derived([
		$labels.motion(),
		$labels.scale(),
		$labels.reveal(),
		$labels.light()
	]);
	const groups = $derived.by(() => {
		if (family === -1) return [];
		const families =
			family >= 3 ? (query || ui.favorites || !effects.length ? effects : [family]) : [family];
		return families
			.flatMap((f) =>
				Array.from({ length: f < 2 ? 4 : 1 }, (_, i) => {
					const title = f < 2 ? categories[i] : $familyNames[f];
					const variants: (number | 'cut')[] = Array.from(
						{ length: f < 2 ? 8 : variantCount(f) },
						(_, j) => 8 * i + j
					).filter(
						(v) =>
							matches(f + '-' + v, title + ' ' + animationName(f, v)) &&
							(scope.layer !== 'ayah-container' || defaultAnimation(f, v).unit !== 'word') &&
							(scope.styles || defaultAnimation(f, v).sync !== 'word')
					);
					if (i === 0 && matches(f + '-cut', title + ' ' + animationName(f, 'cut')))
						variants.unshift('cut');
					return { family: f, title, variants };
				})
			)
			.filter((g) => g.variants.length);
	});

	/** @param {string} id Catalogue key. @param {string} label Localized search field. @returns {boolean} */
	function matches(id: string, label: string): boolean {
		return (
			(!ui.favorites || settings.animationFavorites.includes(id)) &&
			label.toLocaleLowerCase().includes(query)
		);
	}
	/** @param {Combination} combo Selected composition. @returns {void} Apply exactly the listed patch. */
	function apply(combo: Combination): void {
		effectPreview.value = undefined;
		applyCombination(scope, combo, full);
		selected = undefined;
		inspector.open = true;
		ui.variant = -1;
		ui.focused = Number(Object.keys(combo.animations).find((k) => supportsAnimation(scope, +k)));
	}
	/** @param {string} id Personal composition. @param {string} name Display name. @returns {Promise<void>} */
	async function remove(id: string, name: string): Promise<void> {
		selected = undefined;
		if (!(await ModalManager.confirmModal($LL.common.delete() + ' · ' + name + '?'))) return;
		settings.animationPresets = settings.animationPresets.filter((p) => p.id !== id);
		settings.animationFavorites = settings.animationFavorites.filter((i) => i !== id);
		await Settings.save();
	}
	$effect(() => {
		void scope;
		void hover;
		void family;
		void full;
		void chosen;
		return () => {
			effectPreview.value = undefined;
		};
	});
	$effect(() => {
		if (family >= 3 && available && !effects.includes(family)) ui.family = effects[0] ?? 0;
	});
	$effect(() => {
		void family;
		void query;
		void ui.favorites;
		if (list) {
			list.scrollTop = 0;
			list
				.querySelector('.cards button[aria-pressed=true]:first-child')
				?.scrollIntoView({ block: 'nearest', container: 'nearest' } as ScrollIntoViewOptions);
		}
	});
</script>

<svelte:window onblur={() => (effectPreview.value = undefined)} />
<aside
	class="library flex flex-col h-full min-h-0 overflow-hidden bg-secondary text-primary text-xs"
>
	<header class="flex items-center px-[var(--panel-pad)] gap-[8px] h-[52px] shrink-0">
		{#if inspector.open === false}<StyleTarget {layer} />{:else}
			<span class="material-icons-outlined text-accent">animation</span>
			<strong class="grow text-[15px] tracking-[-0.35px]">{$labels.title()}</strong>
		{/if}
		<HoverPreviewToggle
			label={$studio.hoverPreview()}
			enabled={hover}
			onclick={() => (hover = !hover)}
		/>
		<button
			class="material-icons-outlined"
			type="button"
			title={shortcutTitle(
				$LL.common.close(),
				settings.shortcuts.EDITING.TOGGLE_STYLE_LIBRARY.keys
			)}
			onclick={() => (inspector.libraryOpen = false)}>close</button
		>
	</header>
	{#if inspector.open === false}<TextScope {layer} />{/if}
	<nav>
		{#each tabs as [id, title] (id)}
			<button
				type="button"
				disabled={id === 3 && !effects.length}
				aria-pressed={id === 3 ? family >= 3 : family === id}
				onclick={() => browseAnimation(id === 3 ? (effects[0] ?? 3) : id)}>{title}</button
			>
		{/each}
	</nav>
	{#if available}
		<div class="flex items-center gap-2 mx-3 mt-2">
			<input
				type="search"
				class="min-w-0 flex-1 text-xs! h-8!"
				aria-label={$LL.common.search()}
				placeholder={$LL.common.search()}
				bind:value={ui.search}
			/>
			<button
				type="button"
				class="material-icons"
				aria-pressed={ui.favorites}
				title={$transitionLabels.favorites()}
				onclick={() => (ui.favorites = !ui.favorites)}
				>{ui.favorites ? 'star' : 'star_outline'}</button
			>
		</div>
		<p class="mx-3 mt-2 text-secondary leading-relaxed">
			{family === -1
				? $labels.mixHint()
				: family === 0
					? $labels.enterHint()
					: family === 1
						? $labels.outHint()
						: family === 2
							? $labels.loopHint()
							: $labels.effectsHint()}
		</p>
		{#if family === -1}
			<div
				class="mode mx-3 mt-2 flex gap-1 rounded-md bg-primary p-[3px] text-xs"
				role="group"
				aria-label={$LL.common.apply()}
			>
				{#each [false, true] as look (look)}
					<button
						type="button"
						class="flex-1 rounded px-2 py-2 font-semibold"
						aria-pressed={full === look}
						onclick={() => (full = look)}>{look ? $labels.full() : $labels.only()}</button
					>
				{/each}
			</div>
		{/if}
		{#if family >= 3 && !query && !ui.favorites}
			<EffectCategories
				items={effects.map((id) => {
					const animation = getAnimation(scope, id);
					return {
						group: animationGroups[id]!,
						title: $familyNames[id],
						enabled: animationList(animation).some((item) => item.enabled !== false),
						selected: family === id,
						onclick: () => browseAnimation(id)
					};
				})}
			/>
		{/if}
		<div class="min-h-0 flex-1 overflow-y-auto p-3" bind:this={list}>
			{#if family === -1}
				{#each [true, false] as personal (personal)}
					{@const items = filtered.filter((i) => i.personal === personal)}
					{#if items.length}
						{#if personal || settings.animationPresets.length}<h4>
								{personal ? $labels.custom() : $labels.mix()}
							</h4>{/if}
						<div class="cards mixes">
							{#each items as item (item.id)}
								<AnimationCard
									{scope}
									family={-1}
									{hover}
									{...item}
									{full}
									selected={selected === item.id}
									onselect={() => (selected = item.id)}
								/>
							{/each}
						</div>
					{/if}
				{/each}
				{#if !filtered.length}<p>{$LL.style.noMatchingStyles()}</p>{/if}
			{:else}
				{#each groups as group (group.title)}
					<h4>{group.title}</h4>
					<div class="cards">
						{#each group.variants.filter((v) => group.family !== 11 || v === 'cut' || v < 11) as variant (group.family + '-' + variant)}
							<AnimationCard {scope} family={group.family} {variant} {hover} />
						{/each}
					</div>
					{#if group.family === 11 && group.variants.some((v) => v !== 'cut' && v >= 11)}
						<details
							open={!!query ||
								ui.favorites ||
								(ui.variant !== undefined && ui.focused === 11 && ui.variant >= 11)}
						>
							<summary class="py-3 cursor-pointer text-sm font-semibold"
								>{$LL.style.groupAdvanced()}</summary
							>
							<div class="cards">
								{#each group.variants.filter((v) => v !== 'cut' && v >= 11) as variant (variant)}
									<AnimationCard {scope} family={group.family} {variant} {hover} />
								{/each}
							</div>
						</details>
					{/if}
				{:else}<p>{$LL.style.noMatchingStyles()}</p>{/each}
			{/if}
		</div>
		{#if family === -1 && chosen}
			<dialog
				bind:this={confirmation}
				aria-label={chosen.name}
				oncancel={() => (selected = undefined)}
				class="m-auto w-[min(28rem,92vw)] rounded-xl border border-color p-5 bg-secondary text-primary text-sm shadow-xl"
			>
				<div class="flex items-center gap-2 mb-1">
					<strong class="truncate flex-1 text-base">{chosen.name}</strong>
					{#if chosen.personal}<button
							type="button"
							title={$LL.common.delete()}
							class="material-icons-outlined"
							onclick={() => chosen && remove(chosen.id, chosen.name)}>delete_outline</button
						>{/if}
					<button
						type="button"
						title={$LL.common.close()}
						class="material-icons-outlined"
						onclick={() => (selected = undefined)}>close</button
					>
				</div>

				<p class="mt-3 text-secondary overflow-y-auto max-h-48 leading-relaxed">
					{$labels.replace()} · {changes.join(', ')}
				</p>
				{#if Object.values(chosen.combo.animations)
					.flatMap(animationList)
					.some((a) => a.sync === 'word') && getWordByWordHintTarget(scope)}<p
						class="text-amber-400"
					>
						{$labels.missing()}
					</p>{/if}
				<div class="flex gap-2 mt-5">
					<button
						type="button"
						class="flex-1 rounded-md bg-primary"
						class:preview={!!effectPreview.value}
						onclick={() => chosen && previewCombination(scope, chosen.combo, full)}
						onpointerenter={() => hover && chosen && previewCombination(scope, chosen.combo, full)}
						onpointerleave={() => (effectPreview.value = undefined)}
						onfocus={() => hover && chosen && previewCombination(scope, chosen.combo, full)}
						onblur={() => (effectPreview.value = undefined)}>{$labels.play()}</button
					>
					<button
						type="button"
						class="flex-1 rounded-md bg-accent text-accent p-2"
						disabled={!changes.length}
						onclick={() => chosen && apply(chosen.combo)}>{$LL.common.apply()}</button
					>
				</div>
			</dialog>
		{/if}
	{:else}<p class="p-3 text-secondary">{$studio.chooseText()}</p>{/if}
</aside>

<style>
	dialog {
		color: var(--text-primary);
	}
	.mode button[aria-pressed='true'],
	.mode button[aria-pressed='true']:hover {
		background: var(--accent-primary);
		color: var(--bg-primary);
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 55%);
	}
	dialog:has(.preview) {
		opacity: 0.1;
	}
	dialog:has(.preview)::backdrop {
		background: transparent;
	}
	input {
		background-color: var(--bg-primary);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		border-radius: 5px;
	}
	button {
		cursor: pointer;
	}
	header button,
	.material-icons,
	.material-icons-outlined {
		font-size: 18px;
	}
	button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	button:not(:disabled):hover,
	button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	nav {
		display: flex;
		padding: 5px 8px;
		gap: 3px;
		flex-wrap: wrap;
		border-bottom: 1px solid var(--border-color);
	}
	nav button {
		flex: auto;
		border-radius: 6px;
		min-height: 28px;
		padding: 4px 5px;
		color: var(--text-secondary);
	}
	nav button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: var(--bg-accent);
		font-weight: 600;
	}
	h4 {
		font-weight: 600;
		margin-bottom: 8px;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(86px, 1fr));
		gap: 7px;
		margin-bottom: 16px;
	}
	.cards.mixes {
		grid-template-columns: repeat(auto-fill, minmax(115px, 1fr));
	}
</style>
