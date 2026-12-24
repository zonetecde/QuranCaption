<script lang="ts">
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import FavoriteButton from '$lib/components/shared/FavoriteButton.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import HoverPreviewToggle from '../../HoverPreviewToggle.svelte';
	import { screenLabels } from '../animations/animationUi.svelte';
	import { animationLabels } from '../animations/animationLabels';
	import TextScope from '../videoEditor/TextScope.svelte';
	import StyleTarget from './StyleTarget.svelte';
	import { studioLabels } from './studioLabels';

	let {
		layer,
		animations = false,
		screen = false,
		tab,
		onselect,
		disabled = false,
		hover = $bindable(),
		showSearch,
		search = $bindable(),
		favorites = $bindable()
	}: {
		layer: string;
		animations?: boolean;
		screen?: boolean;
		tab: number;
		onselect: (index: number) => void;
		disabled?: boolean;
		hover: boolean;
		showSearch: boolean;
		search: string;
		favorites?: boolean;
	} = $props();
	let searching = $state(!!search);
	const titles = $derived([
		$LL.editor.presetsLabel(),
		animations ? $animationLabels.title() : $LL.editor.style(),
		animations ? $screenLabels.effects() : $studioLabels.elements(),
		...(animations ? [$animationLabels.cameraTab()] : [])
	]);
</script>

{#if !display.compact}<header
		class="flex items-center px-[var(--panel-pad)] gap-[8px] h-[var(--panel-header)] shrink-0"
	>
		{#if inspector.open === false && !screen}
			<StyleTarget {layer} />
		{:else}
			<span class="material-icons-outlined text-accent"
				>{animations ? 'animation' : 'grid_view'}</span
			>
			<strong class="grow truncate text-[15px] tracking-[-0.35px]"
				>{animations ? $animationLabels.title() : $studioLabels.library()}</strong
			>
		{/if}
		{#if animations || tab === 1}
			<HoverPreviewToggle
				label={$studioLabels.hoverPreview()}
				enabled={hover}
				onclick={() => (hover = !hover)}
			/>
		{/if}
	</header>
	{#if inspector.open === false && !screen}<TextScope {layer} />{/if}{/if}
<nav use:choiceKeys class:animations class="mx-2 flex rounded-md bg-primary p-1 gap-1">
	{#each titles as title, i (i)}
		<button
			type="button"
			disabled={disabled && i === 2}
			aria-pressed={tab === i}
			onclick={(e) => {
				if (display.compact) {
					e.currentTarget.closest('.library')?.scrollTo(0, 0);
					searching = false;
					search = '';
				}
				onselect(i);
			}}>{title}</button
		>
	{/each}
</nav>
{#if display.compact && (animations || tab === 1)}
	<div class="mobile-target flex items-center gap-1 mx-2 mt-2 shrink-0">
		{#if !animations && showSearch}
			<input
				class="style-search"
				type="search"
				aria-label={$LL.style.searchStyles()}
				placeholder={$LL.common.search()}
				bind:value={search}
				oninput={() => (inspector.effectKey = undefined)}
			/>
			<StyleTarget {layer} />
		{:else if searching && showSearch}
			<input
				type="search"
				aria-label={$LL.common.search()}
				placeholder={$LL.common.search()}
				bind:value={search}
			/>
		{:else if screen}<strong class="grow">{$screenLabels.screen()}</strong>{:else}
			<StyleTarget {layer} />
		{/if}
		{#if animations && showSearch}
			<button
				type="button"
				class="icon material-icons-outlined"
				aria-label={searching ? $LL.common.close() : $LL.common.search()}
				aria-pressed={searching}
				onclick={(e) => {
					const row = e.currentTarget.parentElement;
					searching = !searching;
					search = '';
					if (searching) queueMicrotask(() => row?.querySelector('input')?.focus());
				}}>{searching ? 'close' : 'search'}</button
			>
		{/if}
		{#if favorites !== undefined && showSearch}
			<FavoriteButton
				label={$transitionLabels.favorites()}
				active={favorites}
				onclick={() => (favorites = !favorites)}
			/>
		{/if}
	</div>
{:else if !display.compact && showSearch}
	<div class="flex items-center gap-2 mx-2 mt-2">
		<input
			class:style-search={!animations}
			type="search"
			aria-label={$LL.common.search()}
			placeholder={$LL.common.search()}
			bind:value={search}
			oninput={() => {
				if (!animations) inspector.effectKey = undefined;
			}}
		/>
		{#if favorites !== undefined}
			<FavoriteButton
				label={$transitionLabels.favorites()}
				active={favorites}
				onclick={() => (favorites = !favorites)}
			/>
		{/if}
	</div>
{/if}

<style>
	.material-icons-outlined {
		font-size: 18px;
	}
	button:not(:disabled) {
		cursor: pointer;
	}
	button:disabled {
		opacity: 0.45;
	}
	.icon {
		display: grid;
		place-items: center;
		flex: 0 0 26px;
		height: 26px;
		border-radius: 4px;
		color: var(--text-secondary);
	}
	.mobile-target .icon {
		flex-basis: 38px;
		height: 38px;
		background: var(--bg-primary);
	}
	nav button {
		min-width: 0;
		overflow-wrap: anywhere;
		flex: 1;
		font-size: clamp(11px, 3.8cqw, 13px);
		line-height: 1.5;
		padding: 5px;
		border-radius: 4px;
		font-weight: 600;
	}
	nav.animations button {
		padding-inline: 2px;
		flex: auto;
	}
	nav.animations button:nth-child(2) {
		text-wrap: balance;
	}
	@container (width < 340px) {
		nav.animations button:nth-child(2) {
			flex-grow: 1.2;
		}
	}
	button:not(:disabled):hover,
	button[aria-pressed='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	input.style-search {
		min-height: 38px;
	}
	.mobile-target .style-search {
		flex: 0 0 40%;
	}
	input {
		background-color: var(--bg-primary);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		border-radius: 5px;
		width: 100%;
		font-size: var(--ui-label);
		min-width: 0;
		height: var(--control-height);
	}
</style>
