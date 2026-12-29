<script lang="ts">
	import SettingLock from '../styleEditor/SettingLock.svelte';
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import InspectorSearch from '../InspectorSearch.svelte';
	import { display } from '$lib/runes/display.svelte';
	import InspectorHeading from '../../InspectorHeading.svelte';
	import WordAppearance from '../styleEditor/WordAppearance.svelte';
	import { tick, type Snippet } from 'svelte';
	import { effectPreview, previewAnimation } from '../styleEditor/effectPreview.svelte';
	import { effectResults } from '../styleEditor/styleDependencies';
	import type { StyleName } from '$lib/classes/styles';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import AnimationTimeline from './AnimationTimeline.svelte';
	import StudioSelection from '../StudioSelection.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { thumbnailSource } from '../styleEditor/effectThumbnail';

	import { animationDesign, isMadd } from '$lib/classes/styles/definitions/animations';
	import {
		animationScope,
		animationGroups,
		animationFields,
		updateAnimation,
		defaultAnimation,
		inheritAnimation
	} from '$lib/editor/styles/animations';
	import { property, effectDisabled } from '$lib/editor/styles/styleEffects';
	import EffectControls from '../styleEditor/EffectControls.svelte';
	import StyleControl from '../styleEditor/Style.svelte';

	import { studioLabels as studio } from '../styleEditor/studioLabels';
	import CameraControls from './CameraControls.svelte';
	import AnimationControls from './AnimationControls.svelte';

	import {
		animationUi as ui,
		animationFilters,
		browseAnimation,
		studioSlots,
		preferredAnimation,
		studioFamily
	} from './animationUi.svelte';
	import { animationLabels as labels, familyNames, fieldLabel } from './animationLabels';

	let {
		layer,
		children
	}: { layer: string; children: Snippet<[boolean, boolean, boolean, string | undefined]> } =
		$props();
	const scope = $derived(animationScope(globalState.currentProject!, layer));
	const family = $derived(studioFamily(scope.project));
	const slots = $derived(family < -1 ? [] : studioSlots(scope, $LL));
	const siblings = $derived(slots.filter((s) => s.family === family));
	const selected = $derived(preferredAnimation(siblings));

	/** @param {typeof siblings[number]} slot Applied animation to inspect. @returns {void} Restore both selection keys even when the panel was reopened. */
	function selectSibling(slot: (typeof siblings)[number]): void {
		ui.focused = slot.family;
		ui.variant = slot.animation?.variant ?? -1;
	}

	const filters = $derived(animationFilters(scope.project));
	const hasChoice = $derived(
		family === -4
			? Object.keys(scope.project.content.screenEffects).length > 0
			: family === -3
				? scope.project.content.environment.kind !== 'staticScene' ||
					(scope.project.content.environment.mode === 2 && filters.gallery === false)
				: family === -2
					? scope.project.content.cameraMotion.length > 0
					: !!selected?.animation && !selected.cut
	);
	const familyId = $derived(selected?.id);

	const memory = $derived(panelContext(scope.project, 'animation-inspector'));

	let panel = $state<HTMLDivElement>();
	let focus = $state<StyleName>();
	type Result = {
		family: number;
		variant: number;
		name: string;
		field?: string;
		property?: StyleName;
	};
	const results = $derived.by(() => {
		const q = filters.query.trim().toLocaleLowerCase();
		const found: Result[] = [];
		if (!q || !slots.length) return found;
		const effects = effectResults(scope, q, $LL);
		const options: Partial<Record<keyof ReturnType<typeof animationFields>, string[]>> = {
			easing: [
				$labels.linear(),
				$labels.easeIn(),
				$labels.easeOut(),
				$labels.easeInOut(),
				$labels.bezier()
			],
			maddEnd: [$labels.maddKeep(), $labels.maddShrink(), $labels.maddNext()],
			unit: [$labels.block(), $labels.line(), $labels.words()],
			sync: [
				$labels.fixed(),
				$labels.clip(),
				...(scope.styles ? [$labels.word()] : []),
				...(scope.styles && scope.project.kind === 'recitation' ? [$labels.ayah()] : [])
			],
			direction: [$labels.textDirection(), $labels.ltr(), $labels.rtl()]
		};
		const choices: Result[] = [];
		for (const { family, name, animation, cut, paused } of slots) {
			const variant = animation?.variant ?? -1;
			if (($familyNames[family] + ' ' + name).toLocaleLowerCase().includes(q))
				found.push({ family, variant, name });
			if (animation && !cut && family !== 13 && !paused) {
				const fields = animationFields(scope, family, animation);
				for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
					if (!fields[key]) continue;
					const label = $labels[fieldLabel(family, animation, key)]();
					if (label.toLocaleLowerCase().includes(q))
						found.push({ family, variant, name: label, field: key });
					else {
						const option = options[key]?.find((text) => text.toLocaleLowerCase().includes(q));
						if (option) choices.push({ family, variant, name: label + ' ' + option, field: key });
					}
				}
			}
			const design = animationDesign(family, variant);
			if (design) {
				for (const key of Object.keys(design) as (keyof typeof design)[]) {
					const name = $labels[`design${key}`]();
					if (name.toLocaleLowerCase().includes(q))
						found.push({ family, variant, name, field: 'design' + key });
				}
				continue;
			}
			for (const hit of effects)
				if (hit.group === animationGroups[family])
					found.push({ family, variant, name: hit.name, property: hit.key });
		}
		return [...found, ...choices];
	});
	$effect(() => {
		void familyId;
		if (panel) panel.scrollTop = 0;
		focus = undefined;
	});
	/** @param {Result} result Inspector search hit. @returns {Promise<void>} Reveal without editing the effect or its dependencies. */
	async function reveal(result: Result): Promise<void> {
		filters.query = '';
		browseAnimation(result.family);
		ui.variant = result.variant;
		await tick();
		focus = result.property;
		await tick();
		if (!panel) return;
		const target = result.property
			? panel.querySelector<HTMLElement>('[data-effect-property="' + result.property + '"]')
			: panel.querySelector<HTMLElement>('[data-field="' + result.field + '"]');
		if (!target) {
			panel.scrollTop = 0;
			return;
		}
		for (let node = target.parentElement; node && node !== panel; node = node.parentElement)
			if (node instanceof HTMLDetailsElement) node.open = true;
		target.scrollIntoView({ block: 'nearest', container: 'nearest' } as ScrollIntoViewOptions);
		target.animate(
			[
				{ background: 'var(--bg-accent)', outline: '1px solid var(--accent-primary)' },
				{ background: 'transparent', outline: '1px solid transparent' }
			],
			2000
		);
	}
	const editing = $derived(hasChoice && !filters.gallery && !filters.query.trim());
	$effect(() => {
		void family;
		void editing;
		return () => {
			effectPreview.value = undefined;
		};
	});

	/** @returns {void} Reveal the first matching setting from either search bar. */
	export function openFirst(): void {
		if (results.length) void reveal(results[0]);
	}

	let inspectorElement = $state<HTMLElement>();
	$effect(() => {
		void family;
		void editing;
		void layer;
		void familyId;
		inspectorElement?.closest('.motion-detail')?.scrollTo(0, 0);
	});
</script>

<aside
	bind:this={inspectorElement}
	class="inspector flex flex-col bg-secondary text-primary text-[13px]"
>
	{#if !display.compact}
		<div class="studio-search">
			<InspectorSearch
				library
				bind:query={filters.query}
				label={$labels.search()}
				onkeydown={(e) => {
					if (e.key === 'Enter') openFirst();
				}}
			/>
		</div>
	{/if}
	{#if results.length}
		<div class="overflow-y-auto px-2">
			{#each results as result (result)}
				<button
					type="button"
					class="flex w-full items-center gap-2 rounded-md p-2 text-start hover:bg-[var(--bg-accent)]"
					onclick={() => reveal(result)}
				>
					<span class="text-secondary">{$familyNames[result.family]}</span>{result.name}</button
				>
			{/each}
		</div>
	{/if}
	{@render children(!!results.length, editing, hasChoice, selected?.name)}
	{#if editing && selected}
		{@const { family, animation, local, cut, name } = selected}
		<div
			class="flex-1 min-h-0 overflow-y-auto overflow-x-hidden"
			bind:this={panel}
			use:rememberScroll={memory}
			data-slot={family}
			data-variant={animation?.variant}
			onwheel={(e) => {
				const input = e.target;
				if (
					!(input instanceof HTMLInputElement) ||
					input.type !== 'number' ||
					input.disabled ||
					input.readOnly ||
					input.step === 'any' ||
					!e.deltaY ||
					e.ctrlKey
				)
					return;
				e.preventDefault();
				const previous = input.value;
				if (e.deltaY < 0) input.stepUp();
				else input.stepDown();
				if (previous === input.value) return;
				input.dispatchEvent(new Event('input', { bubbles: true }));
				input.dispatchEvent(new Event('change', { bubbles: true }));
			}}
		>
			<div class="px-(--studio-pad)">
				{#if animation}
					<StudioSelection
						title={family === 13 ? $studio.scenes() : $familyNames[family]}
						{layer}
						{name}
						id={selected.id}
						src={thumbnailSource(scope.layer, '/styles/animations/' + selected.id)}
						strip
						scene={family === 13 ? animation.variant : undefined}
						multiple={family >= 2 && family !== 13}
						open={() => (filters.gallery = true)}
						index={siblings.indexOf(selected)}
						count={siblings.length}
						next={() => selectSibling(siblings[(siblings.indexOf(selected) + 1) % siblings.length])}
						muted={selected.paused || animation.enabled === false}
						locked={selected.paused}
						toggle={() =>
							updateAnimation(scope, family, {
								...animation,
								enabled: animation.enabled === false
							})}
					>
						{#snippet actions()}
							{#each siblings as slot (slot.id)}
								{#if slot !== selected}<Item onclick={() => selectSibling(slot)}>{slot.name}</Item
									>{/if}
							{/each}
							{#if family === 13}<Item
									onclick={() => {
										if (effectPreview.value) effectPreview.value = undefined;
										else previewAnimation(scope, 13);
									}}>{effectPreview.value ? $labels.cameraEnd() : $labels.cameraCompare()}</Item
								>{:else}<Item
									onclick={() =>
										updateAnimation(scope, family, defaultAnimation(family, animation.variant))}
									>{$LL.common.reset()}</Item
								>{/if}
							<Item onclick={() => updateAnimation(scope, family, undefined, animation.variant)}
								>{$LL.common.remove()}</Item
							>
						{/snippet}
					</StudioSelection>
					<AnimationTimeline {scope} {slots} selected={selected.id} inline />
				{/if}
				{#if local}<button
						class="mb-2 text-accent"
						type="button"
						onclick={() => inheritAnimation(scope, family)}>{$labels.inherit()}</button
					>{/if}
				{#key selected.id}
					{#if family === 13}
						<CameraControls {scope} />
					{:else if selected.paused}
						<SettingLock source={{ family: 13, name: $labels.cameraTab() }} />
					{:else if animation && !cut}<AnimationControls {scope} {family} {animation} />{/if}
					{#if animation && !animationDesign(family, animation.variant)}
						{#if family === 11 && !isMadd(family, animation.variant)}
							<details open class="border-t border-color">
								<InspectorHeading title={$studio.appearance()} />
								<WordAppearance
									variant={animation.variant}
									look={animation.appearance}
									{scope}
									change={(patch) =>
										updateAnimation(scope, family, {
											...animation,
											appearance: { ...animation.appearance, ...patch }
										})}
								/>
							</details>
						{:else if family !== 11 && animationGroups[family]}
							{@const group = animationGroups[family]}
							{@const toggle = property(scope, group.toggle)}
							{#if toggle}
								{@const disabled = effectDisabled(scope, group)}
								<details open class="border-t border-color relative">
									<InspectorHeading title={$studio.appearance()} />
									<div class="absolute end-0 top-1" data-effect-property={group.toggle}>
										<StyleControl
											style={toggle}
											target={scope.styles?.target}
											headerControl
											disabled={false}
											applyValueSimple={(v) => (toggle.value = v)}
										/>
									</div>
									{#if !disabled || focus}<EffectControls {scope} {group} {disabled} {focus} />{/if}
								</details>
							{/if}{/if}{/if}
				{/key}
			</div>
		</div>
	{/if}
</aside>

<style>
	.inspector [data-slot='13'] {
		scrollbar-width: thin;
	}
	.inspector [data-slot='13']::-webkit-scrollbar {
		display: block;
	}
	.inspector :global(.scope button) {
		min-height: 24px;
		color: var(--text-secondary);
		font-variant-numeric: tabular-nums;
		@media (width<64rem) {
			min-height: 34px;
		}
	}
	.inspector :global(.scope button[aria-pressed='true']) {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
	}
	button {
		cursor: pointer;
	}
	button:not(:disabled):hover {
		color: var(--accent-primary);
	}
	button:disabled {
		opacity: 0.4;
		cursor: default;
	}
</style>
