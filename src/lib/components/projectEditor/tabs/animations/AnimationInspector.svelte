<script lang="ts">
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import InspectorSearch from '../InspectorSearch.svelte';
	import EmptySearch from '../EmptySearch.svelte';
	import InspectorHeading from '../../InspectorHeading.svelte';
	import WordAppearance from '../styleEditor/WordAppearance.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { tick } from 'svelte';
	import { effectResults } from '../styleEditor/styleDependencies';
	import type { StyleName } from '$lib/classes/styles';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';

	import {
		animationDesign,
		animationKeys,
		animationList
	} from '$lib/classes/styles/definitions/animations';
	import {
		animationScope,
		animationGroups,
		animationFields,
		animationName,
		animationVariant,
		updateAnimation,
		combinationPatch,
		defaultAnimation,
		getAnimation,
		inheritAnimation,
		saveCombination,
		supportsAnimation
	} from '$lib/editor/styles/animations';
	import { property, effectTargets, effectDisabled } from '$lib/editor/styles/styleEffects';
	import EffectControls from '../styleEditor/EffectControls.svelte';
	import StyleControl from '../styleEditor/Style.svelte';
	import TextScope from '../videoEditor/TextScope.svelte';
	import StyleTarget from '../styleEditor/StyleTarget.svelte';
	import { renderThumbnails } from '../styleEditor/effectThumbnail';
	import { studioLabels as studio } from '../styleEditor/studioLabels';
	import CameraControls from './CameraControls.svelte';
	import AnimationControls from './AnimationControls.svelte';
	import AnimationTimeline from './AnimationTimeline.svelte';
	import { animationUi as ui, browseAnimation } from './animationUi.svelte';
	import { animationLabels as labels, familyNames, fieldLabel } from './animationLabels';

	let { layer }: { layer: string } = $props();
	const scope = $derived(animationScope(globalState.currentProject!, layer));
	const tab = $derived(globalState.getStylesState.animationTab);
	const emptyLabel = $derived(
		{
			presets: $labels.empty,
			timing: $labels.emptyAnimation,
			animation: $labels.emptyEffect,
			cameraMotion: $labels.emptyCamera,
			camera: $labels.emptyCamera
		}[tab]
	);
	const slots = $derived(
		[0, 2, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
			.filter((f) => supportsAnimation(scope, f))
			.map((family) => ({
				family,
				animation: getAnimation(scope, family),
				local:
					scope.clips.length > 0 &&
					effectTargets(scope).some((target) =>
						target.styles?.hasOverrideForAny(target.clips, animationKeys[family])
					)
			}))
			.filter((s) => s.animation !== undefined || s.local)
			.flatMap((slot) =>
				slot.animation
					? animationList(slot.animation).map((animation) => ({ ...slot, animation }))
					: [slot]
			)
			.map((slot) => {
				const { family, animation } = slot;
				const variant = animation && animationVariant(family, animation);
				return {
					...slot,
					id: family + '-' + variant,
					cut: variant === 'cut',
					name:
						variant != null
							? animationName(family, variant)
							: animation === null
								? $LL.style.mixedValue()
								: $LL.common.none()
				};
			})
	);
	const camera = $derived(getAnimation(scope, 13));
	const selected = $derived(
		slots.find((s) => s.family === ui.focused && s.animation?.variant === ui.variant) ??
			slots.find((s) => s.family === ui.focused) ??
			slots[0]
	);
	const settings = $derived(globalState.settings!);
	let show = $state(true);
	const familyId = $derived(selected?.id);
	let saving = $state(false);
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
		const q = memory.query.trim().toLocaleLowerCase();
		const found: Result[] = [];
		if (!q) return found;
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
		for (const { family, name, animation, cut } of slots) {
			const variant = animation?.variant ?? -1;
			if (($familyNames[family] + ' ' + name).toLocaleLowerCase().includes(q))
				found.push({ family, variant, name });
			if (animation && !cut && family !== 13) {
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
		memory.query = '';
		ui.focused = result.family;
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
	/** @returns {Promise<void>} Save the current uniform slots and their native strip to preferences. */
	async function save(): Promise<void> {
		const owner = scope;
		const name = (await ModalManager.inputModal($LL.style.presetName(), '', 56))?.trim();
		if (!name || scope !== owner) return;
		const preset = saveCombination(scope, name);
		if (!preset) return;
		saving = true;
		try {
			preset.thumbnail = await renderThumbnails(
				combinationPatch(scope, preset, true),
				Array.from({ length: 20 }, (_, i) => 50 * i)
			);
			settings.animationPresets.push(preset);
			await Settings.save();
			if (globalState.currentProject === owner.project) browseAnimation(-1);
		} finally {
			saving = false;
		}
	}
</script>

<aside class="inspector flex h-full flex-col overflow-hidden bg-secondary text-primary text-xs">
	<header
		class="flex items-center gap-2 text-sm {display.compact
			? 'p-2'
			: 'px-2.5 py-[5px] border-b border-color'}"
	>
		<StyleTarget {layer} />
	</header>
	{#if !display.compact || selected?.family === 13 || scope.peers?.length}<TextScope {layer} />{/if}

	<div
		class="border-b border-color bg-[var(--bg-primary)]/45 {display.compact
			? 'px-3 pb-3'
			: 'px-3.5 py-1.5'}"
	>
		<InspectorSearch
			bind:query={memory.query}
			label={$labels.search()}
			onkeydown={(e) => {
				if (e.key === 'Enter' && results.length) void reveal(results[0]);
			}}
		/>
	</div>
	{#if memory.query.trim()}
		<div class="overflow-y-auto" class:px-2={results.length > 0}>
			{#each results as result (result)}
				<button
					type="button"
					class="flex w-full items-center gap-2 rounded-md p-2 text-start hover:bg-[var(--bg-accent)]"
					onclick={() => reveal(result)}
				>
					<span class="text-secondary">{$familyNames[result.family]}</span>{result.name}</button
				>
			{:else}
				<EmptySearch message={$labels.noMatches()} clear={() => (memory.query = '')} />
			{/each}
		</div>
	{:else if selected}
		<AnimationTimeline bind:show {scope} {slots} selected={selected.id}>
			{#snippet saveButton()}<button
					type="button"
					class="material-icons-outlined"
					disabled={saving ||
						!slots.some((s) => s.animation) ||
						slots.some((s) => s.animation === null)}
					title={$LL.style.savePreset()}
					onclick={save}>{saving ? 'hourglass_top' : 'bookmark_add'}</button
				>{/snippet}
		</AnimationTimeline>
		{@const { family, animation, local, cut, name } = selected}
		<div
			class="flex-1 min-h-0 overflow-y-auto overflow-x-hidden border-t border-color"
			bind:this={panel}
			use:rememberScroll={memory}
			data-slot={family}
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
			<div class="flex items-center gap-1 px-2 py-2">
				<span
					class="rounded-md bg-primary text-accent px-1.5 py-1 max-w-[32%] truncate"
					title={$familyNames[family]}>{$familyNames[family]}</span
				>
				<strong class="flex-1 min-w-0 break-words px-1">{name}</strong>
				{#if animation && !cut && family !== 13}<button
						type="button"
						class="material-icons-outlined"
						title={$LL.common.reset()}
						onclick={() =>
							updateAnimation(scope, family, defaultAnimation(family, animation.variant))}
						>restart_alt</button
					>{/if}
				<button
					type="button"
					class="material-icons-outlined"
					title={$studio.seeEffects()}
					onclick={() => browseAnimation(family)}>grid_view</button
				>
				{#if animation !== undefined}<button
						type="button"
						class="material-icons-outlined"
						title={$LL.common.remove()}
						onclick={() => updateAnimation(scope, family, undefined, animation?.variant)}
						>delete_outline</button
					>{/if}
			</div>
			<div class="px-3 pb-3">
				{#if local}<button
						class="mb-2 text-accent"
						type="button"
						onclick={() => inheritAnimation(scope, family)}>{$labels.inherit()}</button
					>{/if}
				{#key selected.id}
					{#if family === 13}
						<CameraControls {scope} />
					{:else if (family < 3 || family === 12) && camera && camera.enabled !== false}
						<button class="py-2 text-accent" type="button" onclick={() => browseAnimation(13)}
							>{$labels.cameraPaused()} → {$labels.cameraTab()}</button
						>
					{:else if animation && !cut}<AnimationControls {scope} {family} {animation} />{/if}
					{#if animation && !animationDesign(family, animation.variant)}
						{#if family === 11 && animation.variant !== 20}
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
	{:else}
		<div class="p-5 text-secondary text-center">
			<span class="material-icons-outlined text-3xl! mb-2">animation</span>
			<p>
				{supportsAnimation(scope, tab === 'camera' ? 13 : 0) ? emptyLabel() : $studio.chooseText()}
			</p>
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
	.material-icons-outlined {
		font-size: 17px;
	}
	button.material-icons-outlined {
		padding: 4px;
	}
</style>
