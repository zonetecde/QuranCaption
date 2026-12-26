<script lang="ts">
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import type { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
	import { modalSheet } from '../shared/modalSheet.svelte';
	import ContextMenu from '../shared/ContextMenu.svelte';
	import Item from '../shared/MenuItem.svelte';
	import { workspaceMedia } from '$lib/i18n/touchTimeline';
	import Icon from '../shared/Icon.svelte';
	import ClickableLink from './ClickableLink.svelte';
	import portraits from './portraits.json';
	import { projectPeople, type ExplorerSelection } from './homeExplorer';
	let {
		projects,
		selection,
		batches,
		compact,
		activeDropNodeId,
		onSelectionChange,
		collapse,
		newBatch
	}: {
		projects: ProjectDetail[];
		selection: ExplorerSelection;
		batches: number;
		compact: boolean;
		activeDropNodeId: string | null;
		onSelectionChange: (value: ExplorerSelection) => void;
		collapse: () => void;
		newBatch: () => void;
	} = $props();
	// L'identifiant de l'explorateur sépare les homonymes des deux catalogues.
	const photos: Record<string, { x: number; y: number; way2quran?: string }> = portraits.people;
	let photosAvailable = $state(true);
	let menu = $state<ReturnType<typeof ContextMenu>>();
	let open = $state(false);
	$effect(() => {
		if (compact && globalState.uiState.searchPanel === 'people') open = true;
	});
	let query = $state('');
	let searching = $state(false);
	const groups = $derived([
		projectPeople(projects, 'recitation'),
		projectPeople(projects, 'speech')
	]);
	const items = $derived([
		{
			kind: 'all',
			name: compact ? $LL.common.all() : $LL.home.allProjects(),
			icon: 'grid_view',
			count: projects.length
		},
		{
			kind: 'starred',
			name: $LL.home.library.starred(),
			icon: 'star_outline',
			count: projects.filter((p) => p.starred).length
		},
		{ kind: 'batches', name: $LL.editor.batches(), icon: 'layers', count: batches }
	] as const);
	/** Ferme la recherche des personnes.
	 * @returns {void} */
	function close() {
		open = false;
		query = '';
		searching = false;
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') close();
	}}
/>
{#snippet people()}
	{#if compact || searching}
		<input
			type="search"
			class="w-full min-w-0 mb-2"
			bind:value={query}
			placeholder={$LL.home.library.searchPerson()}
			aria-label={$LL.home.library.people()}
		/>
	{/if}
	{#each groups as group, index (index)}
		{#if group.length}
			<div class="heading">
				{index ? $LL.home.library.speakers() : $LL.home.library.reciters()}
				{#if !compact && (index === 0 || !groups[0].length)}
					<button
						title={$LL.common.search()}
						onclick={() => {
							searching = !searching;
							query = '';
						}}><Icon name="Search" size={15} /></button
					>
				{/if}
			</div>
			{#each group as person, i (person.reciter)}
				{@const name = ['not set', 'Unknown speaker'].includes(person.reciter)
					? $LL.home.library.unassigned()
					: person.reciter}
				{@const node = person.kind + ':' + person.reciter}
				{#if name.toLowerCase().includes(query.trim().toLowerCase())}
					{@const photo = photosAvailable ? photos[node] : undefined}
					<div class="relative" data-explorer-node={node}>
						<button
							class="person"
							class:active={activeDropNodeId === node ||
								('reciter' in selection &&
									selection.kind === person.kind &&
									selection.reciter === person.reciter)}
							onclick={() => {
								onSelectionChange({ kind: person.kind, reciter: person.reciter });
								close();
							}}
						>
							<span
								class="avatar"
								style:color={['#89baff', '#85d3c3', '#c4a4ff', '#ffc095'][i % 4]}
								aria-hidden="true"
							>
								{#if photo}
									<img
										src="/people/portraits.webp"
										alt=""
										draggable="false"
										class="absolute max-w-none"
										style:width={portraits.columns * 100 + '%'}
										style:left={-photo.x * 100 + '%'}
										style:top={-photo.y * 100 + '%'}
										onerror={() => (photosAvailable = false)}
									/>
								{:else}
									{name === person.reciter
										? name
												.split(' ')
												.slice(0, 2)
												.map((n) => n[0])
												.join('')
												.toUpperCase()
										: '–'}
								{/if}
							</span>
							<span dir="auto" class="truncate" class:pb-3={!!photo?.way2quran}>{name}</span><small
								>{person.count}</small
							>
						</button>
						{#if photo?.way2quran}
							<div class="absolute start-[46px] bottom-1 text-[10px] leading-3 text-secondary">
								<ClickableLink
									url={'https://way2quran.com/ar/reciters/' + photo.way2quran}
									label="Way2Quran"
								/>
							</div>
						{/if}
					</div>
				{/if}
			{/each}
		{/if}
	{/each}
{/snippet}
<nav class:compact oncontextmenu={(event) => menu?.show(event)}>
	<div class="links">
		{#each items as item (item.kind)}
			{#if compact && item.kind === 'batches'}<button
					class:active={'reciter' in selection}
					onclick={() => (open = true)}
					><span class="material-icons-outlined">people_outline</span
					>{$LL.home.library.people()}</button
				>{/if}
			<button
				aria-current={selection.kind === item.kind ? 'page' : undefined}
				class:active={selection.kind === item.kind}
				onclick={() => onSelectionChange({ kind: item.kind })}
				><span class="material-icons-outlined">{item.icon}</span>{item.name}{#if !compact}<small
						>{item.count}</small
					>{/if}</button
			>
		{/each}
	</div>
	{#if !compact}
		<div class="people-list overflow-y-auto grow py-2">{@render people()}</div>
		<div class="bottom flex">
			<button class="grow" onclick={newBatch}
				><span class="material-icons-outlined">create_new_folder</span
				>{$LL.batch.newBatch()}</button
			><button onclick={collapse} title={$LL.home.collapse()}><Icon name="PanelLeft" /></button>
		</div>
	{/if}
</nav>
{#if !compact}
	<ContextMenu bind:this={menu}>
		<Item onclick={collapse}>
			<span class="material-icons-outlined" aria-hidden="true">close</span>
			{$LL.common.close()} · {$workspaceMedia.left()}
		</Item>
	</ContextMenu>
{/if}
{#if open && compact}
	<div class="modal-wrapper">
		<div use:modalSheet={close} class="bg-secondary p-5">
			<div class="-mx-5 -mt-5 mb-4">
				<ModalHeader icon="people" title={$LL.home.library.people()} {close} />
			</div>
			{@render people()}
		</div>
	</div>
{/if}

<style>
	nav {
		width: var(--explorer-width);
		flex: none;
		display: flex;
		flex-direction: column;
		background: color-mix(in srgb, var(--bg-secondary) 65%, var(--bg-primary));
		padding: 0 13px;
	}
	button,
	.heading {
		display: flex;
		align-items: center;
		text-align: start;
		gap: 12px;
		padding: 0 12px;
		border-radius: 7px;
		min-height: 39px;
	}
	button {
		cursor: pointer;
		font-weight: 500;
	}
	button:hover {
		background: var(--bg-accent);
	}
	.active {
		border-inline-start: 3px solid var(--accent-primary);
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	.material-icons-outlined {
		font-size: 17px;
	}
	.people-list {
		margin-inline-end: -13px;
		padding-inline-end: 13px;
	}
	.people-list::-webkit-scrollbar {
		width: 4px;
	}
	.links {
		display: grid;
		gap: 3px;
		padding: 22px 0;
		border-bottom: 1px solid var(--border-color);
	}
	small {
		margin-inline-start: auto;
		color: var(--text-secondary);
		font-size: 11.5px;
	}
	.heading {
		justify-content: space-between;
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 1.2px;
		text-transform: uppercase;
		color: var(--text-secondary);
		margin: 13px 0 4px;
		padding-inline: 10px;
	}
	.person {
		width: 100%;
		padding: 0 10px;
		gap: 10px;
		font-size: 12.5px;
		font-weight: 400;
		min-height: 43px;
	}
	.avatar {
		position: relative;
		overflow: hidden;
		display: grid;
		place-items: center;
		flex: none;
		width: 26px;
		height: 26px;
		background: color-mix(in srgb, currentColor 12%, transparent);
		border-radius: 50%;
		font-weight: 700;
		font-size: 10px;
	}
	.bottom {
		border-top: 1px solid var(--border-color);
		padding: 10px 0;
	}
	.compact {
		width: 100%;
		border: 0;
		background: none;
		padding: 0;
	}
	.compact .links {
		display: flex;
		gap: 3px;
		padding: 0 0 10px;
		margin-bottom: 16px;
	}
	.compact button {
		flex: auto;
		justify-content: center;
		border-inline-start: 0;
		gap: 5px;
		font-size: 12px;
		min-height: 34px;
		padding: 0 3px;
	}
	.compact .material-icons-outlined {
		font-size: 15px;
	}
	@media (max-width: 420px) {
		.compact button {
			font-size: clamp(10px, 2.85vw, 12px);
		}
	}
</style>
