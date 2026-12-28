<script lang="ts">
	import Exporter from '$lib/services/export/Exporter';
	import toast from 'svelte-5-french-toast';
	import { display } from '$lib/runes/display.svelte';
	import { withSelectedFile } from '$lib/platform/files';
	import { fade } from 'svelte/transition';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import { isTauri } from '@tauri-apps/api/core';
	import { open } from '@tauri-apps/plugin-dialog';
	import { readTextFile } from '@tauri-apps/plugin-fs';

	import type { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
	import type { DurationWithMs } from '$lib/types/common';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { Status } from '$lib/classes/project/Status';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { VersionService } from '$lib/services/app/VersionService.svelte';
	import HomePrompts from './HomePrompts.svelte';
	import { changeProjectDetail } from './changeProjectDetail';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { BatchService } from '$lib/services/batch/BatchService';

	import ModalManager from '../modals/ModalManager';
	import Icon from '../shared/Icon.svelte';
	import CollapsedPanel from '../projectEditor/CollapsedPanel.svelte';
	import ResizableDivider from '../projectEditor/ResizableDivider.svelte';
	import { workspaceMedia } from '$lib/i18n/touchTimeline';
	import ContextMenu from '../shared/ContextMenu.svelte';
	import Item from '../shared/MenuItem.svelte';
	import LegacyMigration from './LegacyMigration.svelte';
	import Welcome from './Welcome.svelte';
	import type { ProjectKind } from '$lib/classes/project/Project';
	import Footer from './Footer.svelte';
	import FilterMenu from './FilterMenu.svelte';
	import SortMenu from './SortMenu.svelte';
	import ProjectDetailCard from './ProjectDetailCard.svelte';
	import ProjectDetailCardSkeleton from './ProjectDetailCardSkeleton.svelte';
	import ProjectExplorerSidebar from './ProjectExplorerSidebar.svelte';
	import BatchImportPage from '../batch/BatchImportPage.svelte';
	import BatchDetailCard from '../batch/BatchDetailCard.svelte';
	import CreateProjectModal from './modals/CreateProjectModal.svelte';
	import {
		ALL_PROJECTS_SELECTION,
		filterProjectsForSelection,
		filterStandaloneProjects,
		type ExplorerSelection,
		type HomeSortProperty
	} from './homeExplorer';
	import {
		getDragPointerPosition,
		getExplorerNodeIdFromElement,
		getExplorerSelectionFromElement,
		type DragPointer
	} from './dragUtils';

	let creation = $state<ProjectKind | 'batch'>();

	// Etats pour les menus de filtrage et tri
	let filterMenuVisible = $state(false);
	let sortMenuVisible = $state(false);

	// Etat du drag interne homepage -> explorateur
	let draggingProjectId = $state<number | null>(null);
	let draggingProject = $state<ProjectDetail | null>(null);
	let activeDropNodeId = $state<string | null>(null);
	let dragOrigin: DragPointer | undefined;
	let dragPointer = $state<DragPointer>({ x: 0, y: 0 });

	// Pagination locale de la liste visible
	let currentPage = $state(1);
	const compact = $derived(display.compact);
	let explorerSelection = $state<ExplorerSelection>(ALL_PROJECTS_SELECTION);
	let currentSortProperty = $state<HomeSortProperty>('updatedAt');
	let isSortAscending = $state(false);
	let isExplorerVisible = $state(true);
	let homePreferencesInitialized = $state(false);

	let loading = $state(true);
	let migration = $state<'auto' | 'manual' | null>(null);
	$effect(() => {
		const request = globalState.uiState.searchPanel;
		if (request === 'migration') migration = 'manual';
		if (request === 'newSpeech') create('speech');
		if (request === 'explorer' || request === 'people') isExplorerVisible = true;
		if (request === 'newProject') create('recitation');
		if (request === 'newBatch') newBatchButtonClick();
	});
	let filterKind = $state<ProjectKind | 'all'>('all');
	let creationMenu = $state<ReturnType<typeof ContextMenu>>();
	const sortLabel = $derived(
		{
			updatedAt: $LL.home.lastUpdated(),
			createdAt: $LL.home.createdAt(),
			name: $LL.common.name(),
			duration: $LL.home.duration(),
			reciter: $LL.home.library.people(),
			surah: $LL.editor.surah()
		}[currentSortProperty]
	);
	const prefs = $derived(globalState.settings?.persistentUiState);
	const explorerMax = $derived(Math.min(480, Math.round(display.width * 0.36)));
	const explorerWidth = $derived(
		prefs?.homeExplorerWidth
			? Math.max(220, Math.min(explorerMax, prefs.homeExplorerWidth))
			: Math.max(225, Math.min(280, Math.round(display.width * 0.174)))
	);
	const list = $derived(prefs?.projectCardView === 'list');
	const projects = $derived(filterStandaloneProjects(globalState.userProjectsDetails));
	const batches = $derived(globalState.userBatchDetails);
	const empty = $derived(!globalState.userProjectsDetails.length && !batches.length);
	const batchView = $derived(explorerSelection.kind === 'batches');
	const query = $derived(globalState.uiState.searchQuery.trim());
	const statuses = $derived(globalState.uiState.selectedStatuses);
	const filtered = $derived(statuses.length !== Status.getAllStatuses().length);
	const title = $derived(
		'reciter' in explorerSelection
			? ['not set', 'Unknown speaker'].includes(explorerSelection.reciter)
				? $LL.home.library.unassigned()
				: explorerSelection.reciter
			: batchView
				? $LL.editor.batches()
				: explorerSelection.kind === 'starred'
					? $LL.home.library.starred()
					: $LL.home.allProjects()
	);

	/** Ouvre le formulaire dans le mode choisi.
	 * @param {ProjectKind} kind Nature du projet.
	 * @returns {void} */
	function create(kind: ProjectKind) {
		creation = kind;
	}

	/**
	 * Ouvre la création de batch au-dessus de la bibliothèque.
	 * @returns {void}
	 */
	function newBatchButtonClick(): void {
		creation = 'batch';
	}

	/**
	 * Bascule l'affichage du menu de filtrage.
	 */
	function toggleFilterMenu() {
		filterMenuVisible = !filterMenuVisible;
		sortMenuVisible = false;
	}

	/**
	 * Bascule l'affichage du menu de tri.
	 */
	function toggleSortMenu() {
		sortMenuVisible = !sortMenuVisible;
		filterMenuVisible = false;
	}

	/**
	 * Applique le filtre de statut global.
	 */
	function handleFilter(statuses: Status[]) {
		globalState.uiState.selectedStatuses = statuses;
	}

	/**
	 * Narrow helper used by the sort routine for custom duration objects.
	 */
	function hasDurationMs(value: unknown): value is DurationWithMs {
		return (
			typeof value === 'object' &&
			value !== null &&
			'ms' in value &&
			typeof (value as DurationWithMs).ms === 'number'
		);
	}

	function sortProjects(projects: ProjectDetail[]): ProjectDetail[] {
		return [...projects].sort((a, b) => {
			if (currentSortProperty === 'surah') {
				const surahA = a.getProminentSurah();
				const surahB = b.getProminentSurah();
				if (surahA === null && surahB === null) return 0;
				if (surahA === null) return 1;
				if (surahB === null) return -1;
				return isSortAscending ? surahA - surahB : surahB - surahA;
			}

			let valueA: string | number | Date | DurationWithMs | null = a[currentSortProperty];
			let valueB: string | number | Date | DurationWithMs | null = b[currentSortProperty];
			if (valueA === null && valueB === null) return 0;
			if (valueA === null) return isSortAscending ? -1 : 1;
			if (valueB === null) return isSortAscending ? 1 : -1;

			if (valueA instanceof Date && valueB instanceof Date) {
				valueA = valueA.getTime();
				valueB = valueB.getTime();
			} else if (hasDurationMs(valueA) && hasDurationMs(valueB)) {
				valueA = valueA.ms;
				valueB = valueB.ms;
			} else if (typeof valueA === 'string' && typeof valueB === 'string') {
				valueA = valueA.toLowerCase();
				valueB = valueB.toLowerCase();
			}

			if (valueA < valueB) return isSortAscending ? -1 : 1;
			if (valueA > valueB) return isSortAscending ? 1 : -1;
			return 0;
		});
	}

	function handleSort(property: HomeSortProperty, ascending: boolean) {
		currentSortProperty = property;
		isSortAscending = ascending;
	}

	/**
	 * Sauvegarde les préférences de tri et d'explorer dans les settings pour les réappliquer au prochain chargement de la page
	 */
	function persistHomePreferences() {
		if (!globalState.settings || !homePreferencesInitialized) return;

		globalState.settings.persistentUiState.homeSortProperty = currentSortProperty;
		globalState.settings.persistentUiState.homeSortAscending = isSortAscending;
		globalState.settings.persistentUiState.homeExplorerSelection = explorerSelection;
		globalState.settings.persistentUiState.homeExplorerVisible = isExplorerVisible;
		Settings.save();
	}

	/**
	 * Centralizes explorer navigation so desktop and mobile stay in sync.
	 */
	function selectExplorerNode(selection: ExplorerSelection) {
		explorerSelection = selection;
		filterKind = 'all';
		globalState.uiState.searchQuery = '';
		globalState.uiState.selectedStatuses = Status.getAllStatuses();
		currentPage = 1;
	}

	function clearDragState() {
		dragOrigin = undefined;
		draggingProjectId = null;
		draggingProject = null;
		activeDropNodeId = null;
	}

	/**
	 * Tracks the pointer-driven drag preview and the explorer node currently hovered.
	 */
	function handlePointerMove(event: PointerEvent) {
		if (!draggingProject) return;

		if (dragOrigin) {
			if (Math.hypot(event.clientX - dragOrigin.x, event.clientY - dragOrigin.y) < 5) return;
			dragOrigin = undefined;
			draggingProjectId = draggingProject.id;
		}
		dragPointer = getDragPointerPosition(event);

		const elementUnderPointer = document.elementFromPoint(event.clientX, event.clientY);
		activeDropNodeId = getExplorerNodeIdFromElement(elementUnderPointer);
	}

	/**
	 * Resolves the hovered explorer node on pointer release and applies the move if possible.
	 */
	async function handlePointerUp(event: PointerEvent) {
		if (!draggingProject) return;

		const targetSelection = getExplorerSelectionFromElement(
			document.elementFromPoint(event.clientX, event.clientY)
		);

		if (draggingProjectId !== null && targetSelection) {
			await handleProjectDrop(targetSelection);
		} else {
			clearDragState();
		}
	}

	/**
	 * Initializes the ephemeral drag state shared by the card list and the explorer sidebar.
	 */
	function startProjectDrag(project: ProjectDetail, event: PointerEvent) {
		draggingProject = project;
		dragOrigin = getDragPointerPosition(event);
		activeDropNodeId = null;
	}

	/** Réaffecte le projet dans son mode d'origine.
	 * @param {ExplorerSelection} target Personne sous le pointeur.
	 * @returns {Promise<void>} Persistance du résumé. */
	async function handleProjectDrop(target: ExplorerSelection) {
		const project = draggingProject;
		clearDragState();
		if (project && 'reciter' in target && target.kind === project.kind) {
			await changeProjectDetail(project.id, { reciter: target.reciter });
		}
	}

	const selected = $derived(filterProjectsForSelection(projects, explorerSelection));
	const matching = $derived(
		sortProjects(
			selected.filter(
				(p) =>
					(filterKind === 'all' || filterKind === p.kind) &&
					statuses.some((s) => s.status === p.status.status) &&
					(!query || p.matchSearchQuery(query))
			)
		)
	);
	const matchingBatches = $derived(
		batches.filter(
			(b) =>
				statuses.some((s) => s.status === b.status.status) &&
				(!query || (b.name + ' ' + (b.reciter ?? '')).toLowerCase().includes(query.toLowerCase()))
		)
	);
	const canResume = $derived(
		explorerSelection.kind === 'all' &&
			!query &&
			!filtered &&
			filterKind === 'all' &&
			currentSortProperty === 'updatedAt' &&
			!isSortAscending
	);
	const resume = $derived(
		canResume ? matching.find((p) => p.id === prefs?.homeResumeId) : undefined
	);
	const featured = $derived(prefs?.homeResumeCollapsed ? undefined : resume);
	const cards = $derived(featured ? matching.filter((p) => p !== featured) : matching);
	const count = $derived(batchView ? matchingBatches.length : matching.length);
	const pageSize = $derived(list ? 12 : compact ? 16 : 24);
	const totalPages = $derived(
		Math.max(1, Math.ceil((batchView ? matchingBatches.length : cards.length) / pageSize))
	);
	const start = $derived((currentPage - 1) * pageSize);
	let content = $state<HTMLElement>();
	let selectedIds = $state<number[]>([]);
	let selectionMenu = $state<ReturnType<typeof ContextMenu>>();
	const pageCards = $derived(cards.slice(start, start + pageSize));
	const selection = $derived(
		(featured ? [featured, ...pageCards] : pageCards).filter((p) => selectedIds.includes(p.id))
	);
	const allStarred = $derived(selection.every((p) => p.starred));

	$effect(() => {
		void pageCards;
		void batchView;
		selectedIds = [];
	});

	/**
	 * Applique une action aux projets visibles sélectionnés à l'ouverture du menu.
	 * @param {'star' | 'export' | 'delete'} action Action demandée.
	 * @returns {Promise<void>} Fin du traitement de la sélection.
	 */
	async function applySelection(action: 'star' | 'export' | 'delete'): Promise<void> {
		const targets = selection;
		if (targets.length < 2) return;
		const removeStars = allStarred;
		if (
			action === 'delete' &&
			!(await ModalManager.confirmModal(
				$LL.batch.deleteSelectedProjectsConfirm({ count: targets.length }) +
					'\n' +
					targets.map((p) => p.name).join('\n')
			))
		)
			return;
		selectedIds = [];
		try {
			if (action === 'delete') {
				await ProjectService.deleteMany(targets.map((p) => p.id));
				return;
			}
			for (const project of targets) {
				if (action === 'export') {
					await Exporter.exportProjectData(
						await ProjectService.load(project.id),
						`qurancaption_project_${project.name}_${project.id}`
					);
				} else if (project.starred === removeStars) {
					await changeProjectDetail(project.id, 'toggleStar');
				}
			}
		} catch (error) {
			toast.error(error instanceof Error ? error.message : String(error));
		}
	}

	$effect(() => {
		if (loading) return;
		if ('reciter' in explorerSelection && !selected.length)
			explorerSelection = ALL_PROJECTS_SELECTION;
	});
	$effect(() => {
		const settings = globalState.settings;
		if (!settings || homePreferencesInitialized) return;

		// Set les préférences de l'utilisateur ou ceux par défaut si premier lancement
		currentSortProperty = settings.persistentUiState.homeSortProperty ?? 'updatedAt';
		isSortAscending = settings.persistentUiState.homeSortAscending ?? false;
		explorerSelection = settings.persistentUiState.homeExplorerSelection ?? ALL_PROJECTS_SELECTION;
		isExplorerVisible = settings.persistentUiState.homeExplorerVisible ?? true;
		homePreferencesInitialized = true;
	});

	$effect(() => {
		// Toute modification de recherche ou de mode d'affichage repart de la première page.
		if (query && compact) content?.scrollTo(0, 0);
		void filterKind;
		void statuses.length;
		void currentSortProperty;
		void isSortAscending;
		void globalState.settings?.persistentUiState.projectCardView;
		currentPage = 1;
	});

	$effect(() => {
		// Empêche une page courante invalide après filtre, recherche ou resize.
		if (currentPage > totalPages) {
			currentPage = totalPages;
		}
	});

	$effect(() => {
		void currentSortProperty;
		void isSortAscending;
		void explorerSelection;
		void isExplorerVisible;
		persistHomePreferences();
	});

	onMount(() => {
		window.addEventListener('pointercancel', clearDragState);
		window.addEventListener('pointermove', handlePointerMove);
		window.addEventListener('pointerup', handlePointerUp);

		return () => {
			window.removeEventListener('pointercancel', clearDragState);
			window.removeEventListener('pointermove', handlePointerMove);
			window.removeEventListener('pointerup', handlePointerUp);
		};
	});

	onMount(() => {
		void VersionService.init();
	});
	onMount(async () => {
		try {
			await Promise.all([
				globalState.userProjectsDetails.length
					? undefined
					: ProjectService.loadUserProjectsDetails(),
				BatchService.loadUserBatchesDetails()
			]);
			if (!projects.length && batches.length) explorerSelection = { kind: 'batches' };
		} finally {
			if (isTauri() && !localStorage.getItem('migration-v4')) migration = 'auto';
			loading = false;
		}
	});

	async function importProject() {
		// Open a dialog
		const files = await open({
			multiple: true,
			directory: false
		});

		if (!files) return;

		for (let index = 0; index < files.length; index++) {
			try {
				await withSelectedFile(files[index], async (filePath) => {
					// Certains fournisseurs Android placent le numéro du doublon après l'extension.
					if (/\.qc(?:\s+\(\d+\))*(?:\.zip(?:\s+\(\d+\))*)?$/i.test(filePath)) {
						await ProjectService.importProjectPackage(filePath);
					} else {
						const json = JSON.parse((await readTextFile(filePath)).toString());
						if (
							json &&
							typeof json === 'object' &&
							!Array.isArray(json) &&
							'projects' in json &&
							'batches' in json
						) {
							await BatchService.restoreBackup(json);
						} else {
							await ProjectService.importProject(json);
						}
					}
				});
			} catch (error) {
				ModalManager.errorModal(
					get(LL).home.errorImportingProject(),
					get(LL).home.projectFileInvalid(),
					JSON.stringify(error, Object.getOwnPropertyNames(error))
				);
			}
		}

		await Promise.all([
			ProjectService.loadUserProjectsDetails(),
			BatchService.loadUserBatchesDetails()
		]);
		selectExplorerNode(projects.length ? ALL_PROJECTS_SELECTION : { kind: 'batches' });
	}
</script>

<svelte:window
	onpointerdown={(e) => {
		if (
			selectedIds.length &&
			e.target instanceof Element &&
			!e.target.closest('[data-project-card], .context-menu')
		)
			selectedIds = [];
	}}
	onkeydown={(e) => {
		if (e.key === 'Escape') {
			selectedIds = [];
			sortMenuVisible = false;
			filterMenuVisible = false;
			clearDragState();
		}
	}}
/>
{#if migration}
	<LegacyMigration automatic={migration === 'auto'} close={() => (migration = null)} />
{:else if loading && !globalState.userProjectsDetails.length}
	<div class="library flex h-full overflow-hidden motion-safe:animate-pulse" aria-busy="true">
		{#if !compact && isExplorerVisible}
			<div class="shrink-0 border-e border-color px-[13px]" style:width={explorerWidth + 'px'}>
				<div class="grid gap-[3px] py-[22px] border-b border-color">
					{#each Array(3) as _, i (i)}
						<div class="h-[39px] rounded-lg bg-current/10"></div>
					{/each}
				</div>
				<div class="h-3 w-24 rounded bg-current/10 mt-6 mb-3"></div>
				{#each Array(6) as _, i (i)}
					<div class="flex items-center gap-3 h-[43px] px-2">
						<div class="size-[26px] rounded-full bg-current/10"></div>
						<div class="h-3 rounded bg-current/10 w-1/2"></div>
					</div>
				{/each}
			</div>
		{/if}
		<div class="content min-w-0 flex-1 max-lg:flex flex-col">
			<div class="heading flex items-center">
				<div class="h-6 w-40 rounded-md bg-current/10"></div>
				<div class="ms-auto flex gap-2 shrink-0">
					<div class="w-9 lg:w-24 rounded-lg bg-current/10"></div>
					<div class="w-32 lg:w-40 h-[35px] lg:h-[38px] rounded-lg bg-current/10"></div>
				</div>
			</div>
			{#if compact}
				<div class="grid grid-cols-4 gap-2 pb-[10px] mb-4 border-b border-color">
					{#each Array(4) as _, i (i)}
						<div class="h-[34px] rounded-lg bg-current/10"></div>
					{/each}
				</div>
			{/if}
			{#if canResume && prefs?.homeResumeId != null && !prefs.homeResumeCollapsed}
				<div
					class="skeleton-resume shrink-0 flex flex-col justify-center gap-3 px-4 lg:px-10 rounded-xl bg-current/5"
				>
					<div class="h-2.5 w-28 rounded bg-current/10"></div>
					<div class="h-5 lg:h-8 w-1/2 max-w-80 rounded bg-current/10"></div>
					<div class="h-3 w-2/5 max-w-60 rounded bg-current/10"></div>
					<div class="mt-1 h-8 w-24 rounded-lg bg-current/10"></div>
				</div>
			{/if}
			<div class="tools flex justify-between h-8 shrink-0">
				<div class="flex gap-2 w-1/2 max-w-64">
					<div class="w-1/4 rounded-lg bg-current/10"></div>
					<div class="flex-1 rounded-lg bg-current/10"></div>
					<div class="w-1/3 rounded-lg bg-current/10"></div>
				</div>
				<div class="w-1/3 max-w-56 rounded-lg bg-current/10"></div>
			</div>
			<div class="cards" class:list>
				<ProjectDetailCardSkeleton isListView={list} count={pageSize} />
			</div>
		</div>
	</div>
{:else if empty && !prefs?.homeWelcomeDismissed}
	<Welcome
		{create}
		{importProject}
		migrate={() => (migration = 'manual')}
		openHome={() => {
			if (!prefs) return;
			prefs.homeWelcomeDismissed = true;
			selectExplorerNode(ALL_PROJECTS_SELECTION);
			void Settings.save();
		}}
	/>
{:else}
	{#snippet sidebar()}
		<ProjectExplorerSidebar
			{projects}
			selection={explorerSelection}
			batches={batches.length}
			{compact}
			{activeDropNodeId}
			onSelectionChange={selectExplorerNode}
			collapse={() => (isExplorerVisible = false)}
			newBatch={newBatchButtonClick}
		/>
	{/snippet}
	<ContextMenu bind:this={selectionMenu}>
		<Item onclick={() => applySelection('star')}
			>{allStarred ? $LL.home.library.unstar() : $LL.home.library.star()} ({selection.length})</Item
		>
		<Item onclick={() => applySelection('export')}>{$LL.common.export()} ({selection.length})</Item>
		<Item onclick={() => applySelection('delete')}
			><span class="danger-color">{$LL.common.delete()} ({selection.length})</span></Item
		>
	</ContextMenu>
	<div class="library flex h-full" style:--explorer-width={explorerWidth + 'px'}>
		{#if !compact}
			{#if isExplorerVisible}
				{@render sidebar()}
				{#if prefs}
					<ResizableDivider
						orientation="vertical"
						onMinimize={() => (isExplorerVisible = false)}
						bind:value={prefs.homeExplorerWidth}
						displayedValue={explorerWidth}
						min={220}
						max={explorerMax}
					/>
				{/if}
			{:else}
				<CollapsedPanel
					icon="folder"
					label={$workspaceMedia.left()}
					title={$LL.home.expand()}
					onclick={() => (isExplorerVisible = true)}
				/>
			{/if}
		{/if}
		<div
			class="content flex min-w-0 flex-1 flex-col overflow-y-auto *:shrink-0"
			bind:this={content}
		>
			<div class="heading flex items-center">
				<h1 {title}>{title}</h1>
				<span class="count">{count}</span>
				<div class="flex items-center ms-auto gap-2 shrink-0">
					{#if batchView}
						<button class="primary" onclick={newBatchButtonClick}
							><Icon name="Plus" />{$LL.batch.newBatch()}</button
						>
					{:else}
						<button
							class="secondary"
							title={$LL.home.importProject()}
							aria-label={$LL.home.importProject()}
							onclick={importProject}
							><Icon name="Upload" />{#if !compact}{$LL.home.library.importAction()}{/if}</button
						>
						<div class="split flex">
							<button class="primary" onclick={() => create('recitation')}
								><Icon name="Plus" />{$LL.home.newProject()}</button
							>
							<button
								class="primary"
								aria-label={$LL.common.actions()}
								onclick={(e) => creationMenu?.show(e)}><Icon name="ChevronDown" size={14} /></button
							>
							<ContextMenu bind:this={creationMenu}>
								<Item onclick={() => create('recitation')}>{$LL.home.recitation()}</Item>
								<Item onclick={() => create('speech')}>{$LL.home.speech()}</Item>
								<Item onclick={newBatchButtonClick}>{$LL.batch.newBatch()}</Item>
								<Item onclick={() => (migration = 'manual')}>{$LL.home.migration.entry()}</Item>
							</ContextMenu>
						</div>
					{/if}
				</div>
			</div>
			{#if compact}{@render sidebar()}{/if}
			{#if !batchView}
				<div class={compact && query ? 'hidden' : 'contents'}><HomePrompts /></div>
			{/if}
			{#if featured && currentPage === 1}
				<ProjectDetailCard
					projectDetail={featured}
					featured
					draggable={!compact && isExplorerVisible}
					isActiveDrag={draggingProjectId === featured.id}
					bind:selectedIds
					{selectionMenu}
					onProjectDragStart={startProjectDrag}
				/>
			{/if}
			<div class="tools flex items-center justify-between">
				{#if !batchView}
					<div class="flex tabs">
						{#each ['all', 'recitation', 'speech'] as const as kind (kind)}
							<button class:active={filterKind === kind} onclick={() => (filterKind = kind)}
								>{kind === 'all'
									? $LL.common.all()
									: kind === 'speech'
										? $LL.home.library.speechTab()
										: $LL.home.library.recitations()}</button
							>
						{/each}
					</div>
				{/if}
				<div class="flex items-center ms-auto controls">
					{#if resume && !featured}
						<button
							title={$LL.home.library.continueEditing()}
							onclick={() => {
								if (prefs) {
									prefs.homeResumeCollapsed = false;
									currentPage = 1;
									void Settings.save();
								}
							}}><Icon name="RotateCcw" /></button
						>
					{/if}
					{#if !batchView}
						<div class="relative">
							<button class="sort-button" title={$LL.home.sortBy()} onclick={toggleSortMenu}
								><span class="material-icons-outlined text-lg!">sort</span
								>{#if !compact}{sortLabel}<Icon name="ChevronDown" size={13} />{/if}</button
							>
							<SortMenu
								bind:isVisible={sortMenuVisible}
								currentProperty={currentSortProperty}
								ascending={isSortAscending}
								onSort={handleSort}
							/>
						</div>
					{/if}
					<div class="relative">
						<button
							class="filter-button"
							class:active={filtered}
							title={$LL.home.filterByStatus()}
							onclick={toggleFilterMenu}><Icon name="SlidersHorizontal" /></button
						>
						<FilterMenu
							bind:isVisible={filterMenuVisible}
							bind:selectedStatuses={globalState.uiState.selectedStatuses}
							onFilter={handleFilter}
						/>
					</div>
					{#each ['grid', 'list'] as const as view (view)}
						{#if !compact || list !== (view === 'list')}
							<button
								class="view-button"
								title={view === 'list' ? $LL.home.library.listView() : $LL.home.library.gridView()}
								class:active={!compact && list === (view === 'list')}
								onclick={() => {
									if (prefs) {
										prefs.projectCardView = view;
										void Settings.save();
									}
								}}><Icon name={view === 'list' ? 'List' : 'LayoutGrid'} /></button
							>
						{/if}
					{/each}
				</div>
			</div>
			{#if (!compact && query) || filtered}
				<button
					class="mb-3 text-accent-primary gap-2 max-w-full"
					onclick={() => {
						globalState.uiState.searchQuery = '';
						globalState.uiState.selectedStatuses = Status.getAllStatuses();
					}}
					><span class="truncate">{query}</span>{#if filtered}{$LL.home.statusesSelected({
							count: statuses.length,
							total: Status.getAllStatuses().length
						})}{/if}<Icon name="X" size={14} /></button
				>
			{/if}
			{#if empty && explorerSelection.kind === 'all' && !query && !filtered && filterKind === 'all'}
				<p class="text-secondary text-center py-16">{$LL.home.library.noProjects()}</p>
			{:else if !count}
				<div class="grid justify-items-center gap-4 py-16">
					<h2>
						{query || filtered || filterKind !== 'all'
							? $LL.home.library.noMatches()
							: batchView
								? $LL.home.library.noBatches()
								: explorerSelection.kind === 'starred'
									? $LL.home.library.noStars()
									: $LL.home.library.noMatches()}
					</h2>
					<button class="secondary" onclick={() => selectExplorerNode(ALL_PROJECTS_SELECTION)}
						>{$LL.home.library.showAll()}</button
					>
				</div>
			{:else}
				<div class="cards" class:list>
					{#if batchView}
						{#each matchingBatches.slice(start, start + pageSize) as batchDetail (batchDetail.id)}
							<BatchDetailCard {batchDetail} />
						{/each}
					{:else}
						{#each pageCards as projectDetail (projectDetail.id)}
							<ProjectDetailCard
								{projectDetail}
								draggable={!compact && isExplorerVisible}
								isActiveDrag={draggingProjectId === projectDetail.id}
								bind:selectedIds
								{selectionMenu}
								onProjectDragStart={startProjectDrag}
							/>
						{/each}
					{/if}
				</div>
			{/if}
			<div class="flex justify-center py-6">
				{#if totalPages > 1}
					<div
						class="flex h-10 items-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] px-2 text-sm text-[var(--text-secondary)]"
					>
						<button
							class="btn-icon flex h-8 w-8 items-center justify-center rounded-lg disabled:cursor-not-allowed disabled:opacity-50"
							type="button"
							disabled={currentPage === 1}
							onclick={() => {
								currentPage--;
								content?.scrollTo(0, 0);
							}}
							title={$LL.home.previousPage()}
						>
							<span class="material-icons-outlined rtl-mirror text-base">chevron_left</span>
						</button>
						<span class="min-w-16 text-center text-[var(--text-primary)]">
							{currentPage} / {totalPages}
						</span>
						<button
							class="btn-icon flex h-8 w-8 items-center justify-center rounded-lg disabled:cursor-not-allowed disabled:opacity-50"
							type="button"
							disabled={currentPage === totalPages}
							onclick={() => {
								currentPage++;
								content?.scrollTo(0, 0);
							}}
							title={$LL.home.nextPage()}
						>
							<span class="material-icons-outlined rtl-mirror text-base">chevron_right</span>
						</button>
					</div>
				{/if}
			</div>
			<Footer />
		</div>
	</div>
{/if}
{#if draggingProject && draggingProjectId !== null}
	<div
		class="pointer-events-none fixed left-0 top-0 z-50 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]/92 px-3 py-2 shadow-2xl backdrop-blur-md"
		style={`transform: translate(${dragPointer.x}px, ${dragPointer.y}px) translate(-50%, -50%);`}
	>
		<p class="max-w-56 truncate text-sm font-semibold text-[var(--text-primary)]">
			{draggingProject.name}
		</p>
		<p class="mt-1 text-xs text-[var(--text-secondary)]">
			{draggingProject.reciter}
		</p>
	</div>
{/if}

{#if creation}
	<div class="modal-wrapper creation" transition:fade>
		{#if creation === 'batch'}
			<BatchImportPage close={() => (creation = undefined)} />
		{:else}
			<CreateProjectModal kind={creation} close={() => (creation = undefined)} />
		{/if}
	</div>
{/if}

<style>
	.library {
		font-size: 13px;
		letter-spacing: -0.24px;
		line-height: 1.45;
	}
	/* Laisser la barre de défilement accessible au bord du panneau. */
	.library > :global(.resizable-divider.vertical)::before {
		inset-inline-start: 0;
	}
	.content {
		padding: 26px clamp(22px, 2.4vw, 48px) 0;
	}
	.heading {
		gap: 11px;
		margin-bottom: 22px;
	}
	h1 {
		min-width: 0;
		overflow-wrap: anywhere;
		line-height: 1.15;
		font-size: 26px;
		font-weight: 700;
		letter-spacing: -0.9px;
	}
	.count {
		background: var(--bg-accent);
		padding: 3px 8px;
		border-radius: 6px;
		font-size: 12px;
	}
	button {
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}
	.primary,
	.secondary {
		height: 38px;
		gap: 8px;
		font-weight: 600;
		padding: 0 14px;
		border-radius: 8px;
	}
	.primary {
		background: var(--accent-primary);
		color: #061422;
	}
	.secondary {
		background: var(--bg-secondary);
		border: 1px solid var(--border-color);
	}
	.split button:first-child {
		border-start-end-radius: 0;
		border-end-end-radius: 0;
	}
	.split button + button {
		border-start-start-radius: 0;
		border-end-start-radius: 0;
		border-inline-start: 1px solid #0006;
		padding: 0 10px;
	}
	.tools {
		margin: 22px 0 16px;
	}
	.tools button {
		min-height: 32px;
		padding: 0 9px;
		border-radius: 7px;
		gap: 8px;
		color: var(--text-secondary);
	}
	.tabs {
		gap: 4px;
	}
	.tabs button {
		font-weight: 500;
		padding: 0 14px;
	}
	.controls {
		gap: 3px;
	}
	.controls button {
		font-size: 12px;
	}
	.tools .active,
	.tools button:hover,
	.secondary:hover {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	.skeleton-resume {
		height: clamp(195px, 15.8vw, 285px);
	}
	@media (max-width: 760px) {
		.skeleton-resume {
			height: 158px;
		}
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 235px), 1fr));
		gap: 26px 19px;
	}
	.cards.list {
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
	}
	.creation {
		inset: 0;
		padding: 0;
		background: #01060d99;
		backdrop-filter: blur(6px);
	}
	@media (max-width: 1023px) and (pointer: coarse) {
		.content {
			scrollbar-width: none;
		}
		.content::-webkit-scrollbar {
			width: 0;
		}
	}
	@media (max-width: 1023px) {
		.content {
			padding: 18px 15px 0;
		}
		.heading {
			margin-bottom: 15px;
			gap: 6px;
		}
		h1 {
			font-size: clamp(16px, 5vw, 21px);
		}
		.count {
			font-size: 10px;
			padding: 2px 6px;
		}
		.primary,
		.secondary {
			height: 35px;
			font-size: 12px;
			gap: 4px;
			padding: 0 9px;
		}
		.split button + button {
			padding: 0 6px;
		}
		.tools {
			margin: 14px 0 11px;
			gap: 2px;
		}
		.tools button {
			font-size: 12px;
			padding: 0 7px;
		}
		.tabs {
			gap: 0;
			min-width: 0;
			overflow-x: auto;
		}
		.cards {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: 18px 12px;
		}
	}
	@media (max-width: 570px) {
		.cards {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 400px) {
		.count {
			display: none;
		}
		.tools button {
			padding: 0 5px;
		}
		.content {
			padding-inline: 12px;
		}
		h1 {
			font-size: 18px;
		}
	}
</style>
