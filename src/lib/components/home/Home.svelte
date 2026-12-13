<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { isAndroid, isWindows } from '$lib/platform/capabilities';
	import { invoke } from '@tauri-apps/api/core';
	import { withSelectedFile } from '$lib/platform/files';
	import { fade } from 'svelte/transition';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import { open } from '@tauri-apps/plugin-dialog';
	import { readTextFile } from '@tauri-apps/plugin-fs';

	import type { ProjectDetail } from '$lib/classes/ProjectDetail.svelte';
	import type { BatchDetail } from '$lib/classes';
	import type { DurationWithMs } from '$lib/types/common';
	import { globalState } from '$lib/runes/main.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { Status } from '$lib/classes/Status';
	import Settings from '$lib/classes/Settings.svelte';
	import FirstLaunchLanguageModal from './modals/FirstLaunchLanguageModal.svelte';
	import TourManager from '$lib/components/tour/TourManager';
	import { VersionService } from '$lib/services/VersionService.svelte';
	import { parseProjectsBackup, ProjectService } from '$lib/services/ProjectService';
	import MigrationService from '$lib/services/MigrationService';
	import { BatchService } from '$lib/services/batch/BatchService';
	import { AnalyticsService } from '$lib/services/AnalyticsService';

	import InputWithIcon from '../misc/InputWithIcon.svelte';
	import ModalManager from '../modals/ModalManager';
	import Footer from './Footer.svelte';
	import FilterMenu from './FilterMenu.svelte';
	import SortMenu from './SortMenu.svelte';
	import ProjectDetailCard from './ProjectDetailCard.svelte';
	import ProjectDetailCardSkeleton from './ProjectDetailCardSkeleton.svelte';
	import ProjectExplorerSidebar from './ProjectExplorerSidebar.svelte';
	import BatchDetailCard from '../batch/BatchDetailCard.svelte';
	import CreateProjectModal from './modals/CreateProjectModal.svelte';
	import MigrationFromV2Modal from './modals/MigrationFromV2Modal.svelte';
	import {
		ALL_PROJECTS_SELECTION,
		buildProjectExplorerTree,
		filterProjectsForSelection,
		filterStandaloneProjects,
		resolveDropTargetUpdate,
		type ExplorerSelection,
		type HomeSortProperty
	} from './homeExplorer';
	import {
		getDragPointerPosition,
		getExplorerNodeIdFromElement,
		getExplorerSelectionFromElement,
		type DragPointer
	} from './dragUtils';

	let migrationFromV2ModalVisibility = $state(false);
	let createNewProjectModalVisible = $state(false);

	// Etats pour les menus de filtrage et tri
	let filterMenuVisible = $state(false);
	let sortMenuVisible = $state(false);

	// Etat du drag interne homepage -> explorateur
	let draggingProjectId = $state<number | null>(null);
	let draggingProject = $state<ProjectDetail | null>(null);
	let activeDropNodeId = $state<string | null>(null);
	let dragPointer = $state<DragPointer>({ x: 0, y: 0 });

	// Pagination locale de la liste visible
	let currentPage = $state(1);
	const compact = $derived(display.compact);
	let explorerSelection = $state<ExplorerSelection>(ALL_PROJECTS_SELECTION);
	let currentSortProperty = $state<HomeSortProperty>('updatedAt');
	let isSortAscending = $state(false);
	let isExplorerVisible = $state(true);
	let compactExplorerOpen = $state(false);
	const explorerOpen = $derived(compact ? compactExplorerOpen : isExplorerVisible);
	let homePreferencesInitialized = $state(false);

	let promise: Promise<void | ProjectDetail[]> | undefined = $state(undefined);
	type SelectionBreadcrumbItem = {
		label: string;
		target?: ExplorerSelection;
	};
	type HomeCard =
		| { kind: 'project'; detail: ProjectDetail }
		| { kind: 'batch'; detail: BatchDetail };

	/**
	 * Affiche le popup pour créer un nouveau projet.
	 */
	function newProjectButtonClick() {
		createNewProjectModalVisible = true;
	}

	/**
	 * Ouvre la page complète d'import de batch.
	 * @returns {void}
	 */
	function newBatchButtonClick(): void {
		globalState.currentPage = 'batch-import';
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
	 * Bascule l'affichage de l'explorateur de projets.
	 */
	function toggleExplorerVisibility() {
		if (compact) compactExplorerOpen = !compactExplorerOpen;
		else isExplorerVisible = !isExplorerVisible;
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
	 * Base project set used by the explorer tree and the right pane.
	 */
	function getStatusFilteredProjects(): ProjectDetail[] {
		if (!globalState.uiState.showProjects) return [];
		if (globalState.uiState.selectedStatuses.length === 0) {
			return [];
		}

		return filterStandaloneProjects(globalState.userProjectsDetails).filter((project) =>
			globalState.uiState.selectedStatuses.some((status) => status.status === project.status.status)
		);
	}

	function isSelectionAvailable(selection: ExplorerSelection, projects: ProjectDetail[]): boolean {
		if (selection.kind === 'all') return true;
		if (selection.kind === 'reciter') {
			return projects.some((project) => project.reciter === selection.reciter);
		}

		// Type folders always exist under a visible reciter node, even when their project count is 0.
		if (selection.kind === 'type') {
			return projects.some((project) => project.reciter === selection.reciter);
		}

		// Year nodes only exist when at least one project matches that year bucket.
		return filterProjectsForSelection(projects, selection).length > 0;
	}

	function getSelectionDescription(selection: ExplorerSelection, count: number): string {
		if (selection.kind === 'all') {
			return get(LL).home.projectsAcrossAll({ count });
		}

		if (selection.kind === 'reciter') {
			const people = statusFilteredProjects.filter(
				(project) => project.reciter === selection.reciter
			);
			if (people.length && people.every((project) => project.kind === 'speech'))
				return get(LL).home.projectsForSpeaker({ count });
			return get(LL).home.projectsForReciter({ count });
		}

		if (selection.kind === 'year') {
			return get(LL).home.projectsForYear({ count, year: String(selection.year) });
		}

		return get(LL).home.projectsInSubfolder({ count });
	}

	function getSelectionBreadcrumb(selection: ExplorerSelection): SelectionBreadcrumbItem[] {
		switch (selection.kind) {
			case 'all':
				return [{ label: get(LL).home.allProjects() }];
			case 'reciter':
				return [
					{ label: get(LL).home.all(), target: ALL_PROJECTS_SELECTION },
					{ label: selection.reciter }
				];
			case 'type':
				return [
					{ label: get(LL).home.all(), target: ALL_PROJECTS_SELECTION },
					{
						label: selection.reciter,
						target: { kind: 'reciter', reciter: selection.reciter }
					},
					{ label: selection.projectType }
				];
			case 'year':
				return [
					{ label: get(LL).home.all(), target: ALL_PROJECTS_SELECTION },
					{
						label: selection.reciter,
						target: { kind: 'reciter', reciter: selection.reciter }
					},
					{
						label: selection.projectType,
						target: {
							kind: 'type',
							reciter: selection.reciter,
							projectType: selection.projectType
						}
					},
					{ label: selection.year }
				];
		}
	}

	/**
	 * Centralizes explorer navigation so desktop and mobile stay in sync.
	 */
	function selectExplorerNode(selection: ExplorerSelection) {
		explorerSelection = selection;
		compactExplorerOpen = false;
		currentPage = 1;
	}

	/**
	 * Keeps the "5 rows max" rule consistent between list and responsive grid layouts.
	 */
	function getProjectsPerPage(): number {
		if ((globalState.settings?.persistentUiState.projectCardView ?? 'grid') === 'list') {
			return 5;
		}

		if (compact) return 5;
		if (display.width >= 1536) return isExplorerVisible ? 16 : 20;
		if (display.width >= 1280) return isExplorerVisible ? 15 : 20;
		if (display.width >= 768) return isExplorerVisible ? 8 : 12;
		return isExplorerVisible ? 5 : 10;
	}

	function clearDragState() {
		draggingProjectId = null;
		draggingProject = null;
		activeDropNodeId = null;
	}

	/**
	 * Tracks the pointer-driven drag preview and the explorer node currently hovered.
	 */
	function handlePointerMove(event: PointerEvent) {
		if (!draggingProject) return;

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

		if (targetSelection) {
			await handleProjectDrop(targetSelection);
		} else {
			clearDragState();
		}
	}

	/**
	 * Initializes the ephemeral drag state shared by the card list and the explorer sidebar.
	 */
	function startProjectDrag(project: ProjectDetail, event: PointerEvent) {
		draggingProjectId = project.id;
		draggingProject = project;
		dragPointer = getDragPointerPosition(event);
		activeDropNodeId = null;
	}

	/**
	 * Persists reciter/type changes after a folder drop and clears the transient drag state.
	 */
	async function handleProjectDrop(target: ExplorerSelection) {
		if (draggingProjectId === null) return;

		const project = globalState.userProjectsDetails.find(
			(projectDetail) => projectDetail.id === draggingProjectId
		);
		if (!project) {
			clearDragState();
			return;
		}

		const update = resolveDropTargetUpdate(target);
		if (
			update &&
			(project.reciter !== update.reciter || project.projectType !== update.projectType)
		) {
			project.reciter = update.reciter;
			project.projectType = update.projectType;
			await ProjectService.saveDetail(project, false);
		}

		clearDragState();
	}

	// 1. Status filter -> 2. explorer selection -> 3. sort/search -> 4. page slice
	let statusFilteredProjects = $derived.by(() => getStatusFilteredProjects());
	let explorerTree = $derived.by(() =>
		buildProjectExplorerTree(
			statusFilteredProjects,
			globalState.settings?.defaultValuesSettings.projectCategories
		)
	);
	let selectedProjects = $derived.by(() => {
		if (!isSelectionAvailable(explorerSelection, statusFilteredProjects)) {
			return statusFilteredProjects;
		}

		return filterProjectsForSelection(statusFilteredProjects, explorerSelection);
	});
	let sortedSelectedProjects = $derived.by(() => sortProjects(selectedProjects));
	let searchedProjects = $derived.by(() => {
		if (globalState.uiState.searchQuery === '') {
			return sortedSelectedProjects;
		}

		return sortedSelectedProjects.filter((project) =>
			project.matchSearchQuery(globalState.uiState.searchQuery)
		);
	});
	let searchedBatches = $derived.by(() => {
		if (explorerSelection.kind !== 'all') return [];
		if (!globalState.uiState.showBatches) return [];
		if (globalState.uiState.selectedStatuses.length === 0) return [];
		const query = globalState.uiState.searchQuery.trim().toLowerCase();
		const batches = globalState.userBatchDetails.filter((batch) =>
			globalState.uiState.selectedStatuses.some((status) => status.status === batch.status.status)
		);
		if (!query) return batches;
		return batches.filter((batch) =>
			`${batch.name} ${batch.reciter ?? ''}`.toLowerCase().includes(query)
		);
	});
	let homeCards = $derived.by((): HomeCard[] => {
		const cards: HomeCard[] = [
			...searchedBatches.map((detail) => ({ kind: 'batch' as const, detail })),
			...searchedProjects.map((detail) => ({ kind: 'project' as const, detail }))
		];
		if (currentSortProperty !== 'updatedAt') return cards;
		// Sort after merging so batches and projects share the same last-updated order.
		return cards.sort((left, right) => {
			const difference = left.detail.updatedAt.getTime() - right.detail.updatedAt.getTime();
			return isSortAscending ? difference : -difference;
		});
	});
	let projectsPerPage = $derived.by(() => getProjectsPerPage());
	let totalPages = $derived.by(() => Math.max(1, Math.ceil(homeCards.length / projectsPerPage)));
	let paginatedHomeCards = $derived.by(() => {
		const startIndex = (currentPage - 1) * projectsPerPage;
		return homeCards.slice(startIndex, startIndex + projectsPerPage);
	});
	let selectionBreadcrumb = $derived.by(() => getSelectionBreadcrumb(explorerSelection));

	$effect(() => {
		// Replie la sélection vers "All" si le dossier actif n'existe plus avec le filtre courant.
		if (!isSelectionAvailable(explorerSelection, statusFilteredProjects)) {
			explorerSelection = ALL_PROJECTS_SELECTION;
		}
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
		globalState.uiState.searchQuery;
		globalState.settings?.persistentUiState.projectCardView;
		currentPage = 1;
	});

	$effect(() => {
		// Empêche une page courante invalide après filtre, recherche ou resize.
		if (currentPage > totalPages) {
			currentPage = totalPages;
		}
	});

	$effect(() => {
		currentSortProperty;
		isSortAscending;
		explorerSelection;
		isExplorerVisible;
		persistHomePreferences();
	});

	onMount(() => {
		window.addEventListener('pointermove', handlePointerMove);
		window.addEventListener('pointerup', handlePointerUp);

		return () => {
			window.removeEventListener('pointermove', handlePointerMove);
			window.removeEventListener('pointerup', handlePointerUp);
		};
	});

	onMount(async () => {
		const mediaSetup = offerMediaSetup();
		await VersionService.init();

		// Verifie les mises a jour
		if (VersionService.latestUpdate?.hasUpdate) {
			if (!globalState.settings) return;

			// Vérifie que ça fait pas plus de 24h qu'on a fermé le modal
			const lastClosed = new Date(
				globalState.settings.persistentUiState.lastClosedUpdateModal || 0
			);
			if (Date.now() - lastClosed.getTime() > 24 * 60 * 60 * 1000) {
				ModalManager.newUpdateModal(VersionService.latestUpdate);
			}
		}

		if (globalState.userProjectsDetails.length > 0) {
			// Retrie juste dans l'ordre de updatetime
			globalState.userProjectsDetails = globalState.userProjectsDetails.sort(
				(a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()
			);

			// Re-récupère les détails du projet le plus récent
			// Nécessaire car quand on les modifies dans le projet ça le modifie pas dans `globalState.userProjectsDetails`
			globalState.userProjectsDetails[0] = (
				await ProjectService.load(globalState.userProjectsDetails[0].id, true)
			).detail;
			await BatchService.loadUserBatchesDetails();
		} else {
			promise = Promise.all([
				ProjectService.loadUserProjectsDetails(),
				BatchService.loadUserBatchesDetails()
			]).then(() => undefined);
		}

		if (promise) {
			promise.then(async () => {
				// Vérifie si des données de Quran Caption 2 sont présentes
				if (
					!isAndroid &&
					(await MigrationService.hasQCV2Data()) &&
					globalState.userProjectsDetails.length === 0
				) {
					migrationFromV2ModalVisibility = true;
				}
			});
		}

		if (promise) await promise;
		if (await mediaSetup) {
			tourAfterMediaSetup = !globalState.settings?.persistentUiState.hasSeenTour;
			return;
		}
		if (globalState.settings && !globalState.settings.persistentUiState.hasSeenTour) {
			if (isAndroid && !globalState.settings.persistentUiState.hasSelectedLanguage) {
				firstLaunchLanguageModalVisible = true;
				return;
			}
			setTimeout(() => TourManager.start(), 600);
		}
	});

	let tourAfterMediaSetup = $state(false);
	$effect(() => {
		if (tourAfterMediaSetup && !globalState.uiState.isSettingsOpen) {
			tourAfterMediaSetup = false;
			setTimeout(() => TourManager.start(), 200);
		}
	});

	/**
	 * Propose les outils manquants au démarrage sans lancer de téléchargement.
	 * @returns {Promise<boolean>} Vrai si le panneau a été ouvert.
	 */
	async function offerMediaSetup(): Promise<boolean> {
		const settings = globalState.settings;
		const ui = globalState.uiState;
		if (!isWindows || ui.mediaDependenciesChecked || !settings) return false;
		ui.mediaDependenciesChecked = true;
		try {
			const tools = await invoke<{ package: string; state: string }[]>('media_dependencies_status');
			const missing = tools.some(
				(tool) =>
					(tool.state === 'missing' || tool.state === 'incompatible') &&
					(tool.package === 'media' || !settings.persistentUiState.hasSeenMediaDependencySetup)
			);
			if (!missing || globalState.currentProject || ui.isSettingsOpen) return false;
			await ModalManager.mediaDependenciesSettings();
			settings.persistentUiState.hasSeenMediaDependencySetup = true;
			void Settings.save().catch(console.error);
			return true;
		} catch (error) {
			console.error(error);
			return false;
		}
	}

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
					if (/\.qc(?:\s+\(\d+\))*$/i.test(filePath)) {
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
							const backup = parseProjectsBackup(json);
							await ProjectService.importProjectsBackup(backup.projects);
							await BatchService.importBatchesBackup(backup.batches);
						} else {
							await ProjectService.importProject(json);
						}
					}
				});
				AnalyticsService.trackProjectImported();
			} catch (error) {
				ModalManager.errorModal(
					get(LL).home.errorImportingProject(),
					get(LL).home.projectFileInvalid(),
					JSON.stringify(error, Object.getOwnPropertyNames(error))
				);
			}
		}

		await ProjectService.loadUserProjectsDetails();
	}
	let firstLaunchLanguageModalVisible = $state(false);
</script>

{#if firstLaunchLanguageModalVisible}
	<FirstLaunchLanguageModal
		confirm={() => {
			firstLaunchLanguageModalVisible = false;
			setTimeout(() => TourManager.start(), 200);
		}}
	/>
{/if}

<div class="compact-scale flex min-h-full flex-col overflow-auto overflow-x-hidden">
	<div class="my-5 lg:my-8 flex-grow px-4 xl:px-12 xl:mt-14">
		<div placeholder="Upper section" class="flex gap-4 flex-wrap items-center">
			<section>
				<h2 class="text-3xl sm:text-4xl font-bold">{$LL.home.welcomeBack()}</h2>
				<h4 class="text-secondary">{$LL.home.letsCreate()}</h4>
			</section>
			<section
				class="ms-auto flex flex-wrap gap-3 xl:gap-x-4 max-lg:w-full max-lg:[&>button:first-child]:flex-1"
			>
				<button
					data-tour-id="new-project-button"
					class="btn-accent btn-icon h-12 px-4 xl:px-7"
					onclick={newProjectButtonClick}
				>
					<span class="material-icons-outlined me-2">add_circle_outline</span>
					{$LL.home.newProject()}
				</button>
				<button
					class="btn btn-icon h-12 px-4 xl:px-7"
					aria-label={$LL.home.importProject()}
					onclick={importProject}
				>
					<span class="material-icons-outlined lg:me-2">file_upload</span>
					<span class="max-lg:sr-only">{$LL.home.importProject()}</span>
				</button>
				<button
					class="btn btn-icon h-12 px-4 xl:px-7"
					aria-label={$LL.batch.newBatch()}
					onclick={newBatchButtonClick}
				>
					<span class="material-icons lg:me-2">dynamic_feed</span>
					<span class="max-lg:sr-only">{$LL.batch.newBatch()}</span>
				</button>
			</section>
		</div>

		<div
			class={`mt-8 grid items-start gap-6 lg:gap-8 ${
				explorerOpen
					? 'grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)]'
					: 'grid-cols-1'
			}`}
		>
			{#if explorerOpen}
				<div class="max-lg:max-h-[40dvh] max-lg:overflow-auto">
					<ProjectExplorerSidebar
						tree={explorerTree}
						selection={explorerSelection}
						{activeDropNodeId}
						onSelectionChange={selectExplorerNode}
					/>
				</div>
			{/if}

			<section class="min-w-0">
				<div
					placeholder="Recent projects"
					class="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between"
				>
					<div>
						<h3 class="flex flex-wrap items-center gap-2 text-2xl font-semibold text-primary">
							{#each selectionBreadcrumb as item, index (item.label + index)}
								{#if item.target}
									<button
										type="button"
										class="cursor-pointer text-start hover:underline"
										onclick={() => selectExplorerNode(item.target!)}
									>
										{item.label}
									</button>
								{:else}
									<span>{item.label}</span>
								{/if}
								{#if index < selectionBreadcrumb.length - 1}
									<span class="text-[var(--text-secondary)]">/</span>
								{/if}
							{/each}
						</h3>
						{#if draggingProjectId !== null}
							<p class="mt-1 text-sm text-[var(--accent-primary)]">
								{$LL.home.dragHint()}
							</p>
						{:else}
							<p class="mt-1 text-sm text-[var(--text-secondary)]">
								{getSelectionDescription(explorerSelection, sortedSelectedProjects.length)}
							</p>
						{/if}
					</div>

					<div class="flex flex-wrap items-center gap-2 lg:gap-3 xl:justify-end">
						{#if totalPages > 1}
							<div
								class="flex h-10 items-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] px-2 text-sm text-[var(--text-secondary)]"
							>
								<button
									class="btn-icon flex h-8 w-8 items-center justify-center rounded-lg disabled:cursor-not-allowed disabled:opacity-50"
									type="button"
									disabled={currentPage === 1}
									onclick={() => (currentPage = Math.max(1, currentPage - 1))}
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
									onclick={() => (currentPage = Math.min(totalPages, currentPage + 1))}
									title={$LL.home.nextPage()}
								>
									<span class="material-icons-outlined rtl-mirror text-base">chevron_right</span>
								</button>
							</div>
						{/if}

						<InputWithIcon
							icon="search"
							placeholder={$LL.home.searchProjects()}
							classes="max-lg:min-w-0 max-lg:flex-1 lg:w-64"
							bind:value={globalState.uiState.searchQuery}
						/>

						<div class="relative">
							<button class="filter-button btn text-sm p-2 btn-icon" onclick={toggleFilterMenu}>
								<span class="material-icons-outlined">filter_list</span>
							</button>
							<FilterMenu
								bind:isVisible={filterMenuVisible}
								bind:selectedStatuses={globalState.uiState.selectedStatuses}
								bind:showProjects={globalState.uiState.showProjects}
								bind:showBatches={globalState.uiState.showBatches}
								onFilter={handleFilter}
							/>
						</div>

						<div class="relative">
							<button class="sort-button btn text-sm p-2 btn-icon" onclick={toggleSortMenu}>
								<span class="material-icons-outlined">import_export</span>
							</button>
							<SortMenu
								bind:isVisible={sortMenuVisible}
								currentProperty={currentSortProperty}
								ascending={isSortAscending}
								onSort={handleSort}
							/>
						</div>

						<button
							class="btn btn-icon p-2 text-sm"
							type="button"
							onclick={toggleExplorerVisibility}
							title={explorerOpen ? $LL.home.collapse() : $LL.home.expand()}
							aria-label={explorerOpen ? $LL.home.collapse() : $LL.home.expand()}
						>
							<span class="material-icons-outlined">
								{explorerOpen ? 'menu_open' : 'menu'}
							</span>
						</button>

						<!-- bouton pour changer affichage grid/list -->
						<button
							class="view-button btn text-sm p-2 btn-icon"
							type="button"
							onclick={() => {
								if (!globalState.settings) return;

								globalState.settings.persistentUiState.projectCardView =
									globalState.settings.persistentUiState.projectCardView === 'grid'
										? 'list'
										: 'grid';
								Settings.save();
							}}
						>
							<span class="material-icons-outlined">
								{globalState.settings?.persistentUiState.projectCardView === 'list'
									? 'view_agenda'
									: 'view_module'}
							</span>
						</button>
					</div>
				</div>

				{#if globalState.uiState.searchQuery}
					<p class="mt-3 text-sm text-[var(--text-secondary)]">
						{$LL.home.showingResultsFor({
							count: homeCards.length,
							query: globalState.uiState.searchQuery
						})}
					</p>
				{/if}

				{#await promise}
					<div class="mt-6">
						<ProjectDetailCardSkeleton
							isListView={(globalState.settings?.persistentUiState.projectCardView ?? 'grid') ===
								'list'}
							count={8}
						/>
					</div>
				{:then}
					{#if homeCards.length === 0}
						{#if globalState.uiState.searchQuery}
							<p class="mt-4">
								{$LL.home.noProjectsMatchSearch({ query: globalState.uiState.searchQuery })}
							</p>
						{:else if globalState.uiState.selectedStatuses.length === 0 || !globalState.uiState.showProjects || !globalState.uiState.showBatches}
							<p class="mt-4">
								{$LL.home.noProjectsMatchFilter()}
							</p>
						{:else if filterStandaloneProjects(globalState.userProjectsDetails).length === 0}
							<p class="mt-4">
								{$LL.home.noProjectsYet()}
							</p>
						{:else}
							<p class="mt-4">
								{$LL.home.noProjectsInFolder()}
							</p>
						{/if}
					{:else}
						<div
							placeholder="Project cards"
							class={'mt-4 ' +
								((globalState.settings?.persistentUiState.projectCardView ?? 'grid') === 'list'
									? 'grid grid-cols-1 gap-3'
									: explorerOpen
										? 'grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
										: 'grid grid-cols-1 sm:grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5')}
						>
							{#each paginatedHomeCards as card (`${card.kind}-${card.detail.id}`)}
								{#if card.kind === 'batch'}
									<BatchDetailCard batchDetail={card.detail} />
								{:else}
									<ProjectDetailCard
										projectDetail={card.detail}
										draggable={explorerOpen}
										isActiveDrag={draggingProjectId === card.detail.id}
										onProjectDragStart={startProjectDrag}
										onProjectDragEnd={clearDragState}
									/>
								{/if}
							{/each}
						</div>
					{/if}
				{/await}
			</section>
		</div>
	</div>

	<Footer />
</div>

{#if draggingProject}
	<div
		class="pointer-events-none fixed start-0 top-0 z-50 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]/92 px-3 py-2 shadow-2xl backdrop-blur-md"
		style={`transform: translate(${dragPointer.x}px, ${dragPointer.y}px) translate(-50%, -50%);`}
	>
		<p class="max-w-56 truncate text-sm font-semibold text-[var(--text-primary)]">
			{draggingProject.name}
		</p>
		<p class="mt-1 text-xs text-[var(--text-secondary)]">
			{draggingProject.reciter} • {draggingProject.projectType}
		</p>
	</div>
{/if}

{#if createNewProjectModalVisible}
	<div class="modal-wrapper" transition:fade>
		<CreateProjectModal close={() => (createNewProjectModalVisible = false)} />
	</div>
{/if}

{#if migrationFromV2ModalVisibility}
	<div class="modal-wrapper" transition:fade>
		<MigrationFromV2Modal close={() => (migrationFromV2ModalVisibility = false)} />
	</div>
{/if}
