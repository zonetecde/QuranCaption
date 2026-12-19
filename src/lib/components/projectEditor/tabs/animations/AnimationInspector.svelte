<script lang="ts">
	import WordAppearance from '../styleEditor/WordAppearance.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { tick } from 'svelte';
	import { effectResults } from '../styleEditor/styleDependencies';
	import type { StyleName } from '$lib/classes/styles';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';

	import { animationKeys, animationList } from '$lib/classes/styles/definitions/animations';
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
	import { animationLabels as labels, familyNames, fieldLabel } from './animationLabels';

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
	const selected = $derived(
		slots.find((s) => s.family === ui.focused && s.animation?.variant === ui.variant) ??
			slots.find((s) => s.family === ui.focused) ??
			slots[0]
	);
	const settings = $derived(globalState.settings!);
	let show = $state(true);
	const familyId = $derived(selected?.id);
	let saving = $state(false);
	let query = $state('');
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
		const q = query.trim().toLocaleLowerCase();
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
			if (animation && !cut) {
				const fields = animationFields(scope, family, animation);
				for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
					if (!fields[key]) continue;
					const label = $labels[fieldLabel(family, animation, key)]();
					if (label.toLocaleLowerCase().includes(q))
						found.push({ family, variant, name: label, field: key });
					else {
						const option = options[key]?.find((text) => text.toLocaleLowerCase().includes(q));
						if (option) choices.push({ family, variant, name: label + ' · ' + option, field: key });
					}
				}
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
		query = '';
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

<aside
	class="inspector flex h-full flex-col overflow-hidden rounded-lg border border-color bg-secondary text-primary text-xs"
>
	<header class="flex items-center px-2 py-1 gap-2">
		<StyleTarget {layer} />
		{#if !display.compact}<button
				type="button"
				class="material-icons-outlined"
				title={shortcutTitle(
					$LL.common.close(),
					settings.shortcuts.EDITING.TOGGLE_STYLE_INSPECTOR.keys
				)}
				onclick={() => (inspector.open = false)}>close</button
			>
		{/if}
	</header>
	{#if !display.compact}<TextScope {layer} />{/if}

	<div class="relative mx-2 mb-2">
		<span class="material-icons-outlined absolute top-1/2 start-2.5 -translate-y-1/2 text-secondary"
			>search</span
		>
		<input
			type="text"
			role="searchbox"
			placeholder={$labels.search()}
			aria-label={$labels.search()}
			class="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] py-1.5 pe-8 ps-9! text-sm focus:ring-1 focus:ring-white/20"
			bind:value={query}
			onkeydown={(e) => {
				if (e.key === 'Escape') query = '';
				if (e.key === 'Enter' && results.length) void reveal(results[0]);
			}}
		/>
		{#if query}
			<button
				type="button"
				title={$LL.editor.clearSearch()}
				aria-label={$LL.editor.clearSearch()}
				onclick={() => (query = '')}
				class="absolute top-1/2 end-2 -translate-y-1/2 text-secondary hover:text-primary"
			>
				<span class="material-icons-outlined text-sm">close</span>
			</button>
		{/if}
	</div>
	{#if query.trim()}
		<div class="overflow-y-auto px-2">
			{#each results as result (result)}
				<button
					type="button"
					class="flex w-full items-center gap-2 rounded-md p-2 text-start hover:bg-[var(--bg-accent)]"
					onclick={() => reveal(result)}
				>
					<span class="text-secondary">{$familyNames[result.family]}</span>{result.name}</button
				>
			{:else}<button type="button" class="flex items-center gap-2 p-2" onclick={() => (query = '')}
					><span class="material-icons-outlined">search_off</span>{$LL.editor.clearSearch()}</button
				>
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
				{#if animation && !cut}<button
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
					{#if animation && !cut}<AnimationControls {scope} {family} {animation} />{/if}
					{#if family === 11 && animation}
						<details open class="border-t border-color">
							<summary class="py-3 cursor-pointer font-semibold">{$studio.appearance()}</summary>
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
								<summary class="py-3 cursor-pointer font-semibold">{$studio.appearance()}</summary>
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
						{/if}{/if}
				{/key}
			</div>
		</div>
	{:else}
		<div class="p-5 text-secondary text-center">
			<span class="material-icons-outlined text-3xl! mb-2">animation</span>
			<p>{supportsAnimation(scope, 0) ? $labels.empty() : $studio.chooseText()}</p>
		</div>
	{/if}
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
