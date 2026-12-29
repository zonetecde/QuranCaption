<script lang="ts">
	import SettingLock from '../styleEditor/SettingLock.svelte';
	import Select from '$lib/components/shared/Select.svelte';
	import EmptySearch from '../EmptySearch.svelte';
	import { rememberScroll } from '../../panelContext.svelte';
	import { libraryPreview } from '../cardPreview';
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
	import {
		animationScope,
		inheritAnimation,
		animationGroups,
		getAnimation,
		animationName,
		animationVariant,
		applyCombination,
		combinationName,
		cumulativeReading,
		orientCombination,
		combinationPatch,
		combinationTargets,
		combinationScreen,
		combinations,
		cameraCombinations,
		supportsVariant,
		supportsAnimation,
		variantCount,
		type Combination
	} from '$lib/editor/styles/animations';
	import {
		animationDesign,
		progressiveReading,
		animationKeys,
		animationList
	} from '$lib/classes/styles/definitions/animations';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';

	import StudioHeading from '../StudioHeading.svelte';

	import { effectGroups } from '$lib/editor/styles/styleEffects';
	import { studioLabels as studio } from '../styleEditor/studioLabels';
	import { effectPreview, previewCombination } from '../styleEditor/effectPreview.svelte';
	import { animationLabels as labels, familyNames } from './animationLabels';
	import {
		animationFilters,
		favoriteRank,
		focusLibraryItem,
		browseAnimation,
		screenLabels
	} from './animationUi.svelte';
	import EnvironmentPanel from './EnvironmentPanel.svelte';
	import CameraPanel from './CameraPanel.svelte';
	import ScreenLibrary from './ScreenLibrary.svelte';

	import AnimationCard from './AnimationCard.svelte';
	import { getWordByWordHintTarget } from '../styleEditor/styleDependencies';

	let {
		layer,
		hasResults,
		hasChoice,
		name
	}: { layer: string; hasResults: boolean; hasChoice: boolean; name?: string } = $props();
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
	const hover = $derived(libraryPreview().hover);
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
	}
	const query = $derived(filters.query.trim().toLocaleLowerCase());
	const rtl = $derived(
		(scope.layer === 'arabic' && scope.project.kind === 'recitation') ||
			!!scope.styles?.getEffectiveValue('text-direction', scope.clips[0])
	);
	const mixes = $derived([
		...(supportsAnimation(scope, 11) && supportsVariant(scope, 11, 1)
			? [
					{
						id: 'cumulative-reading',
						name: animationName(11, 1),
						combo: cumulativeReading,
						variant: 1,
						thumbnail: undefined
					}
				]
			: []),
		...combinations.map((combo, variant) => ({
			id: 'scene-' + variant,
			name: combinationName(variant),
			combo: orientCombination(combo, (scope.styles && scope.project.kind === 'recitation') || rtl),
			variant,
			thumbnail: undefined
		})),
		...Object.entries(cameraCombinations).map(([k, combo], variant) => ({
			id: 'camera-' + k,
			name: $labels[k as keyof typeof cameraCombinations](),
			combo,
			variant,
			thumbnail: undefined
		}))
	]);
	const filtered = $derived(
		mixes
			.toSorted(
				(a, b) =>
					Number(b.id === 'cumulative-reading') - Number(a.id === 'cumulative-reading') ||
					favoriteRank(a.id) - favoriteRank(b.id)
			)
			.filter(
				(item) =>
					item.name.toLocaleLowerCase().includes(query) &&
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
				((chosen?.combo.translation || chosen?.combo === cumulativeReading) &&
				scope.styles &&
				scope.project.kind === 'recitation'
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
		const families = family >= 3 && family <= 11 && query ? effects : [family];
		return families
			.flatMap((f) =>
				Array.from({ length: f < 2 ? 4 : 1 }, (_, i) => {
					const title = f < 2 ? categories[i] : $familyNames[f];
					const variants = Array.from({ length: f < 2 ? 8 : variantCount(f) }, (_, j) => 8 * i + j)
						.sort(
							(a, b) =>
								Number(!!animationDesign(f, b)) - Number(!!animationDesign(f, a)) ||
								(f === 11
									? (a === progressiveReading.variant ? 1.5 : a) -
										(b === progressiveReading.variant ? 1.5 : b)
									: 0)
						)
						.filter(
							(v) =>
								supportsVariant(scope, f, v) &&
								(title + ' ' + animationName(f, v)).toLocaleLowerCase().includes(query)
						);
					return { family: f, title, variants };
				})
			)
			.filter((g) => g.variants.length);
	});

	/** @param {Combination} combo Selected composition. @returns {void} Apply exactly the listed patch. */
	function apply(combo: Combination): void {
		effectPreview.value = undefined;
		applyCombination(scope, combo, full);
		focusLibraryItem(scope.project);
		selected = undefined;
		const family = Object.keys(combo.animations).find((k) => supportsAnimation(scope, +k));
		if (family !== undefined) browseAnimation(Number(family), false, 'text');
		else if (combo.camera?.cameraMotion?.length) {
			browseAnimation(-2);
			preferences.cameraIndex = scope.project.content.cameraMotion.length - 1;
		} else if (combo.camera?.environment) {
			browseAnimation(13, false, 'environment');
		}
	}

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
	const variants = $derived(
		groups
			.flatMap((g) =>
				g.variants.map((variant) => ({ family: g.family, variant, id: g.family + '-' + variant }))
			)
			.sort((a, b) => favoriteRank(a.id) - favoriteRank(b.id))
	);
	const total = $derived(family === -1 ? filtered.length : variants.length);
	const currentName = $derived.by(() => {
		if (!hasChoice) return;
		if (screen) {
			const effect = content.screenEffects[preferences.screenId];
			return effect && $screenLabels[effect.kind]();
		}
		if (tab === 4) {
			const motion = content.cameraMotion[preferences.cameraIndex] ?? content.cameraMotion[0];
			return motion && $labels[motion.kind]();
		}
		if (tab === 3 && preferences.environmentTab) return $labels[content.environment.kind]();
		return name;
	});
	const heading = $derived(
		screen
			? $studio.screenEffects()
			: tab === 4
				? $labels.cameraMotion()
				: tab === 3 && preferences.environmentTab
					? $labels.environment()
					: family === -1
						? $studio.animationModels()
						: family === 13
							? $studio.scenes()
							: $familyNames[family]
	);
</script>

<svelte:window onblur={() => (effectPreview.value = undefined)} />
<aside
	class="library flex flex-col h-full min-h-0 overflow-hidden bg-secondary text-primary text-xs"
>
	<div class="mx-(--studio-pad)">
		<StudioHeading
			title={heading}
			name={currentName}
			layer={screen || tab === 4 || (tab === 3 && preferences.environmentTab) ? undefined : layer}
			multiple={screen || tab === 4 || (family >= 2 && family !== 13)}
			back={hasChoice ? () => focusLibraryItem(scope.project) : undefined}
		/>
	</div>
	{#if tab === 3 && preferences.environmentTab}
		<EnvironmentPanel clear={clearFilters} {query} />
	{:else if tab === 4}
		<CameraPanel clear={clearFilters} {layer} {query} />
	{:else if screen}
		<ScreenLibrary clear={clearFilters} {query} />
	{:else if available}
		<div class="contents" inert={!!layerFlags(scope.project.content, layer).locked}>
			{#if ((family >= 0 && family < 3) || family === 12) && motion && motion.enabled !== false}
				<SettingLock source={{ family: 13, name: $labels.cameraTab() }} />
			{/if}
			{#if family === -1 || (family < 3 && !display.compact)}<p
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
								: $labels.loopHint()}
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
			{#if family >= 0 && scope.clips.length}
				<button
					type="button"
					class="text-accent px-(--studio-pad) py-2 self-start"
					onclick={() => inheritAnimation(scope, family)}>{$labels.inherit()}</button
				>
			{/if}
			<div
				class="min-h-0 flex-1 px-(--studio-pad) pb-3"
				class:pt-3={family === -1}
				inert={((family >= 0 && family < 3) || family === 12) &&
					!!motion &&
					motion.enabled !== false}
				bind:this={list}
				use:rememberScroll={filters}
			>
				{#if family === -1}
					<div class="cards mixes">
						{#each filtered as item (item.id)}
							<AnimationCard
								{scope}
								family={-1}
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

					{#if !filtered.length && !hasResults}<EmptySearch filters clear={clearFilters} />{/if}
				{:else if groups.length || !hasResults}
					<div class="studio-presets">
						<strong>{total} {$studio.models()}</strong>{#if !display.compact && hover}<span
								class="font-normal text-secondary">{$studio.hoverPreview()}</span
							>{/if}
					</div>
					{#if !groups.length}
						<EmptySearch filters clear={clearFilters} />
					{:else}
						{#if family === 13 && display.compact}<p class="mb-2 text-secondary">
								{$studio.holdPreview()}
							</p>{/if}
						<div class="cards">
							{#each variants as item (item.id)}
								<AnimationCard {scope} family={item.family} variant={item.variant} />
							{/each}
						</div>
						{#if !query && (hasChoice || scope.clips.length > 0)}
							<div class="clear-family"><AnimationCard {scope} {family} variant="cut" /></div>
						{/if}
					{/if}
				{/if}
				{#if display.compact && family !== 13 && (family === -1 ? filtered.length : groups.length)}
					<p class="text-center text-xs text-secondary py-2">{$studio.holdPreview()}</p>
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
						<ModalHeader
							icon="animation"
							title={chosen.name}
							close={() => (selected = undefined)}
						/>
					</div>

					<p class="mt-3 text-secondary overflow-y-auto max-h-48 leading-relaxed">
						{$labels.replace()}
						{#each changes as line, i (i)}<span class="block mt-1">{line}</span>{/each}
					</p>
					{#if missing.length}
						<p class="text-amber-400 mt-2">{$labels.chooseCameraTracks()}</p>
						{#each missing as id (id)}
							<label class="flex items-center justify-between gap-2 my-2">
								<span class="truncate">{id || $labels.camText()}</span>
								<Select
									class="max-w-[65%]"
									value={replacements[id] ?? ''}
									placeholder="—"
									options={[
										{
											value: 'arabic',
											label: $LL.editor.arabic(),
											disabled: layerFlags(content, 'arabic').locked
										},
										...content.projectTranslation.addedTranslationEditions.map(({ name }) => ({
											value: name,
											label: name,
											disabled: layerFlags(content, name).locked
										})),
										...(source?.combo.camera?.environment?.pilot === id
											? []
											: getCustomStyleClips(content).map((clip) => ({
													value: 'custom:' + clip.id,
													label: String(
														clip.category?.getStyle('text')?.value || clip.category?.name || clip.id
													),
													disabled: layerFlags(content, 'custom:' + clip.id).locked
												})))
									]}
									onChange={(value) => {
										effectPreview.value = undefined;
										replacements[id] = value;
									}}
								/>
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
	.clear-family :global(.sample) {
		margin-top: 10px;
		display: flex;
		align-items: center;
		background: transparent;
		border: 0;
	}
	.clear-family :global(.strip) {
		width: 24px;
		aspect-ratio: 1;
		background: transparent;
		font-size: 16px;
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
	button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	button:not(:disabled):hover,
	button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	div[inert] .cards {
		opacity: 0.45;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 10px 8px;
		margin-bottom: 16px;
	}
	.cards.mixes {
		grid-template-columns: repeat(auto-fill, minmax(min(103px, 100%), 1fr));
	}
</style>
