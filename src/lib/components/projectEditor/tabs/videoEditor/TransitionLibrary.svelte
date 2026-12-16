<script lang="ts">
	import { onDestroy } from 'svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { transitionCatalog } from '$lib/core/transitions';
	import LL from '$lib/i18n/i18n-svelte';
	import type { TextTemplate } from '../../timeline/timelineLanes';
	import { transitionLabels as labels, touchTimeline as copy } from '$lib/i18n/touchTimeline';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		addTransitionAtCursor,
		type TransitionDrag,
		previewTransition,
		setStandardTransition,
		toggleTransitionFavorite,
		transitionItems,
		transitionUi,
		type TransitionItem
	} from '../../timeline/timelineTransitions.svelte';

	let {
		texts = $bindable(false),
		beginTransitionDrag,
		beginTextDrag
	}: {
		texts?: boolean;
		beginTransitionDrag: (event: PointerEvent, item: TransitionDrag) => void;
		beginTextDrag: (event: PointerEvent | undefined, item: TextTemplate) => void;
	} = $props();
	const templates = $derived<TextTemplate[]>([
		{ kind: 'basic', name: $copy.basic(), icon: 'text_fields' },
		{ kind: 'title', name: $copy.titleText(), icon: 'title' },
		{ kind: 'subtitle', name: $copy.subtitleText(), icon: 'subtitles' },
		...(globalState.currentProject?.kind === 'recitation'
			? [
					{ kind: 'verse' as const, name: $copy.verseRef(), icon: 'format_list_numbered' },
					{ kind: 'surah' as const, name: $copy.surahText(), icon: 'auto_stories' }
				]
			: [])
	]);
	let search = $state('');
	let favoritesOnly = $state(false);
	let hover = $state(true);
	let menu: ReturnType<typeof ContextMenu> | undefined = $state();
	let menuItem = $state<TransitionItem>();
	const settings = $derived(globalState.settings!.transitionSettings);
	const groups = ['dissolve', 'motion', 'wipe', 'iris'] as const;
	const filtered = $derived(
		transitionItems().filter(
			(item) =>
				(!favoritesOnly || settings.favorites.includes(item.id)) &&
				(item.name ?? $labels.effects[item.effect]())
					.toLocaleLowerCase()
					.includes(search.trim().toLocaleLowerCase())
		)
	);
	const audio = $derived(
		filtered.filter((item) => !item.name && transitionCatalog[item.effect].kind === 'audio')
	);
	const presets = $derived(filtered.filter((item) => !!item.name));
	onDestroy(() => {
		transitionUi.hover = undefined;
	});

	/** @param {MouseEvent} event Trigger position. @param {TransitionItem} item Effect under the pointer. @returns {void} */
	function openMenu(event: MouseEvent, item: TransitionItem): void {
		transitionUi.hover = undefined;
		menuItem = item;
		menu?.show(event);
	}

	/** @param {PointerEvent} event Pointer over the effect row. @param {TransitionItem} item Auditioned effect. @returns {void} */
	function scrub(event: PointerEvent, item: TransitionItem): void {
		if (!hover || event.pointerType === 'touch' || event.buttons) return;
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		if (rect.width > 0) previewTransition(item, (event.clientX - rect.left) / rect.width);
	}

	/** @param {TransitionItem} item User-created preset. @returns {void} */
	function deletePreset(item: TransitionItem): void {
		settings.presets = settings.presets.filter(({ id }) => id !== item.id);
		settings.favorites = settings.favorites.filter((id) => id !== item.id);
		const kind = transitionCatalog[item.effect].kind;
		if (settings[kind] === item.id)
			settings[kind] = kind === 'audio' ? 'cross-fade-0db' : 'cross-dissolve';
		void Settings.save();
	}
</script>

{#snippet rows(items: TransitionItem[])}
	{#each items as item (item.id)}
		{@const kind = transitionCatalog[item.effect].kind}
		<div class="effect-row">
			<button
				type="button"
				class="effect select-none touch-none"
				data-transition-effect={item.effect}
				oncontextmenu={(event) => openMenu(event, item)}
				onpointerdown={(event) => beginTransitionDrag(event, item)}
				onpointermove={(event) => scrub(event, item)}
				onpointerleave={() => (transitionUi.hover = undefined)}
				onclick={(event) => {
					if (event.detail === 0) addTransitionAtCursor(item);
				}}
				ondblclick={() => addTransitionAtCursor(item)}
			>
				<span class="effect-icon material-icons-outlined" aria-hidden="true">
					{kind === 'audio' ? 'graphic_eq' : 'gradient'}
				</span>
				<span class="truncate">{item.name ?? $labels.effects[item.effect]()}</span>
				{#if settings[kind] === item.id}
					<span
						class="material-icons-outlined ms-auto text-sm text-accent"
						title={$labels.setDefault()}>check</span
					>
				{/if}
			</button>
			<button
				type="button"
				class="row-action"
				class:favorited={settings.favorites.includes(item.id)}
				aria-label={$labels.favorite()}
				aria-pressed={settings.favorites.includes(item.id)}
				onclick={() => toggleTransitionFavorite(item)}
				><span class="material-icons-outlined text-sm" aria-hidden="true"
					>{settings.favorites.includes(item.id) ? 'star' : 'star_border'}</span
				></button
			>
			<button
				type="button"
				class="row-action"
				aria-label={item.name ?? $labels.effects[item.effect]()}
				aria-haspopup="menu"
				onclick={(event) => openMenu(event, item)}
				><span class="material-icons-outlined text-sm" aria-hidden="true">more_horiz</span></button
			>
		</div>
	{/each}
{/snippet}

<div class="library">
	<header>
		<div class="modes">
			<button
				type="button"
				aria-pressed={!texts}
				onclick={() => {
					texts = false;
					search = '';
				}}>{$labels.title()}</button
			>
			<button
				type="button"
				data-text-library
				aria-pressed={texts}
				onclick={() => {
					texts = true;
					search = '';
					transitionUi.hover = undefined;
				}}>{$copy.texts()}</button
			>
		</div>
		{#if !texts}
			<div class="flex items-center gap-1">
				<button
					type="button"
					class="row-action"
					class:favorited={hover}
					aria-label={$labels.hoverPreview()}
					title={$labels.hoverPreview()}
					aria-pressed={hover}
					onclick={() => {
						hover = !hover;
						transitionUi.hover = undefined;
					}}
				>
					<span class="material-icons-outlined text-base" aria-hidden="true">visibility</span>
				</button>
				<button
					type="button"
					class="row-action"
					class:favorited={favoritesOnly}
					aria-label={$labels.favorites()}
					title={$labels.favorites()}
					aria-pressed={favoritesOnly}
					onclick={() => (favoritesOnly = !favoritesOnly)}
				>
					<span class="material-icons-outlined text-base" aria-hidden="true">star</span>
				</button>
			</div>
		{/if}
		<input
			class="search rounded-md border border-color bg-primary px-2 py-1 text-primary outline-none transition-colors placeholder:text-thirdly focus:border-[var(--accent-primary)]"
			type="search"
			bind:value={search}
			aria-label={texts ? $copy.texts() : $labels.search()}
			placeholder={texts ? $copy.texts() : $labels.search()}
		/>
	</header>
	<div class="list">
		{#if texts}
			{#each templates.filter((t) => t.name
					.toLocaleLowerCase()
					.includes(search.trim().toLocaleLowerCase())) as item (item.kind)}
				<div class="effect-row text-row">
					<button
						type="button"
						class="effect select-none touch-none"
						data-text-template={item.kind}
						title={$copy.insertTextHint()}
						onpointerdown={(event) => beginTextDrag(event, item)}
						onclick={(event) => {
							if (event.detail === 0) beginTextDrag(undefined, item);
						}}
						ondblclick={() => beginTextDrag(undefined, item)}
					>
						<span class="effect-icon material-icons-outlined" aria-hidden="true">{item.icon}</span>
						<span class="grow truncate">{item.name}</span>
						<span class="material-icons-outlined text-sm text-secondary" aria-hidden="true"
							>drag_indicator</span
						>
					</button>
				</div>
			{:else}<p class="p-3 text-sm text-secondary">{$labels.empty()}</p>{/each}
		{:else}
			{#if !filtered.length}
				<p class="p-3 text-sm text-secondary">{$labels.empty()}</p>
			{/if}
			{#if filtered.some((item) => !item.name && transitionCatalog[item.effect].kind === 'video')}
				<details open>
					<summary class="category">{$labels.video()}</summary>
					{#each groups as group (group)}
						{@const groupItems = filtered.filter(
							(item) => !item.name && transitionCatalog[item.effect].group === group
						)}
						{#if groupItems.length}
							<details open={group === 'dissolve' || !!search || favoritesOnly}>
								<summary class="group">{$labels[group]()}</summary>
								{@render rows(groupItems)}
							</details>
						{/if}
					{/each}
				</details>
			{/if}
			{#if audio.length}
				<details open>
					<summary class="category">{$labels.audio()}</summary>
					{@render rows(audio)}
				</details>
			{/if}
			{#if presets.length}
				<details open>
					<summary class="category">{$labels.presets()}</summary>
					{@render rows(presets)}
				</details>
			{/if}
		{/if}
	</div>
</div>

<ContextMenu bind:this={menu}>
	{#if menuItem}
		{@const item = menuItem}
		<Item shortcut={$labels.doubleClick()} onclick={() => addTransitionAtCursor(item)}
			>{$labels.addSelected()}</Item
		>
		<Item onclick={() => setStandardTransition(item)}>{$labels.setDefault()}</Item>
		<Item onclick={() => toggleTransitionFavorite(item)}>{$labels.favorite()}</Item>
		{#if item.name}<Item onclick={() => deletePreset(item)}>{$LL.common.delete()}</Item>{/if}
	{/if}
</ContextMenu>

<style>
	.modes {
		display: flex;
		gap: 0.2rem;
		font-size: 0.81rem;
		font-weight: 600;
	}
	.modes button {
		padding: 0.25rem 0.4rem;
		color: var(--text-secondary);
		border-radius: 0.3rem;
		cursor: pointer;
	}
	.modes button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 13%, transparent);
	}
	.text-row.effect-row {
		margin: 0.25rem 0;
	}
	.text-row .effect-icon {
		font-size: 1rem;
	}
	.library {
		display: flex;
		flex-direction: column;
		height: 100%;
	}
	header {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: 0.35rem;
		padding: 0.5rem 0.65rem;
		border-bottom: 1px solid var(--border-color);
	}
	.search {
		grid-column: 1 / -1;
		width: 100%;
		min-width: 0;
		height: 1.8rem;
		font-size: 0.8rem;
	}
	.list {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 0.2rem 0.4rem;
	}
	summary {
		cursor: pointer;
		user-select: none;
		padding: 0.3rem;
	}
	.category {
		font-size: 0.8rem;
		font-weight: 650;
	}
	.group {
		margin-inline-start: 1rem;
		font-size: 0.75rem;
		color: var(--text-secondary);
	}
	.effect-row {
		display: flex;
		align-items: stretch;
		margin: 0.1rem 0.125rem 0.1rem 0.85rem;
		border-radius: 0.35rem;
		background: var(--bg-primary);
	}
	.effect-row:hover,
	.effect-row:focus-within {
		outline: 1px solid var(--border-color);
	}
	.effect {
		display: flex;
		align-items: center;
		flex: 1;
		min-width: 0;
		gap: 0.45rem;
		padding: 0.25rem 0.35rem;
		text-align: start;
		font-size: 0.78rem;
		cursor: grab;
	}
	.effect-icon {
		display: grid;
		place-items: center;
		flex: 0 0 1.55rem;
		height: 1.35rem;
		border-radius: 0.2rem;
		background: color-mix(in srgb, var(--accent-primary) 20%, var(--bg-secondary));
		color: var(--accent-primary);
		font-size: 1rem;
	}
	.row-action {
		display: grid;
		place-items: center;
		width: 1.65rem;
		color: var(--text-secondary);
		cursor: pointer;
	}
	.row-action:hover,
	.favorited {
		color: var(--accent-primary);
	}
</style>
