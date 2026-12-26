<script lang="ts">
	import EmptySearch from '../EmptySearch.svelte';
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import FavoriteButton from '$lib/components/shared/FavoriteButton.svelte';
	import { display } from '$lib/runes/display.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import HoverPreviewToggle from '../../HoverPreviewToggle.svelte';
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
	/** @param {MouseEvent} event Activation d’une carte de la bibliothèque.
	 * @returns {boolean} Un appui au doigt ou au clavier, un double clic à la souris sur PC.
	 */
	function shouldInsert(event: MouseEvent): boolean {
		const tap = display.compact || (event instanceof PointerEvent && event.pointerType === 'touch');
		return event.detail === 0 || event.detail === (tap ? 1 : 2);
	}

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
	const memory = $derived(
		panelContext(globalState.currentProject!, texts ? 'text-templates' : 'transitions')
	);

	const preview = $derived(panelContext(globalState.currentProject!, 'library-preview'));
	let menu: ReturnType<typeof ContextMenu> | undefined = $state();
	let menuItem = $state<TransitionItem>();
	const settings = $derived(globalState.settings!.transitionSettings);
	const groups = ['dissolve', 'motion', 'wipe', 'iris'] as const;
	const filtered = $derived(
		transitionItems().filter(
			(item) =>
				(!memory.favorites || settings.favorites.includes(item.id)) &&
				(item.name ?? $labels.effects[item.effect]())
					.toLocaleLowerCase()
					.includes(memory.query.trim().toLocaleLowerCase())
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
		if (!preview.hover || event.pointerType === 'touch' || event.buttons) return;
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		if (rect.width > 0) previewTransition(item, (event.clientX - rect.left) / rect.width);
	}

	/** @param {TransitionItem} item User-created preset. @returns {Promise<void>} */
	async function deletePreset(item: TransitionItem): Promise<void> {
		if (!item.name) return;
		const owner = settings;
		const kind = transitionCatalog[item.effect].kind;
		const fallback = kind === 'audio' ? 'cross-fade-0db' : 'cross-dissolve';
		const previous = owner[kind];
		const replacement =
			previous === item.id
				? ' ' + $labels.defaultReplacement({ name: $labels.effects[fallback]() })
				: '';
		if (
			!(await ModalManager.confirmModal(
				$LL.common.delete() + ' “' + item.name + '” ?' + replacement
			)) ||
			owner !== settings ||
			owner[kind] !== previous
		)
			return;
		settings.presets = settings.presets.filter(({ id }) => id !== item.id);
		settings.favorites = settings.favorites.filter((id) => id !== item.id);
		if (previous === item.id) settings[kind] = fallback;
		void Settings.save();
	}
</script>

{#snippet rows(items: TransitionItem[])}
	{#each items as item (item.id)}
		{@const kind = transitionCatalog[item.effect].kind}
		<div class="effect-row">
			<button
				type="button"
				class="effect select-none"
				class:touch-none={!display.compact}
				data-transition-effect={item.effect}
				oncontextmenu={(event) => openMenu(event, item)}
				onpointerdown={(event) => beginTransitionDrag(event, item)}
				onpointermove={(event) => scrub(event, item)}
				onpointerleave={() => (transitionUi.hover = undefined)}
				onclick={(event) => {
					if (shouldInsert(event)) addTransitionAtCursor(item);
				}}
			>
				<span class="demo {item.effect}" aria-hidden="true"
					>{#if kind === 'audio'}<Icon name="AudioLines" size={15} />{/if}</span
				><span class="min-w-0">
					<span class="block truncate">{item.name ?? $labels.effects[item.effect]()}</span>
					{#if settings[kind] === item.id}
						<span class="block text-xs text-accent">{$labels.defaultBadge()}</span>
					{/if}
				</span>
			</button>
			<FavoriteButton
				label={$labels.favorite()}
				active={settings.favorites.includes(item.id)}
				onclick={() => toggleTransitionFavorite(item)}
			/>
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
		<div class="modes" use:choiceKeys>
			<button
				type="button"
				aria-pressed={!texts}
				onclick={() => {
					texts = false;
				}}><Icon name="Images" size={14} />{$labels.title()}</button
			>
			<button
				type="button"
				data-text-library
				aria-pressed={texts}
				onclick={() => {
					texts = true;
					transitionUi.hover = undefined;
				}}><Icon name="Type" size={14} />{$copy.texts()}</button
			>
		</div>
		{#if !texts}
			<div class="flex items-center gap-1">
				<HoverPreviewToggle
					label={$labels.hoverPreview()}
					enabled={preview.hover}
					onclick={() => {
						preview.hover = !preview.hover;
						transitionUi.hover = undefined;
					}}
				/>
				<FavoriteButton
					label={$labels.favorites()}
					active={memory.favorites}
					onclick={() => (memory.favorites = !memory.favorites)}
				/>
			</div>
		{/if}
		<input
			class="search rounded-md border border-color bg-primary px-2 py-1 text-primary outline-none transition-colors placeholder:text-thirdly focus:border-[var(--accent-primary)]"
			type="search"
			bind:value={memory.query}
			aria-label={texts ? $copy.texts() : $labels.search()}
			placeholder={texts ? $copy.texts() : $labels.search()}
		/>
	</header>
	<div class="list" use:rememberScroll={memory}>
		{#if texts}
			{#each templates.filter((t) => t.name
					.toLocaleLowerCase()
					.includes(memory.query.trim().toLocaleLowerCase())) as item (item.kind)}
				<div class="effect-row text-row">
					<button
						type="button"
						class="effect select-none"
						class:touch-none={!display.compact}
						data-text-template={item.kind}
						title={$copy.insertTextHint()}
						onpointerdown={(event) => beginTextDrag(event, item)}
						onclick={(event) => {
							if (shouldInsert(event)) beginTextDrag(undefined, item);
						}}
					>
						<span class="effect-icon material-icons-outlined" aria-hidden="true">{item.icon}</span>
						<span class="grow truncate">{item.name}</span>
						<span class="material-icons-outlined text-sm text-secondary" aria-hidden="true"
							>drag_indicator</span
						>
					</button>
				</div>
			{:else}<EmptySearch
					filters
					message={$labels.empty()}
					clear={() => {
						memory.query = '';
						memory.favorites = false;
					}}
				/>{/each}
		{:else}
			{#if !filtered.length}
				<EmptySearch
					filters
					message={$labels.empty()}
					clear={() => {
						memory.query = '';
						memory.favorites = false;
					}}
				/>
			{/if}
			{#if filtered.some((item) => !item.name && transitionCatalog[item.effect].kind === 'video')}
				<details open>
					<summary class="category">{$labels.video()}</summary>
					{#each groups as group (group)}
						{@const groupItems = filtered.filter(
							(item) => !item.name && transitionCatalog[item.effect].group === group
						)}
						{#if groupItems.length}
							<details open={group === 'dissolve' || !!memory.query || memory.favorites}>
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
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px 7px;
		color: var(--text-secondary);
		border-radius: 0.3rem;
		cursor: pointer;
	}
	.modes button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: var(--active-surface, var(--bg-accent));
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
		container-type: inline-size;
	}
	header {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: 0.35rem;
		padding: 0.5rem 0.65rem;
	}
	.search {
		grid-column: 1 / -1;
		width: 100%;
		min-width: 0;
		height: var(--control-height);
		font-size: var(--ui-label);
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
		font-size: 12px;
		color: var(--text-secondary);
		font-weight: 650;
	}
	.group {
		margin-inline-start: 4px;
		font-size: 0.75rem;
		color: var(--text-secondary);
	}
	.effect-row {
		display: flex;
		align-items: stretch;
		margin: 1px 5px;
		border-radius: 0.35rem;
	}
	.effect-row:hover,
	.effect-row:focus-within {
		background: var(--bg-accent);
	}
	.effect {
		display: flex;
		align-items: center;
		flex: 1;
		min-width: 0;
		gap: 0.45rem;
		padding: 0.25rem 0.35rem;
		text-align: start;
		font-size: 13px;
		min-height: 32px;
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
	.row-action:hover {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.demo {
		display: grid;
		place-items: center;
		flex: 0 0 31px;
		height: 19px;
		border-radius: 4px;
		background: linear-gradient(115deg, #4694dd, #b9dbf9 48%, #546f95 52%, #274365);
		box-shadow: inset 0 0 0 1px #fff2;
	}
	.additive-dissolve {
		background: linear-gradient(115deg, #6992ca, #fff8df, #bf8f63);
	}
	.non-additive-dissolve,
	.dip-to-color {
		background: linear-gradient(115deg, #6697cf, #070e19, #53789d);
	}
	.blur-dissolve {
		background: radial-gradient(#c2e9ff, #5690bd, #28415f);
	}
	.push,
	.slide {
		background: linear-gradient(45deg, #235681 48%, #87bdf4 50%);
	}
	.zoom-in,
	.circle-iris {
		background: radial-gradient(circle, #98caff 40%, #234570 44%);
	}
	.zoom-out {
		background: radial-gradient(circle, #173960 33%, #6ca3de 38%);
	}
	.edge-wipe {
		background: linear-gradient(90deg, #397bc5 48%, white 50%, #284974 54%);
	}
	.clock-wipe {
		background: conic-gradient(#93caff 40%, #295284 40%);
	}
	.barn-door,
	.rectangle-iris {
		background: #81bdfa;
		border: solid #2b5785;
		border-width: 2px 7px;
	}
	.diamond-iris {
		background: conic-gradient(from 45deg, #24518a, #93ccff, #274572, #93ccff, #24518a);
	}
	.demo[class*='cross-fade'] {
		background: none;
		box-shadow: none;
		color: #b9d1eb;
	}
	@container (width<235px) {
		.modes :global(svg) {
			display: none;
		}
	}
	@container (width<265px) {
		.modes button {
			padding-inline: 4px;
			font-size: 12px;
		}
		header {
			padding-inline: 6px;
			gap: 1px;
		}
		.effect-row {
			margin-inline: 0;
		}
		.row-action {
			width: 21px;
		}
	}
	@media (hover: hover) and (not (any-pointer: coarse)) {
		.effect-row:not(:hover, :focus-within) .row-action:last-child {
			opacity: 0;
		}
	}
	@media (width<64rem), (any-pointer: coarse) {
		.effect {
			min-height: 44px;
		}
		.row-action {
			min-width: 44px;
		}
	}
</style>
