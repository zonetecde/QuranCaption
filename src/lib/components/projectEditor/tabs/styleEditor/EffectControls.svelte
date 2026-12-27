<script lang="ts">
	import InspectorHeading from '../../InspectorHeading.svelte';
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
			<InspectorHeading
				title={$LL.style.groupAdvanced()}
			/>{#each advanced as key (key)}{@render control(key)}{/each}
		</details>{/if}
</div>

<style>
	.style-control-list {
		display: grid;
		gap: 0;
		grid-template-columns: minmax(0, 1fr);
	}

	.style-control-list :global(.style-control-direct) {
		min-height: 42px;
		border-bottom: 0;
	}
	.style-control-list :global(.style-control-direct-header) {
		min-height: 42px;
		padding: 4px 0;
	}
	.style-control-list :global(.style-control-direct-header .text-sm) {
		font-size: 13px;
		font-weight: 400;
	}
	.style-control-list :global(.style-heading > div:first-child) {
		gap: 4px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	@media (width < 64rem), (any-pointer: coarse) {
		.style-control-list :global(.style-control-direct-header) {
			flex-wrap: nowrap;
		}
		.style-control-list :global(.style-control-direct-header .style-info-trigger) {
			display: none;
		}
		.style-control-list :global(.style-control-direct-header > div:last-child) {
			gap: 2px;
		}
	}

	.style-control-list :global(.style-heading > div:first-child > .material-icons-outlined) {
		display: none;
	}
	.style-control-list :global(.style-control-direct-body) {
		min-width: 0;
		padding: 0 0 8px;
	}
	@container (width >= 350px) {
		.style-control-list
			:global(
				.style-control-direct:is(.style-control-number, .inline-field):not(:has(.keyframe-nav))
			) {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.8fr);
			gap: 10px;
			align-items: center;
		}
		.style-control-list
			:global(:is(.style-control-number, .inline-field) .style-control-direct-body) {
			padding: 0;
		}
		.style-control-list
			:global(.style-control-number .style-control-direct-body input[type='number']) {
			width: 67px;
			padding-inline: 5px;
			max-width: 40%;
			text-align: end;
		}
	}
	.focused {
		outline: 1px solid var(--accent-primary);
		outline-offset: 3px;
		border-radius: 5px;
		margin: 5px;
	}
</style>
