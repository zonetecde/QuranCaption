<script lang="ts">
	import { panelContext } from '../../../../panelContext.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import HoverPreviewToggle from '../../../../HoverPreviewToggle.svelte';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import { isAndroid } from '$lib/platform/capabilities';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { studioPresets as copy } from '$lib/i18n/studioPresets';
	import type { Card } from '../types';
	import type { VideoStyleFileData } from '$lib/classes/styles';
	import { type SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
	import { presetProduct } from '$lib/classes/styles/VideoStylePresetSerializer';
	import ModalManager from '$lib/components/modals/ModalManager';
	import {
		cancelListing,
		loadPopularTags,
		loadCommunity,
		download
	} from '../actions/communityActions';
	import { openPublishForm, closePublishForm } from '../actions/publishActions';
	import { buildStyleData, getCustomClipsForUI } from '../actions/presetUtils';
	import {
		persistPresets,
		deletePreset,
		updatePreset,
		exportPortable
	} from '../actions/localActions';
	import { importStylesFromFile, resetStyles } from '../actions/importActions';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import PresetDraft from './PresetDraft.svelte';
	import PublishForm from './PublishForm.svelte';
	import PresetCard from './PresetCard.svelte';
	import PresetFilters from './PresetFilters.svelte';
	import toast from 'svelte-5-french-toast';

	let { onBack }: { onBack: () => void } = $props();
	const project = globalState.currentProject!;
	const ui = globalState.presetLibrary;
	const preview = panelContext(project, 'library-preview');
	const product = presetProduct(project.kind);
	const local = $derived(
		(globalState.settings?.savedVideoStylePresets ?? []).filter((p) => p.data.product === product)
	);
	const cards = $derived<Card[]>(
		ui.mine
			? local
					.filter((p) => {
						const { width: w, height: h } = p.resolution;
						const orientation = w === h ? 'square' : w > h ? 'landscape' : 'portrait';
						return (
							(ui.selectedOrientation === 'all' || ui.selectedOrientation === orientation) &&
							[p.name, p.authorName]
								.join(' ')
								.toLowerCase()
								.includes(ui.localSearchQuery.trim().toLowerCase())
						);
					})
					.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
			: ui.communityPresets.filter((p) => p.product === product)
	);
	let actions: ReturnType<typeof ContextMenu>;
	let mode = $state<'hover' | 'apply' | 'save' | 'export' | 'thumbnail'>();
	let selected = $state.raw<Card>();
	let source = $state.raw<VideoStyleFileData>();
	let menu = $state.raw<SavedVideoStylePreset>();
	let tools = $state(false),
		failure = $state(false);
	let request: AbortController | undefined;
	let offline = $state(false);
	const panel = $derived(!!mode && mode !== 'hover' && mode !== 'thumbnail');
	const hidden = $derived(panel || (ui.publishMode && display.compact));
	/** @returns {void} Annule les réponses en vol sans perdre le défilement. */
	function clear() {
		request?.abort();
		mode = undefined;
		source = undefined;
		selected = undefined;
		failure = false;
		ui.preview = undefined;
		tools = false;
		actions?.close();
	}
	/** @param {Card} item Carte quittée. @returns {void} Conserve une configuration épinglée. */
	function leave(item: Card) {
		if (mode === 'hover' && selected === item) clear();
	}
	/** @param {Card} item Carte. @param {boolean} hover Survol temporaire. @returns {Promise<void>} Seul le dernier choix reste visible. */
	async function choose(item: Card, hover: boolean) {
		if (ui.publishMode || (hover && mode === 'thumbnail')) return;
		if (mode === 'hover' && selected === item && !failure && !hover) {
			mode = 'apply';
			return;
		}
		clear();
		selected = item;
		mode = hover ? 'hover' : 'apply';
		request = new AbortController();
		const { signal } = request;
		try {
			const data = 'data' in item ? item.data : await download(item, signal);
			if (signal.aborted || project !== globalState.currentProject) return;
			if (data.product !== product) throw Error('Invalid product');
			source = data;
		} catch {
			if (!signal.aborted) failure = true;
		}
	}
	/** @param {'save'|'export'} action Destination. @returns {void} Prépare la sélection privée. */
	function create(action: 'save' | 'export') {
		clear();
		source = buildStyleData(new Set(getCustomClipsForUI().map((c) => c.id)));
		mode = action;
	}
	/** @returns {Promise<void>} Vérifie le fichier avant de présenter la configuration habituelle. */
	async function openFile() {
		clear();
		const data = await importStylesFromFile(project);
		if (data && project === globalState.currentProject) {
			source = data;
			mode = 'apply';
		}
	}
	/** @param {Card} card Preset local ou copie enregistrée. @param {MouseEvent} event Clic d'ouverture.
	 * @returns {void} Ouvre les actions près de la carte. */
	function manage(card: Card, event: MouseEvent) {
		if (mode) clear();
		menu = 'data' in card ? card : local.find((p) => p.communityPresetId === card.id);
		if (menu) actions.show(event);
	}
	/** @param {SavedVideoStylePreset} item Preset privé. @returns {Promise<void>} Renommage sans écrasement. */
	async function rename(item: SavedVideoStylePreset) {
		const previous = globalState.settings!.savedVideoStylePresets;
		const next = (await ModalManager.inputModal($copy.rename(), item.name, 120))?.trim();
		if (!next) return;
		if (local.some((p) => p.id !== item.id && p.name.toLowerCase() === next.toLowerCase()))
			return void toast.error($copy.duplicate());
		await persistPresets(
			previous,
			previous.map((p) => (p.id === item.id ? { ...p, name: next } : p))
		);
		clear();
	}
	/** @returns {void} Ferme uniquement la vue active. */
	function back() {
		if (ui.publishMode) closePublishForm();
		else if (mode || tools) clear();
		else onBack();
	}
	onMount(() => {
		offline = !navigator.onLine;
		if (!offline) void loadPopularTags();
	});
	onDestroy(() => {
		clear();
		if (ui.publishMode && ui === globalState.presetLibrary) closePublishForm();
	});
	$effect(() => {
		void [
			ui.communitySearchQuery,
			ui.selectedTag,
			ui.selectedOrientation,
			ui.selectedSort,
			ui.mine,
			offline
		];
		cancelListing();
		untrack(() => {
			if (mode === 'hover') clear();
		});
		if (ui.mine || offline) return;
		ui.nextCursor = null;
		ui.communityPresets = [];
		ui.isLoadingCommunity = true;
		const timer = setTimeout(() => void loadCommunity(), 250);
		return () => {
			clearTimeout(timer);
			cancelListing();
		};
	});
</script>

<svelte:window
	onoffline={() => (offline = true)}
	ononline={() => (offline = false)}
	onblur={() => {
		if (mode === 'hover') clear();
	}}
	onkeydown={(e) => {
		if (e.key === 'Escape' && (panel || tools || ui.publishMode)) {
			e.preventDefault();
			back();
		}
	}}
/>
<div class="library-panel" use:androidBackButton={back}>
	<div class="catalog" {hidden} inert={ui.publishMode}>
		<header>
			<HoverPreviewToggle
				label={$copy.preview()}
				enabled={preview.hover}
				onclick={() => (preview.hover = !preview.hover)}
			/>
			<button class="pill" onclick={() => create('save')}
				><span class="material-icons-outlined">save</span>{$copy.local()}</button
			>
			<button
				class="pill"
				onclick={() => {
					clear();
					openPublishForm();
				}}><span class="material-icons-outlined">upload</span>{$copy.publish()}</button
			>
			<button
				aria-label={$LL.common.export()}
				onclick={() => {
					menu = undefined;
					tools = !tools;
				}}><span class="material-icons-outlined">more_horiz</span></button
			>
		</header>
		<nav class="panel-tabs" use:choiceKeys>
			<button aria-pressed={!ui.mine} class:active={!ui.mine} onclick={() => (ui.mine = false)}
				>{$copy.community()}</button
			><button aria-pressed={!!ui.mine} class:active={ui.mine} onclick={() => (ui.mine = true)}
				>{$copy.mine()}</button
			>
		</nav>
		<div class="scroll">
			<PresetFilters showHint={isAndroid && display.compact && preview.hover && !ui.publishMode} />
			{#if !ui.mine && (offline || ui.communityError)}
				<div class="message">
					{offline ? $copy.offline() : $LL.style.communitySectionError()}<button
						onclick={() => void loadCommunity(!!ui.nextCursor)}>{$LL.common.retry()}</button
					>
				</div>
			{/if}
			{#if cards.length || ui.mine || !(offline || ui.communityError)}
				{#if !ui.mine && ui.isLoadingCommunity && !cards.length}<div class="message">
						{$LL.common.loading()}
					</div>
				{:else if !cards.length}<div class="message">
						{ui.mine
							? local.length
								? $LL.style.noLocalPresetsFound()
								: $LL.style.noLocalPresets()
							: $LL.style.noCommunityPresets()}
						{#if !ui.mine && ui.communitySearchQuery}{$LL.style.noCommunityPresetsMessage()}{/if}
					</div>
				{:else}
					<div class="cards">
						{#each cards as item (item.id)}<PresetCard {item} {choose} {leave} {manage} />{/each}
					</div>
					{#if !ui.mine && ui.nextCursor && !ui.communityError && !offline}<button
							disabled={ui.isLoadingCommunity}
							onclick={() => loadCommunity(true)}>{$copy.more()}</button
						>{/if}
				{/if}{/if}
		</div>
		{#if preview.hover && !(isAndroid && display.compact)}<footer>
				{display.compact ? $copy.hold() : $copy.hover()}
			</footer>{/if}
		{#if tools}
			<button class="shade" aria-label={$LL.common.close()} onclick={clear}></button>
			<div class="actions bg-secondary">
				<button onclick={openFile}>{$LL.common.import()}</button>
				<button onclick={() => create('export')}>{$LL.style.exportFile()}</button>
				<button
					onclick={() => {
						clear();
						void resetStyles(project);
					}}>{$LL.common.reset()}</button
				>
				<button onclick={clear}>{$LL.common.close()}</button>
			</div>
		{/if}
	</div>
	{#if ui.publishMode && display.compact}<PublishForm />
	{:else if mode && source}
		{#key source}
			<PresetDraft
				{source}
				{mode}
				name={selected?.name}
				localId={selected && 'data' in selected ? selected.id : null}
				community={selected && 'product' in selected ? selected : undefined}
				close={clear}
			/>
		{/key}
	{:else if panel}
		<div class="message">
			{failure ? $copy.failed() : $LL.common.loading()}
			{#if failure && selected}<button onclick={() => selected && choose(selected, false)}
					>{$LL.common.retry()}</button
				>{/if}
			<button onclick={clear}>{$LL.common.cancel()}</button>
		</div>
	{/if}
</div>

<ContextMenu bind:this={actions}>
	{#if menu}
		{@const item = menu}
		{#if !item.communityPresetId}
			<Item onclick={() => rename(item).catch((e) => toast.error(String(e)))}>
				<div class="btn-icon">
					<span class="material-icons-outlined" aria-hidden="true">edit</span>{$copy.rename()}
				</div>
			</Item>
			<Item
				onclick={() => {
					openPublishForm(item);
					clear();
				}}
			>
				<div class="btn-icon">
					<span class="material-icons-outlined" aria-hidden="true">upload</span>{$copy.publish()}
				</div>
			</Item>
			{#if project.projectEditorState.stylesEditor.activeLocalPresetId === item.id}
				<Item onclick={() => updatePreset().catch((e) => toast.error(String(e)))}>
					<div class="btn-icon">
						<span class="material-icons-outlined" aria-hidden="true">save</span
						>{$LL.style.updatePreset()}
					</div>
				</Item>
			{/if}
		{/if}
		<Item
			onclick={() => {
				clear();
				selected = item;
				source = item.data;
				mode = 'thumbnail';
			}}
		>
			<div class="btn-icon">
				<span class="material-icons-outlined" aria-hidden="true">photo_camera</span
				>{$copy.regenerateThumbnail()}
			</div>
		</Item>
		<Item onclick={() => exportPortable(item.name, item.data).catch((e) => toast.error(String(e)))}>
			<div class="btn-icon">
				<span class="material-icons-outlined" aria-hidden="true">file_download</span
				>{$LL.common.export()}
			</div>
		</Item>
		<Item onclick={() => deletePreset(item).catch((e) => toast.error(String(e)))}>
			<div class="btn-icon text-red-500">
				<span class="material-icons-outlined" aria-hidden="true">delete</span>{$LL.common.delete()}
			</div>
		</Item>
	{/if}
</ContextMenu>

<style>
	.library-panel,
	.catalog:not([hidden]) {
		display: flex;
		position: relative;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		font-size: 12px;
		--blue: var(--accent-primary, #60aaff);
		--line: color-mix(in srgb, currentColor 10%, transparent);
	}
	[hidden] {
		display: none;
	}
	header,
	nav,
	button,
	footer {
		display: flex;
		align-items: center;
		gap: 5px;
	}
	header {
		justify-content: space-between;
		padding: 8px 10px;
		flex-wrap: wrap;
	}
	nav,
	header {
		border-bottom: 1px solid var(--line);
	}
	nav button {
		justify-content: center;
		padding: 10px;
		flex: 1;
		border-bottom: 2px solid transparent;
	}
	.active,
	button:hover,
	[aria-pressed='true'] {
		color: var(--blue);
	}
	.active {
		border-color: currentColor;
	}
	.pill {
		font-weight: 600;
		background: var(--line);
		border-radius: 6px;
		padding: 7px 8px;
		justify-content: center;
	}
	.material-icons-outlined {
		font-size: 17px;
	}
	.scroll {
		flex: 1;
		overflow: auto;
		min-height: 0;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 15px 11px;
		padding: 12px 14px;
	}
	.message,
	.actions {
		padding: 16px;
		display: grid;
		gap: 10px;
	}
	.actions {
		position: absolute;
		z-index: 3;
		top: 10%;
		max-height: 85%;
		overflow: auto;
		inset-inline: 12px;
		border: 1px solid var(--line);
		border-radius: 12px;
		box-shadow: 0 12px 32px #0005;
	}
	.actions button,
	.message button {
		padding: 8px;
	}
	.shade {
		position: absolute;
		inset: 0;
		background: #0005;
		z-index: 2;
	}
	footer {
		border-top: 1px solid var(--line);
		font-size: 11px;
		padding: 9px 14px;
		opacity: 0.76;
	}
</style>
