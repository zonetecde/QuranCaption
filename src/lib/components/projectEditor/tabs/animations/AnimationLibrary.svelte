<script lang="ts">
	import EmptySearch from '../EmptySearch.svelte';
	import { animationFilters } from './animationUi.svelte';
	import { rememberScroll, panelContext } from '../../panelContext.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
	import {
		cameraConflicts,
		cameraTargets,
		layerFlags
	} from '$lib/services/styles/OverlayLayerService';
	import { display } from '$lib/runes/display.svelte';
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
		combinationTargets,
		combinationScreen,
		combinations,
		cameraCombinations,
		defaultAnimation,
		supportsAnimation,
		variantCount,
		type Combination
	} from '$lib/editor/styles/animations';
	import {
		animationDesign,
		animationKeys,
		animationList
	} from '$lib/classes/styles/definitions/animations';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import LibraryHeader from '../styleEditor/LibraryHeader.svelte';
	import EffectCategories from '../styleEditor/EffectCategories.svelte';
	import { effectGroups } from '$lib/editor/styles/styleEffects';
	import { studioLabels as studio } from '../styleEditor/studioLabels';
	import { inheritAnimation } from '$lib/editor/styles/animations';
	import {
		effectPreview,
		previewAnimation,
		previewCombination
	} from '../styleEditor/effectPreview.svelte';
	import { animationLabels as labels, familyNames } from './animationLabels';
	import { animationUi as ui, browseAnimation, screenLabels } from './animationUi.svelte';
	import EnvironmentPanel from './EnvironmentPanel.svelte';
	import CameraPanel from './CameraPanel.svelte';
	import ScreenLibrary from './ScreenLibrary.svelte';
	import AnimationQuick from './AnimationQuick.svelte';
	import TextScope from '../videoEditor/TextScope.svelte';
	import AnimationCard from './AnimationCard.svelte';
	import { getWordByWordHintTarget } from '../styleEditor/styleDependencies';

	let { layer }: { layer: string } = $props();
	const settings = $derived(globalState.settings!);
	const scope = $derived(animationScope(globalState.currentProject!, layer));
	const preferences = $derived(scope.project.projectEditorState.stylesEditor);
	const motion = $derived(getAnimation(scope, 13));
	const timing = $derived(preferences.animationTiming);
	const effects = $derived(
		effectGroups
			.map((group) => animationGroups.findIndex((item) => item?.category === group.category))
			.filter((f) => f >= 3 && supportsAnimation(scope, f))
	);
	const effectFamily = $derived(
		effects.includes(preferences.animationEffect) ? preferences.animationEffect : effects[0]
	);
	const tab = $derived(
		preferences.animationTab === 'cameraMotion'
			? 4
			: preferences.animationTab === 'camera'
				? 3
				: preferences.animationTab === 'presets'
					? 0
					: preferences.animationTab === 'animation'
						? 2
						: 1
	);
	const screen = $derived(tab === 2 && preferences.screenMode);
	const family = $derived(
		tab === 3 ? 13 : tab === 0 ? -1 : tab === 1 ? timing : (effectFamily ?? 3)
	);
	const available = $derived(supportsAnimation(scope, tab === 3 ? 13 : 0));
	const shared = $derived(panelContext(scope.project, 'library-preview'));
	const hover = $derived(shared.hover);
	const full = $derived(preferences.applyAnimationAppearance);
	let selected = $state<string>();
	let confirmation = $state<HTMLDialogElement>();
	$effect(() => {
		if (confirmation && !confirmation.open) confirmation.showModal();
	});
	let list = $state<HTMLDivElement>();
	const filters = $derived(animationFilters(scope.project));
	/** @returns {void} Efface les critères du seul sous-onglet courant. */
	function clearFilters(): void {
		filters.query = '';
		filters.favorites = false;
	}
	const query = $derived(filters.query.trim().toLocaleLowerCase());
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
			id: 'scene-' + variant,
			name: combinationName(variant),
			combo: orientCombination(combo, (scope.styles && scope.project.kind === 'recitation') || rtl),
			variant,
			thumbnail: undefined,
			personal: false
		})),
		...Object.entries(cameraCombinations).map(([k, combo], variant) => ({
			id: 'camera-' + k,
			name: $labels[k as keyof typeof cameraCombinations](),
			combo,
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
	const source = $derived(filtered.find((item) => item.id === selected));
	const content = $derived(scope.project.content);
	let replacements = $state<Record<string, string>>({});
	const missing = $derived(
		source?.combo.camera ? cameraConflicts(content, source.combo.camera) : []
	);
	const chosen = $derived.by(() => {
		if (!source?.combo.camera || !missing.length) return source;
		const camera = cameraTargets(source.combo.camera, new Map(Object.entries(replacements)));
		return { ...source, combo: { ...source.combo, camera } };
	});
	const unresolved = $derived(
		!!chosen?.combo.camera && cameraConflicts(content, chosen.combo.camera).length > 0
	);
	const changes = $derived.by(() => {
		if (!chosen) return [];
		const screen = combinationScreen(scope, chosen.combo, full);
		const lines = combinationTargets(scope, chosen.combo).map(({ scope: target, combo }) => {
			const label = target.layer === 'arabic' ? $LL.editor.arabic() : target.layer;
			const names = Object.keys(combinationPatch(target, combo, full)).map((key) => {
				const slot = animationKeys.findIndex((k) => k === key);
				if (slot >= 0 && !combo.animations[slot])
					return $familyNames[slot] + ' · ' + $LL.common.none();
				return slot < 0
					? getStyleName(key, $LL)
					: $familyNames[slot] +
							' ' +
							animationList(combo.animations[slot])
								.map((item) => animationName(slot, animationVariant(slot, item)))
								.join(' + ');
			});
			return (
				(chosen?.combo.translation && scope.styles && scope.project.kind === 'recitation'
					? label + ' · '
					: '') + names.join(', ')
			);
		});
		if (screen) lines.push($screenLabels.screen() + ' · ' + $screenLabels[screen.kind]());
		const camera = chosen.combo.camera;
		if (camera?.cameraMotion)
			lines.push(camera.append ? $labels.cameraAppend() : $labels.cameraReplace());
		if (camera?.environment) lines.push($labels.sceneReplace());
		return lines.filter(Boolean);
	});
	const categories = $derived([
		$labels.motion(),
		$labels.scale(),
		$labels.reveal(),
		$labels.light()
	]);
	const groups = $derived.by(() => {
		if (family === -1) return [];
		const families =
			family === 13
				? [13]
				: family === 2 && supportsAnimation(scope, 12)
					? [12, 2]
					: family >= 3
						? query || filters.favorites || !effects.length
							? effects
							: [family]
						: [family];
		return families
			.flatMap((f) =>
				Array.from({ length: f < 2 ? 4 : 1 }, (_, i) => {
					const title = f < 2 ? categories[i] : $familyNames[f];
					const variants: (number | 'cut')[] = Array.from(
						{ length: f < 2 ? 8 : variantCount(f) },
						(_, j) => 8 * i + j
					)
						.sort((a, b) => Number(!!animationDesign(f, b)) - Number(!!animationDesign(f, a)))
						.filter(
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
			(!filters.favorites || settings.animationFavorites.includes(id)) &&
			label.toLocaleLowerCase().includes(query)
		);
	}
	/** @param {Combination} combo Selected composition. @returns {void} Apply exactly the listed patch. */
	function apply(combo: Combination): void {
		effectPreview.value = undefined;
		applyCombination(scope, combo, full);
		if (display.compact) ui.inspectorHint++;
		selected = undefined;
		inspector.open = true;
		ui.variant = -1;
		const family = Object.keys(combo.animations).find((k) => supportsAnimation(scope, +k));
		if (family !== undefined) ui.focused = Number(family);
		else if (combo.camera?.cameraMotion?.length) {
			browseAnimation(-2);
			preferences.cameraIndex = scope.project.content.cameraMotion.length - 1;
		} else if (combo.camera?.environment) {
			browseAnimation(13);
			preferences.environmentTab = true;
		}
	}
	/** @param {string} id Personal composition. @param {string} name Display name. @returns {Promise<void>} */
	async function remove(id: string, name: string): Promise<void> {
		selected = undefined;
		if (!(await ModalManager.confirmModal($LL.common.delete() + ' “' + name + '” ?'))) return;
		settings.animationPresets = settings.animationPresets.filter((p) => p.id !== id);
		settings.animationFavorites = settings.animationFavorites.filter((i) => i !== id);
		await Settings.save();
	}
	$effect(() => {
		void globalState.currentProject;
		ui.inspectorHint = 0;
	});
	$effect(() => {
		void scope;
		void hover;
		void screen;
		void family;
		void full;
		void chosen;
		return () => {
			effectPreview.value = undefined;
		};
	});
	$effect(() => {
		void family;
		void query;
		void filters.favorites;
		if (list) {
			list.scrollTop = 0;
			if (display.compact) {
				list.closest('.library')?.scrollTo(0, 0);
				return;
			}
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
	<LibraryHeader
		{layer}
		animations
		{tab}
		{screen}
		bind:hover={shared.hover}
		onselect={(i) =>
			browseAnimation(
				i === 4 ? -2 : i === 3 ? 13 : i === 0 ? -1 : i === 1 ? timing : (effectFamily ?? 3),
				true
			)}
		showSearch={(tab === 3 && preferences.environmentTab) || tab === 4 || screen || available}
		bind:search={filters.query}
		bind:favorites={filters.favorites}
	/>
	{#if tab === 3}
		<div use:choiceKeys class="scope flex gap-1 mx-2 mt-2 rounded-md p-[3px] bg-primary">
			{#each [false, true] as value}
				<button
					type="button"
					class="flex-1 rounded py-2 font-semibold"
					aria-pressed={preferences.environmentTab === value}
					onclick={() => {
						preferences.environmentTab = value;
					}}>{value ? $labels.environment() : $screenLabels.text()}</button
				>
			{/each}
		</div>
	{:else if tab === 2}
		<div use:choiceKeys class="scope flex gap-1 mx-2 mt-2 rounded-md p-[3px] bg-primary">
			{#each [false, true] as value}
				<button
					type="button"
					class="flex-1 rounded py-2 font-semibold"
					aria-pressed={screen === value}
					onclick={() => {
						preferences.screenMode = value;
					}}>{value ? $screenLabels.screen() : $screenLabels.text()}</button
				>
			{/each}
		</div>
	{/if}
	{#if tab === 3 && preferences.environmentTab}
		<EnvironmentPanel clear={clearFilters} {query} {hover} favorites={filters.favorites} />
	{:else if tab === 4}
		<CameraPanel clear={clearFilters} {layer} {query} {hover} favorites={filters.favorites} />
	{:else if screen}
		<ScreenLibrary clear={clearFilters} {hover} {query} favorites={filters.favorites} />
	{:else if available}
		<div class="contents" inert={!!layerFlags(scope.project.content, layer).locked}>
			{#if family >= 0 && family < 3 && motion && motion.enabled !== false}
				<button type="button" class="text-accent mx-2 mt-2 py-2" onclick={() => browseAnimation(13)}
					>{$labels.cameraPaused()} → {$labels.cameraTab()}</button
				>
			{/if}
			{#if family >= 0 && family < 3}
				<div use:choiceKeys class="timing flex gap-1 mx-2 mt-2">
					{#each [0, 2, 1] as id (id)}
						<button type="button" aria-pressed={family === id} onclick={() => browseAnimation(id)}
							>{$familyNames[id]}</button
						>
					{/each}
				</div>
			{/if}
			{#if family !== 13 && (!display.compact || family === -1)}<p
					class="mx-3 mt-2 text-secondary leading-relaxed"
				>
					{family === -1
						? scope.project.kind === 'recitation' && scope.styles
							? $labels.sceneHint()
							: $labels.mixHint()
						: family === 0
							? $labels.enterHint()
							: family === 1
								? $labels.outHint()
								: family === 2
									? $labels.loopHint()
									: $labels.effectsHint()}
				</p>{/if}
			{#if family === -1}
				<div
					use:choiceKeys
					class="mode mx-3 mt-2 flex gap-1 rounded-md bg-primary p-[3px] text-xs"
					role="group"
					aria-label={$LL.common.apply()}
				>
					{#each [true, false] as look (look)}
						<button
							type="button"
							class="flex-1 rounded px-2 py-2 font-semibold"
							aria-pressed={full === look}
							onclick={() => (preferences.applyAnimationAppearance = look)}
							>{look ? $labels.full() : $labels.only()}</button
						>
					{/each}
				</div>
			{/if}
			{#if family === 13}
				{@const scene = motion}
				{#if display.compact}<TextScope {layer} />{/if}
				<div class="mx-3 mt-2 flex flex-wrap items-center gap-2">
					<strong class="grow"
						>{scene === null
							? $LL.style.mixedValue()
							: scene && scene.enabled !== false
								? animationName(13, scene.variant)
								: $labels.cameraNone()}</strong
					>
					{#if scope.clips.length}<button
							type="button"
							class="text-accent py-2"
							onclick={() => inheritAnimation(scope, 13)}>{$labels.cameraInherit()}</button
						>{/if}
					<button
						type="button"
						class="camera-preview rounded-md bg-primary px-2 py-2"
						aria-pressed={!!effectPreview.value}
						onclick={() => {
							if (effectPreview.value) effectPreview.value = undefined;
							else previewAnimation(scope, 13);
						}}>{effectPreview.value ? $labels.cameraEnd() : $labels.cameraCompare()}</button
					>
				</div>
			{:else if family >= 3 && !query && !filters.favorites}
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
			<div
				class="min-h-0 flex-1 overflow-y-auto p-3"
				inert={family >= 0 && family < 3 && !!motion && motion.enabled !== false}
				bind:this={list}
				use:rememberScroll={filters}
			>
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
										onselect={() => {
											replacements = {};
											selected = item.id;
										}}
									/>
								{/each}
							</div>
						{/if}
					{/each}
					{#if !filtered.length}<EmptySearch filters clear={clearFilters} />{/if}
				{:else}
					{#each groups as group (group.title)}
						{#if family === 13}
							{#if display.compact}<p class="mb-2 text-secondary">{$studio.holdPreview()}</p>{/if}
						{:else}<h4>{group.title}</h4>{/if}
						<div class="cards" class:mixes={family === 13}>
							{#each group.variants as variant (group.family + '-' + variant)}
								<AnimationCard {scope} family={group.family} {variant} {hover} />
							{/each}
						</div>
					{:else}<EmptySearch filters clear={clearFilters} />{/each}
				{/if}
				{#if display.compact && family !== 13 && (family === -1 ? filtered.length : groups.length)}
					<p class="text-center text-xs text-secondary py-2">{$studio.holdPreview()}</p>
				{/if}
				{#if family >= 3 && !query && !filters.favorites && animationGroups[family]}
					<AnimationQuick {scope} category={animationGroups[family].category} />
				{/if}
			</div>
			{#if family === -1 && chosen}
				<dialog
					bind:this={confirmation}
					class:compact={display.compact}
					aria-label={chosen.name}
					oncancel={() => (selected = undefined)}
					class="m-auto w-[min(28rem,92vw)] modal-surface p-5 text-sm"
				>
					<div class="-mx-5 -mt-5">
						<ModalHeader icon="animation" title={chosen.name} close={() => (selected = undefined)}>
							{#snippet actions()}{#if chosen.personal}<button
										type="button"
										title={$LL.common.delete()}
										class="material-icons-outlined"
										onclick={() => chosen && remove(chosen.id, chosen.name)}>delete_outline</button
									>{/if}{/snippet}
						</ModalHeader>
					</div>

					<p class="mt-3 text-secondary overflow-y-auto max-h-48 leading-relaxed">
						{$labels.replace()}
						{#each changes as line}<span class="block mt-1">{line}</span>{/each}
					</p>
					{#if missing.length}
						<p class="text-amber-400 mt-2">{$labels.chooseCameraTracks()}</p>
						{#each missing as id}
							<label class="flex items-center justify-between gap-2 my-2">
								<span class="truncate">{id || $labels.camText()}</span>
								<select
									class="bg-primary min-w-0 max-w-[65%] p-2"
									value={replacements[id] ?? ''}
									onchange={(e) => {
										effectPreview.value = undefined;
										replacements[id] = e.currentTarget.value;
									}}
								>
									<option value="" disabled>—</option>
									<option value="arabic" disabled={layerFlags(content, 'arabic').locked}
										>{$LL.editor.arabic()}</option
									>
									{#each content.projectTranslation.addedTranslationEditions as edition}
										<option value={edition.name} disabled={layerFlags(content, edition.name).locked}
											>{edition.name}</option
										>
									{/each}
									{#if source?.combo.camera?.environment?.pilot !== id}
										{#each getCustomStyleClips(content) as clip}
											{@const key = 'custom:' + clip.id}
											<option value={key} disabled={layerFlags(content, key).locked}
												>{String(
													clip.category?.getStyle('text')?.value || clip.category?.name || clip.id
												)}</option
											>
										{/each}
									{/if}
								</select>
							</label>
						{/each}
					{/if}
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
							disabled={unresolved}
							class:preview={!!effectPreview.value}
							aria-pressed={display.compact ? !!effectPreview.value : undefined}
							onclick={() => {
								if (display.compact && effectPreview.value) effectPreview.value = undefined;
								else if (chosen) previewCombination(scope, chosen.combo, full);
							}}
							onpointerenter={() =>
								!display.compact &&
								hover &&
								chosen &&
								previewCombination(scope, chosen.combo, full)}
							onpointerleave={() => {
								if (!display.compact) effectPreview.value = undefined;
							}}
							onfocus={() =>
								!display.compact &&
								hover &&
								chosen &&
								previewCombination(scope, chosen.combo, full)}
							onblur={() => (effectPreview.value = undefined)}>{$labels.play()}</button
						>
						<button
							type="button"
							class="flex-1 rounded-md bg-accent text-accent p-2"
							disabled={unresolved || !changes.length}
							onclick={() => chosen && apply(chosen.combo)}>{$LL.common.apply()}</button
						>
					</div>
				</dialog>
			{/if}
		</div>
	{:else}<p class="p-3 text-secondary">{$studio.chooseText()}</p>{/if}
</aside>

<style>
	.scope button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 16%, var(--bg-secondary));
	}
	dialog {
		color: var(--text-primary);
	}
	.mode button[aria-pressed='true'],
	.mode button[aria-pressed='true']:hover {
		background: var(--accent-primary);
		color: var(--bg-primary);
	}
	dialog::backdrop {
		backdrop-filter: blur(var(--surface-blur));
		background: rgb(0 0 0 / 55%);
	}
	dialog.compact {
		margin-bottom: calc(12px + env(safe-area-inset-bottom));
		max-height: 55dvh;
	}
	@media (orientation: landscape) {
		dialog.compact {
			width: 50vw;
			margin-block: auto;
			margin-inline-end: calc(12px + env(safe-area-inset-right));
			max-height: 90dvh;
		}
	}
	dialog:not(.compact):has(.preview) {
		opacity: 0.1;
	}
	dialog:has(.preview)::backdrop {
		backdrop-filter: none;
		background: transparent;
	}
	button {
		cursor: pointer;
	}
	.material-icons-outlined {
		font-size: 18px;
	}
	button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	button:not(:disabled, .camera-preview):hover,
	button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	.timing button {
		flex: auto;
		border-radius: 6px;
		min-height: 28px;
		padding: 4px 5px;
		color: var(--text-secondary);
	}
	.timing button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: var(--bg-accent);
		font-weight: 600;
	}
	h4 {
		font-weight: 600;
		margin-bottom: 8px;
	}
	div[inert] .cards {
		opacity: 0.45;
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
