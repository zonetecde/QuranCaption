<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';

	import { animationKeys } from '$lib/classes/styles/definitions/animations';
	import {
		animationScope,
		animationGroups,
		animationName,
		animationVariant,
		applyAnimation,
		combinationPatch,
		defaultAnimation,
		getAnimation,
		inheritAnimation,
		saveCombination,
		supportsAnimation
	} from '$lib/editor/styles/animations';
	import { property, effectDisabled } from '$lib/editor/styles/styleEffects';
	import EffectControls from '../styleEditor/EffectControls.svelte';
	import StyleControl from '../styleEditor/Style.svelte';
	import TextScope from '../videoEditor/TextScope.svelte';
	import StyleTarget from '../styleEditor/StyleTarget.svelte';
	import { renderThumbnails } from '../styleEditor/effectThumbnail';
	import { studioLabels as studio } from '../styleEditor/studioLabels';
	import AnimationControls from './AnimationControls.svelte';
	import AnimationTimeline from './AnimationTimeline.svelte';
	import { animationUi as ui, browseAnimation } from './animationUi.svelte';
	import { animationLabels as labels, familyNames } from './animationLabels';

	let { layer }: { layer: string } = $props();
	const scope = $derived(animationScope(globalState.currentProject!, layer));
	const slots = $derived(
		[0, 2, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11]
			.filter((f) => supportsAnimation(scope, f))
			.map((family) => ({
				family,
				animation: getAnimation(scope, family),
				local:
					scope.clips.length > 0 &&
					!!scope.styles?.hasOverrideForAny(scope.clips, animationKeys[family])
			}))
			.filter((s) => s.animation !== undefined || s.local)
	);
	const timedSlots = $derived(
		slots.filter(
			({ family, animation }) => animation && animationVariant(family, animation) !== 'cut'
		)
	);
	const settings = $derived(globalState.settings!);
	let saving = $state(false);
	let list = $state<HTMLDivElement>();
	$effect(() => {
		const current = ui.focused;
		if (current >= 0)
			list
				?.querySelector('[data-slot="' + current + '"]')
				?.scrollIntoView({ block: 'nearest', container: 'nearest' } as ScrollIntoViewOptions);
	});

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

<aside
	class="inspector flex h-full flex-col overflow-hidden rounded-lg border border-color bg-secondary text-primary text-xs"
>
	<header class="flex items-center px-2 py-1 gap-2">
		<StyleTarget {layer} />
		<button
			type="button"
			class="material-icons-outlined"
			title={shortcutTitle(
				$LL.common.close(),
				settings.shortcuts.EDITING.TOGGLE_STYLE_INSPECTOR.keys
			)}
			onclick={() => (inspector.open = false)}>close</button
		>
	</header>
	<TextScope {layer} />
	<div class="flex items-center px-3 py-2 gap-2 border-y border-color">
		<strong class="flex-1"
			>{$labels.active()} · {timedSlots.filter((s) => s.animation?.enabled !== false)
				.length}</strong
		>
		<button
			type="button"
			class="material-icons-outlined"
			disabled={saving ||
				!slots.some((s) => s.animation) ||
				slots.some((s) => s.animation === null)}
			title={$LL.style.savePreset()}
			onclick={save}>{saving ? 'hourglass_top' : 'bookmark_add'}</button
		>
	</div>
	<div class="flex-1 min-h-0 overflow-y-auto" bind:this={list}>
		{#if timedSlots.length}
			<AnimationTimeline {scope} slots={timedSlots} />
		{/if}
		{#each slots as { family, animation, local } (family)}
			{@const cut = animation && animationVariant(family, animation) === 'cut'}
			{@const expandable = !cut || local}
			{@const disabled = animation?.enabled === false}
			<section data-slot={family} class="border-t border-color px-3 py-2">
				<div class="flex items-center gap-1">
					<button
						type="button"
						class="flex items-center min-w-0 flex-1 text-start"
						aria-expanded={expandable ? ui.focused === family : undefined}
						onclick={() =>
							expandable
								? (ui.focused = ui.focused === family ? -1 : family)
								: browseAnimation(family)}
					>
						<span class="material-icons-outlined"
							>{!expandable
								? 'close'
								: ui.focused === family
									? 'expand_more'
									: 'chevron_right'}</span
						>
						<span class="min-w-0">
							<strong class:text-accent={local}>{$familyNames[family]}</strong>
							{#if cut}
								<span class="block text-secondary">{animationName(family, 'cut')}</span>
							{:else if animation}
								<span class="block text-secondary break-words"
									>{animationName(family, animation.variant)} · {disabled
										? $labels.disabled()
										: animation.sync === 'fixed' || (!animation.sync && family < 2)
											? (animation.duration ?? 500) + ' ' + $LL.common.ms().toLocaleLowerCase()
											: animation.repeat === 0
												? '∞'
												: (animation.repeat ?? 1) > 1
													? animation.repeat + '×'
													: $labels[animation.sync ?? 'clip']()}</span
								>
							{:else}<span class="block text-secondary"
									>{animation === null ? $LL.style.mixedValue() : $LL.common.none()}</span
								>{/if}
						</span>
					</button>
					{#if animation && !cut}
						<button
							type="button"
							class="material-icons-outlined"
							title={disabled ? $labels.enabled() : $labels.disabled()}
							aria-pressed={!disabled}
							onclick={() => applyAnimation(scope, family, { ...animation, enabled: disabled })}
							>{disabled ? 'visibility_off' : 'visibility'}</button
						>
					{/if}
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
							onclick={() => applyAnimation(scope, family)}>delete_outline</button
						>{/if}
				</div>
				{#if ui.focused === family && expandable}
					<div class="flex items-center justify-between my-2 gap-2 text-accent">
						{#if animation && !cut}<button
								type="button"
								onclick={() =>
									applyAnimation(scope, family, defaultAnimation(family, animation.variant))}
								>{$LL.common.reset()}</button
							>{/if}
						{#if local}<button type="button" onclick={() => inheritAnimation(scope, family)}
								>{$labels.inherit()}</button
							>{/if}
					</div>
					{#if animation && !cut}<AnimationControls {scope} {family} {animation} />{/if}
					{#if animationGroups[family]}
						{@const group = animationGroups[family]}
						{@const toggle = property(scope, group.toggle)}
						{#if toggle}
							<div class="flex items-center justify-between gap-2 mt-3 py-2 border-t border-color">
								<strong>{$studio.appearance()}</strong>
								<StyleControl
									style={toggle}
									target={scope.styles?.target}
									headerControl
									disabled={false}
									applyValueSimple={(v) => (toggle.value = v)}
								/>
							</div>
							{#if !effectDisabled(scope, group)}
								<EffectControls {scope} {group} disabled={false} />
							{/if}
						{/if}
					{/if}
				{/if}
			</section>
		{:else}
			<div class="p-5 text-secondary text-center">
				<span class="material-icons-outlined text-3xl! mb-2">animation</span>
				<p>{supportsAnimation(scope, 0) ? $labels.empty() : $studio.chooseText()}</p>
			</div>
		{/each}
	</div>
</aside>

<style>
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
