<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { studioLabels } from '../styleEditor/studioLabels';
	import { animationList } from '$lib/classes/styles/definitions/animations';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import type { EffectScope } from '$lib/editor/styles/styleEffects';
	import {
		animationCategories,
		animationName,
		defaultAnimation,
		updateAnimation,
		getAnimation,
		supportsAnimation,
		variantCount
	} from '$lib/editor/styles/animations';
	import LL from '$lib/i18n/i18n-svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import AnimationControls from './AnimationControls.svelte';
	import AnimationCard from './AnimationCard.svelte';
	import { browseAnimation } from './animationUi.svelte';
	import { animationLabels as labels } from './animationLabels';

	let { scope, category, hover }: { scope: EffectScope; category: string; hover: boolean } =
		$props();
	const family = $derived(animationCategories.findIndex((c) => c === category));
	const animation = $derived(family >= 0 ? getAnimation(scope, family) : undefined);
	let open = $state(false);
	/** @returns {void} Preserve the target and scope while showing the full inspector. */
	function expand(): void {
		browseAnimation(family);
		inspector.open = true;
		scope.project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	}
</script>

{#if family >= 3 && (!scope.styles || scope.styles.target === scope.layer) && supportsAnimation(scope, family)}
	<details bind:open class="mt-3 border-t border-color">
		<summary
			class="flex min-h-[46px] cursor-pointer list-none items-center gap-1.5 text-sm font-semibold hover:text-accent"
		>
			<span class="material-icons-outlined text-accent text-[18px]!" aria-hidden="true"
				>{open ? 'expand_more' : 'chevron_right'}</span
			>
			{$labels.animation()}
		</summary>
		{#if open}
			<div class="grid grid-cols-3 gap-1 my-2">
				<AnimationCard {scope} {family} variant="cut" {hover} quick />
				{#each Array(variantCount(family)) as _, variant (variant)}
					{#if scope.styles || defaultAnimation(family, variant).sync !== 'word'}<AnimationCard
							{scope}
							{family}
							{variant}
							{hover}
							quick
						/>{/if}
				{/each}
			</div>
			{#if display.compact}<p class="text-center text-xs text-secondary pb-2">
					{$studioLabels.holdPreview()}
				</p>{/if}
			{#each animationList(animation) as item (item.variant)}
				{#if animation?.additional}<strong>{animationName(family, item.variant)}</strong>{/if}
				<AnimationControls {scope} {family} animation={item} quick />
			{/each}
			{#if animation === null}<p>{$LL.style.mixedValue()}</p>{/if}
			<div class="flex items-center justify-between mt-2 text-xs text-accent">
				<button type="button" onclick={expand}>{$labels.title()} ↗</button>
				{#if animation !== undefined}<button
						type="button"
						onclick={() => updateAnimation(scope, family)}>{$LL.common.remove()}</button
					>{/if}
			</div>
		{/if}
	</details>
{/if}
