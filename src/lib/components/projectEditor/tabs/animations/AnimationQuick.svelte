<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import type { EffectScope } from '$lib/editor/styles/styleEffects';
	import { animationCategories, supportsAnimation } from '$lib/editor/styles/animations';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { browseAnimation } from './animationUi.svelte';
	import { animationLabels as labels } from './animationLabels';

	let { scope, category }: { scope: EffectScope; category: string } = $props();
	const family = $derived(animationCategories.findIndex((c) => c === category));
	const editor = $derived(scope.project.projectEditorState);

	/** @returns {void} Open the matching category without changing the editing target. */
	function navigate(): void {
		browseAnimation(family);
		editor.currentTab = ProjectEditorTabs.Animations;
		if (!display.compact) inspector.open = true;
	}
</script>

{#if family >= 3 && (!scope.styles || scope.styles.target === scope.layer) && supportsAnimation(scope, family)}
	<button
		type="button"
		data-effect-link={category}
		class="mt-3 flex w-full min-h-[46px] cursor-pointer items-center justify-between border-t border-color text-sm font-semibold hover:text-accent"
		onclick={navigate}
	>
		{$labels.animation()}
		<span class="material-icons-outlined text-accent text-[18px]!" aria-hidden="true"
			>arrow_forward</span
		>
	</button>
{/if}
