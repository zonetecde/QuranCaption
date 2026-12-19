<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import type { StyleName } from '$lib/classes/styles';
	import { property, type EffectGroup, type EffectScope } from '$lib/editor/styles/styleEffects';
	import {
		advancedEffects,
		getWordByWordHintTarget,
		isStyleInactive,
		supportsEffectKey
	} from './styleDependencies';
	import WordTimingActions from '../subtitlesEditor/WordTimingActions.svelte';
	import StyleControl from './Style.svelte';

	let {
		scope,
		group,
		disabled,
		focus
	}: {
		scope: EffectScope;
		group: EffectGroup;
		disabled: boolean;
		focus?: StyleName;
	} = $props();
	const target = $derived(scope.styles?.target);
	const advanced = $derived(advancedEffects(group));
	const hint = $derived(
		group.category === 'word-by-word-highlight' && getWordByWordHintTarget(scope)
	);
</script>

{#snippet control(key: (typeof group.keys)[number])}
	{@const style = property(scope, key)}
	{@const inactive =
		disabled ||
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
	{#if style && supportsEffectKey(scope.layer, key) && (key === focus || !inactive)}
		<div data-effect-property={key} class:focused={key === focus} inert={inactive}>
			<StyleControl
				{style}
				{target}
				showControl
				disabled={inactive ||
					(['wbw-line-background-height', 'wbw-line-background-position'].includes(key) &&
						!!scope.styles?.getEffectiveValue('line-background-enable', scope.clips[0]))}
				applyValueSimple={(v) => (style.value = v)}
			/>
		</div>{/if}
{/snippet}
{#if hint}
	<p class="text-xs text-secondary pb-2">
		{#if hint === 'arabic'}
			{$LL.style.wbwMissingInfo()}
			{#if scope.project.kind === 'recitation'}
				<WordTimingActions
					inline
					disabled={scope.project.content.timeline.getRecitationTrack().locked}
				/>
			{/if}
		{:else}
			{$LL.style.translationWbwMissingMappingInfo()}
		{/if}
	</p>
{/if}
<div class="style-control-list">
	{#each group.keys as key (key)}{#if key !== group.toggle && !advanced.includes(key)}{@render control(
				key
			)}{/if}{/each}
	{#if advanced.length && (!disabled || (focus && advanced.includes(focus)))}<details
			open={!!focus && advanced.includes(focus)}
		>
			<summary>{$LL.style.groupAdvanced()}</summary>{#each advanced as key (key)}{@render control(
					key as typeof group.toggle
				)}{/each}
		</details>{/if}
</div>

<style>
	.style-control-list {
		display: grid;
		gap: 8px;
		grid-template-columns: minmax(0, 1fr);
	}
	.focused {
		outline: 1px solid var(--accent-primary);
		outline-offset: 3px;
		border-radius: 5px;
		margin: 5px;
	}
	summary {
		padding: 5px 3px;
		border-radius: 6px;
		cursor: pointer;
		font-size: 12px;
	}
	summary:hover {
		background: var(--bg-accent);
	}
</style>
