<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import type { StyleName } from '$lib/classes/styles';
	import { property, type EffectGroup, type EffectScope } from '$lib/editor/styles/styleEffects';
	import { advancedEffects, isStyleInactive } from './styleDependencies';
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
	const { timing, advanced } = $derived(advancedEffects(group));
</script>

{#snippet control(key: StyleName)}
	{@const style = property(scope, key)}
	{@const inactive =
		disabled ||
		(!!scope.styles &&
			isStyleInactive(target!, group.category, key, (id) =>
				(scope.clips.length ? scope.clips : [undefined]).map((clip) =>
					scope.styles!.getEffectiveValue(id as typeof key, clip)
				)
			))}
	{#if style && (key === focus || !inactive)}
		<div data-effect-property={key} class:focused={key === focus} inert={inactive}>
			<StyleControl
				{style}
				{target}
				showControl
				disabled={inactive}
				applyValueSimple={(v) => (style.value = v)}
			/>
		</div>{/if}
{/snippet}
<div class="style-control-list">
	{#each group.keys as key (key)}{#if key !== group.toggle && !advanced.includes(key)}{@render control(
				key
			)}{/if}{/each}
	{#each timing as key (key)}{@render control(key)}{/each}
	{#if advanced.length && (!disabled || (focus && advanced.includes(focus)))}<details
			open={!!focus && advanced.includes(focus)}
		>
			<summary>{$LL.style.groupAdvanced()}</summary>{#each advanced as key (key)}{@render control(
					key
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
