<script lang="ts">
	import ProjectThumbnail from '../home/ProjectThumbnail.svelte';
	import type { BatchDetail } from '$lib/classes/project/Batch';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { BatchService } from '$lib/services/batch/BatchService';
	import Exporter from '$lib/services/export/Exporter';
	import ModalManager from '$lib/components/modals/ModalManager';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { get } from 'svelte/store';
	import { Status } from '$lib/classes/project/Status';
	import { getStatusLabel } from '$lib/i18n/statusMapper';

	let { batchDetail }: { batchDetail: BatchDetail } = $props();
	let contextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let showStatusMenu = $state(false);
	const statuses = Status.getAllStatuses();
	let isListView = $derived(
		(globalState.settings?.persistentUiState.projectCardView ?? 'grid') === 'list'
	);
	const covers = $derived(
		globalState.userProjectsDetails
			.filter((p) => p.batchId === batchDetail.id)
			.sort((a, b) => (a.batchOrder ?? 0) - (b.batchOrder ?? 0))
			.slice(0, 4)
	);

	/**
	 * Ouvre le workspace du batch sélectionné.
	 * @returns {void}
	 */
	function openBatch(): void {
		globalState.currentBatchId = batchDetail.id;
		globalState.currentPage = 'batch-workspace';
	}

	/**
	 * Ouvre ou ferme le menu de statut sans ouvrir le batch.
	 * @param {MouseEvent} event Clic sur le statut.
	 * @returns {void}
	 */
	function toggleStatusMenu(event: MouseEvent): void {
		event.stopPropagation();
		showStatusMenu = !showStatusMenu;
	}

	/** Ferme le menu de statut lors d'un clic extérieur. */
	function closeStatusMenu(): void {
		showStatusMenu = false;
	}

	/**
	 * Enregistre le statut choisi pour le batch.
	 * @param {Status} status Statut à appliquer.
	 * @returns {Promise<void>} Promesse résolue après la sauvegarde.
	 */
	async function selectStatus(status: Status): Promise<void> {
		batchDetail.status = status;
		showStatusMenu = false;
		await BatchService.saveDetail(batchDetail);
	}

	/**
	 * Résout les traductions Batch ajoutées avant la génération i18n du pre-commit.
	 * @param {string} key Clé du message Batch.
	 * @param {Record<string, string | number>} params Paramètres éventuels du message.
	 * @returns {string} Message localisé.
	 */
	function batchMessage(key: string, params: Record<string, string | number> = {}): string {
		const translator = Reflect.get(get(LL).batch, key) as
			| ((values?: Record<string, string | number>) => string)
			| undefined;
		return translator?.(params) ?? key;
	}

	/**
	 * Ouvre le menu d'actions sans ouvrir le workspace du batch.
	 * @param {MouseEvent} event Clic sur le bouton d'actions.
	 * @returns {void}
	 */
	function openActionsMenu(event: MouseEvent): void {
		event.stopPropagation();
		contextMenu?.show(event);
	}

	/**
	 * Exporte uniquement le batch sélectionné et ses projets.
	 * @param {MouseEvent} event Clic sur l'action d'export.
	 * @returns {Promise<void>} Promesse résolue après l'écriture du backup.
	 */
	async function exportBatch(event: MouseEvent): Promise<void> {
		if (event.button !== 0) return;
		await Exporter.backupBatch(batchDetail.id);
	}

	/**
	 * Dissout le batch confirmé en conservant ses projets séparément.
	 * @param {MouseEvent} event Clic sur l'action de dissolution.
	 * @returns {Promise<void>} Promesse résolue après la dissolution.
	 */
	async function dissolveBatch(event: MouseEvent): Promise<void> {
		if (event.button !== 0) return;
		const confirmed = await ModalManager.confirmModal(
			batchMessage('dissolveBatchConfirm', {
				name: batchDetail.name,
				count: batchDetail.projectCount
			})
		);
		if (confirmed) await BatchService.dissolve(batchDetail.id);
	}

	/**
	 * Supprime le batch confirmé et tous les projets qu'il contient.
	 * @param {MouseEvent} event Clic sur l'action de suppression.
	 * @returns {Promise<void>} Promesse résolue après la suppression.
	 */
	async function deleteBatch(event: MouseEvent): Promise<void> {
		if (event.button !== 0) return;
		const confirmed = await ModalManager.confirmModal(
			batchMessage('deleteBatchConfirm', {
				name: batchDetail.name,
				count: batchDetail.projectCount
			}) +
				'\n' +
				(await BatchService.load(batchDetail.id)).projects.map((p) => p.projectName).join('\n')
		);
		if (confirmed) await BatchService.delete(batchDetail.id);
	}
</script>

<svelte:window onclick={closeStatusMenu} />

<div
	class="group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-xl border border-[var(--border-color)] bg-secondary text-start shadow-[0_8px_32px_0_rgba(0,0,0,0.37)] backdrop-blur-[10px] transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl"
	data-batch-card={batchDetail.id}
>
	<div>
		{#if !isListView}
			<div
				class="grid aspect-video overflow-hidden rounded-t-lg bg-primary"
				class:grid-cols-2={covers.length > 1}
			>
				{#each covers as detail (detail.id)}<div class="relative min-h-0">
						<ProjectThumbnail {detail} />
					</div>
				{:else}<span class="material-icons place-self-center text-4xl!">layers</span>{/each}
			</div>
		{/if}

		<div class="relative mt-4 px-4 pb-4">
			<div class="flex flex-wrap items-start justify-between gap-2">
				<h3
					class="max-w-full truncate text-lg font-semibold text-[var(--text-accent)]"
					title={batchDetail.name}
				>
					{batchDetail.name}
				</h3>
				<div class="relative z-20">
					<button
						class="flex items-center min-h-7 text-xs"
						type="button"
						data-batch-status
						aria-expanded={showStatusMenu}
						onclick={toggleStatusMenu}
					>
						<span
							class="me-2 inline-block h-3 w-3 rounded-full"
							style={`background-color: ${batchDetail.status.color}`}
						></span>
						{getStatusLabel(batchDetail.status, get(LL))}
					</button>
					{#if showStatusMenu}
						<ul
							class="absolute end-0 top-full z-20 mt-1 w-40 rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] py-1 shadow-xl backdrop-blur-sm"
							onclick={(event) => event.stopPropagation()}
						>
							{#each statuses as status (status.status)}
								<li>
									<button
										class="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-white/5"
										type="button"
										data-batch-status-option={status.status}
										onclick={() => selectStatus(status)}
									>
										<span class="h-3 w-3 rounded-full" style={`background-color: ${status.color}`}
										></span>
										{getStatusLabel(status, get(LL))}
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			</div>
			{#if isListView}
				<span
					class="mt-2 inline-block rounded-full border border-[var(--accent-primary)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-primary)]"
				>
					{$LL.batch.batch()}
				</span>
			{/if}
			<p class="mt-2 text-xs text-[var(--text-secondary)]">
				{batchDetail.kind === 'speech' ? $LL.home.speakerLabel() : $LL.home.reciterLabel()}
				<span class="font-semibold">
					{batchDetail.reciter ??
						(batchDetail.projectCount === 0
							? $LL.home.library.unassigned()
							: batchDetail.kind === 'speech'
								? $LL.home.library.speakers()
								: $LL.batch.multipleReciters())}
				</span>
			</p>
			<p class="mt-1 flex items-center gap-1 text-xs text-[var(--text-secondary)]">
				<span class="material-icons-outlined text-sm">inventory_2</span>
				{$LL.batch.projectsCount({ count: batchDetail.projectCount })}
			</p>
		</div>
	</div>

	<div class="mt-auto border-t border-[var(--border-color)] px-4 pb-4 pt-3">
		<div
			class="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs text-[var(--text-secondary)]"
		>
			<span>{$LL.home.createdLabel()} {batchDetail.createdAt.toLocaleDateString()}</span>
			<span>{$LL.home.updatedLabel()} {batchDetail.updatedAt.toLocaleDateString()}</span>
		</div>
		<div class="flex items-center gap-2">
			<button
				class="flex-grow after:absolute after:inset-0 after:z-1"
				type="button"
				aria-label={`${$LL.home.openProject()} ${batchDetail.name}`}
				onclick={openBatch}
			>
				<!-- Le filtre reste sur le libellé pour conserver la zone de clic sur toute la carte. -->
				<span
					class="btn-accent relative z-10 flex min-h-10 items-center justify-center py-2 text-xs hover:brightness-[1.09]"
					>{$LL.home.openProject()}</span
				>
			</button>
			<button
				class="btn btn-secondary btn-sm relative z-10 flex min-h-10 min-w-10 justify-center items-center p-1.5"
				type="button"
				data-batch-actions
				aria-label={batchMessage('batchActions')}
				aria-haspopup="menu"
				onclick={openActionsMenu}
			>
				<span class="material-icons-outlined text-sm">more_horiz</span>
			</button>
		</div>
	</div>
</div>

<ContextMenu bind:this={contextMenu}>
	<Item onclick={exportBatch}
		><div class="btn-icon">
			<span class="material-icons-outlined me-1 text-sm">file_download</span>{batchMessage(
				'exportBatch'
			)}
		</div></Item
	>
	<Item onclick={dissolveBatch}
		><div class="btn-icon">
			<span class="material-icons-outlined me-1 text-sm">call_split</span>{batchMessage(
				'dissolveBatch'
			)}
		</div></Item
	>
	<Item onclick={deleteBatch}
		><div class="btn-icon danger-color">
			<span class="material-icons-outlined me-1 text-sm">delete</span>{batchMessage('deleteBatch')}
		</div></Item
	>
</ContextMenu>
