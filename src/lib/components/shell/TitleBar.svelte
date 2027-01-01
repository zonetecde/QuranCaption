<script lang="ts">
	import FeatureSearch from './search/FeatureSearch.svelte';
	import { shortcutTitle, actionLabel } from '$lib/i18n/shortcutKey';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { saveForLeave } from '$lib/editor/session/saveBeforeLeave';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { capabilities, desktopShortcuts, isMobile, isWindows } from '$lib/platform/capabilities';
	import { getCurrentWindow } from '@tauri-apps/api/window';
	import Navigator from '../projectEditor/Navigator.svelte';
	import Icon from '../shared/Icon.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import { MediaQuery } from 'svelte/reactivity';
	import { display } from '$lib/runes/display.svelte';
	import { workspaceMedia } from '$lib/i18n/touchTimeline';

	import { DEFAULT_PROJECT_EDITOR_LAYOUT } from '$lib/constants/projectEditor';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import UserSettings, { SettingsTab } from '$lib/classes/settings/Settings.svelte';
	import { macShortcuts } from '$lib/services/shortcuts/shortcutKeys';

	import { flushSync, onMount } from 'svelte';
	import { ExportState } from '$lib/classes/export/Exportation.svelte';
	import { percent } from '../export/monitor';
	import { plannedCount } from '$lib/services/export/batchRuns';
	import Assistant from '../ai/Assistant.svelte';
	let assistant = $state(false);
	import ExportMonitor from '../export/ExportMonitor.svelte';
	import ModalManager from '../modals/ModalManager';
	import { discordService } from '$lib/services/app/DiscordService';
	import { updateLabels } from '$lib/i18n/updateLabels';
	import { VersionService } from '$lib/services/app/VersionService.svelte';
	import { fade } from 'svelte/transition';
	import Settings from '../settings/Settings.svelte';
	import TitleBarTools from './TitleBarTools.svelte';
	import {
		ProjectHistoryManager,
		projectHistoryAvailability
	} from '$lib/services/project/ProjectHistoryManager';
	import BatchReviewNavigation from '../batch/BatchReviewNavigation.svelte';
	import {
		isBatchReviewActive,
		leaveBatchReview
	} from '$lib/services/batch/BatchReviewNavigationService';
	import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';

	// Les cibles Tauri Apple Silicon et Intel se terminent par apple-darwin.
	const macWindow = ['darwin', 'macos'].includes(import.meta.env.TAURI_ENV_PLATFORM);
	const project = $derived(globalState.currentProject);
	const brandHidden = new MediaQuery('(max-width: 1529px)');
	const separateProjectMenu = $derived(isMobile || brandHidden.current);
	const tab = $derived(project?.projectEditorState.currentTab);
	let menu = $state(false);
	$effect(() => {
		if (
			globalState.uiState.searchPanel === 'menu' ||
			globalState.uiState.searchPanel === 'projectMenu'
		)
			menu = true;
	});
	let search = $state<HTMLInputElement>();
	const showSearch = $derived(
		!globalState.currentProject &&
			globalState.currentPage === 'home' &&
			!!(globalState.userProjectsDetails.length || globalState.userBatchDetails.length)
	);
	let searching = $state(false);
	const expanded = $derived(
		display.compact && showSearch && (searching || !!globalState.uiState.searchQuery)
	);

	/** Ouvre le champ pendant le geste tactile pour afficher le clavier. @returns {void} */
	function focusSearch(): void {
		if (display.compact) flushSync(() => (searching = true));
		search?.focus();
	}

	/** Ferme la recherche mobile et rétablit la liste des projets. @returns {void} */
	function closeSearch(): void {
		searching = false;
		globalState.uiState.searchQuery = '';
	}

	let maximized = $state(false);
	let trigger = $state<HTMLButtonElement>();
	let popup = $state<HTMLDivElement>();
	onMount(() => {
		if (!isWindows && !macWindow) return;
		const win = getCurrentWindow();
		/** Actualise le bouton après un changement natif de taille. @returns {Promise<void>} */
		async function syncWindow(): Promise<void> {
			maximized = await win.isMaximized();
		}
		void syncWindow();
		const stop = win.onResized(syncWindow);
		return () => {
			void stop.then((unlisten) => unlisten());
		};
	});
	/** Quitte le projet après sauvegarde. @returns {Promise<void>} */
	async function home(): Promise<void> {
		menu = false;
		if (isBatchReviewActive()) {
			await leaveBatchReview('batch');
			discordService.setIdleState();
			return;
		}

		const project = globalState.currentProject;
		const batchId = project?.detail.batchId ?? null;
		if (project) {
			if (!(await saveForLeave(project))?.()) return;
			globalState.currentProject = null;
		}
		globalState.currentBatchId = batchId;
		globalState.currentPage = batchId === null ? 'home' : 'batch-workspace';
		// Discord Rich Presence
		discordService.setIdleState();
	}
	let pressing = $state(false);
	let held = false;
	$effect(() => {
		if (!pressing || !project) return;
		const timer = setTimeout(() => {
			held = true;
			menu = true;
		}, 450);
		return () => clearTimeout(timer);
	});

	/** Annule le délai dès que le doigt quitte le bouton. @returns {void} */
	function endPress(): void {
		pressing = false;
	}

	const homeEvents = $derived(
		isMobile && project
			? {
					onpointerdown: (event: PointerEvent) => {
						if (!event.isPrimary || event.button !== 0) return;
						held = false;
						pressing = true;
					},
					onpointerup: endPress,
					onpointercancel: endPress,
					onpointerleave: endPress,
					oncontextmenu: (event: MouseEvent) => event.preventDefault(),
					onclick: (event: MouseEvent) => {
						// Le clic émis au relâchement ne doit ni quitter le projet ni refermer le menu.
						if (held && event.detail) event.stopPropagation();
						else void home();
					}
				}
			: { onclick: home }
	);

	/** Renomme le projet encore actif. @returns {Promise<void>} */
	async function rename(): Promise<void> {
		menu = false;
		const active = project;
		if (!active) return;
		const name = (
			await ModalManager.inputModal(
				$LL.home.projectName(),
				active.detail.name,
				ProjectDetail.NAME_MAX_LENGTH
			)
		)?.trim();
		if (name && active === project)
			ProjectHistoryManager.track('rename project', () => (active.detail.name = name));
	}

	async function minimizeButtonClick() {
		getCurrentWindow().minimize();
	}

	async function maximalizeButtonClick() {
		const currentWindow = await getCurrentWindow();
		if (await currentWindow.isMaximized()) {
			await currentWindow.unmaximize();
		} else {
			await currentWindow.maximize();
		}
	}

	async function closeButtonClick() {
		const currentWindow = getCurrentWindow();
		await currentWindow.close();
	}

	const activeJobs = $derived(globalState.exportations.filter((job) => job.isOnGoing()));
	const paused = $derived(
		activeJobs.some((job) => job.pausedAt != null) &&
			activeJobs.every(
				(job) => job.pausedAt != null || job.currentState === ExportState.WaitingForRecord
			)
	);
	const count = $derived(activeJobs.length + plannedCount());
	let unread = $state(false),
		success = $state(false);
	let previous: typeof activeJobs = [];
	let clearSuccess: ReturnType<typeof setTimeout>;
	$effect(() => {
		const open = globalState.uiState.showExportMonitor;
		if (open) unread = false;
		else if (previous.some((job) => job.currentState === ExportState.Error)) unread = true;
		if (previous.some((job) => job.currentState === ExportState.Exported)) {
			success = true;
			clearTimeout(clearSuccess);
			clearSuccess = setTimeout(() => (success = false), 3500);
		}
		previous = activeJobs;
	});
	$effect(() => () => clearTimeout(clearSuccess));
	// Fermer le monitor quand on clique ailleurs
	function handleClickOutside(event: Event) {
		if (!popup?.contains(event.target as Node) && !trigger?.contains(event.target as Node))
			menu = false;
		if (globalState.uiState.showExportMonitor) {
			const exportButton = document.getElementById('export-button');
			const exportMonitor = document.querySelector('[aria-labelledby="export-monitor-title"]');

			if (
				exportMonitor &&
				!exportButton?.contains(event.target as Node) &&
				!event
					.composedPath()
					.some(
						(node) => node instanceof Element && node.matches('.modal-wrapper,.context-menu')
					) &&
				// La reprise peut retirer l’icône cliquée avant que le clic arrive à la fenêtre.
				!event.composedPath().includes(exportMonitor)
			) {
				globalState.uiState.showExportMonitor = false;
			}
		}
	}
	$effect(() => {
		const key = globalState.settings?.shortcuts.EDITOR.SETTINGS;
		if (desktopShortcuts && key)
			return ShortcutService.registerShortcut({
				key,
				onKeyDown: () => ModalManager.settingsModal()
			});
	});
	let previousTab: ProjectEditorTabs = ProjectEditorTabs.VideoEditor;
	$effect(() => {
		if (project && tab && tab !== ProjectEditorTabs.Export) previousTab = tab;
	});
</script>

<svelte:window
	onclick={handleClickOutside}
	onkeydown={(event) => {
		if (event.key === 'Escape') {
			menu = false;
			if (expanded && event.target === search) closeSearch();
			else search?.blur();
		}
		if (
			!globalState.uiState.isSettingsOpen &&
			showSearch &&
			(event.ctrlKey || event.metaKey) &&
			event.key.toLowerCase() === 'k'
		) {
			event.preventDefault();
			focusSearch();
		}
	}}
/>
{#snippet extras()}
	<div class="extras flex items-center justify-evenly">
		{#if VersionService.latestUpdate}
			{@const behind = VersionService.updatesBehind}
			{@const label =
				$LL.home.updateAvailableTitle() +
				(behind >= 2 ? ' (' + $updateLabels.versionsBehind({ count: behind }) + ')' : '')}
			<button
				class="icon-button utility relative"
				type="button"
				onclick={() => ModalManager.newUpdateModal('history', VersionService.latestUpdate!)}
				aria-label={label}
				title={label}
			>
				<span class="material-icons" aria-hidden="true">system_update</span>
				<span
					class="activity update-count"
					class:important={VersionService.updateLevel === 'important'}
					class:critical={VersionService.updateLevel === 'critical'}
					aria-hidden="true">{behind}</span
				>
			</button>
		{/if}

		<!-- Si un projet est actif, alors on affiche les outils -->
		{#if globalState.currentProject}
			<button
				class="w-10 cursor-pointer rounded-full hover:bg-accent"
				type="button"
				onclick={() => {
					globalState.shared.projectSearch.openRequest = Date.now();
				}}
				title={shortcutTitle(
					$LL.home.searchProject(),
					globalState.settings?.shortcuts.EDITOR.SEARCH.keys
				)}
				aria-label={$LL.home.searchProject()}
			>
				<span class="material-icons pt-2">search</span>
			</button>
			<TitleBarTools />
		{/if}
	</div>
{/snippet}
{#snippet monitor()}
	{@const label =
		$LL.exporterMonitor.exportsMonitor() +
		(count ? ' ' + $LL.export.inProgressCount({ count }) : '')}
	<button
		id="export-button"
		class="icon-button utility relative"
		aria-label={label}
		title={label}
		aria-expanded={globalState.uiState.showExportMonitor}
		type="button"
		onclick={() => {
			globalState.uiState.showExportMonitor = !globalState.uiState.showExportMonitor;
			menu = false;
		}}
	>
		<Icon name="Download" size={20} />
		{#if count > 1}<span class="activity" class:paused aria-hidden="true">{count}</span>
		{:else if activeJobs[0]}<span class="track" class:paused aria-hidden="true"
				><i style:width={percent(activeJobs[0].percentageProgress) + '%'}></i></span
			>{/if}
		{#if unread || paused || (!count && success)}<span
				class="activity signal"
				class:unread
				class:paused
				aria-hidden="true"
			></span>{/if}
	</button>
{/snippet}
{#snippet librarySearch()}
	<label class="home-search" class:compact={display.compact}>
		<Icon name="Search" size={16} />
		<input
			type="search"
			bind:this={search}
			bind:value={globalState.uiState.searchQuery}
			aria-label={$LL.home.searchProjects()}
			placeholder={$LL.home.searchProjects()}
		/>
		{#if !display.compact}<kbd>{macShortcuts ? '⌘' : 'Ctrl'} K</kbd>{/if}
	</label>
{/snippet}
<header
	data-tauri-drag-region
	class:editing={!!project}
	class:library={!project && globalState.currentPage === 'home'}
	class="relative shrink-0 flex items-center z-50 bg-titlebar"
>
	<button class="brand" {...homeEvents} title={$LL.batch.backToHome()}>
		<img src="favicon.png" alt="Quran Caption" width="32" height="32" /><strong
			>Quran Caption</strong
		>
	</button>
	{#if project}
		<div class="project relative min-w-0">
			{#if separateProjectMenu}
				<button class="name" {...homeEvents} title={$LL.batch.backToHome()}>
					<span dir="auto" class="truncate">{project.detail.name}</span>
				</button>
			{/if}
			<button
				class={separateProjectMenu ? 'icon-button' : 'name'}
				aria-label={separateProjectMenu ? $LL.common.actions() : undefined}
				aria-expanded={menu}
				bind:this={trigger}
				onclick={() => (menu = !menu)}
			>
				{#if !separateProjectMenu}<span dir="auto" class="truncate">{project.detail.name}</span
					>{/if}
				<Icon name="ChevronDown" size={14} />
			</button>
			{#if menu}
				<div class="popup project-menu" bind:this={popup}>
					<button onclick={rename}
						><span class="material-icons-outlined">edit</span>{$workspaceMedia.rename()}</button
					>
					<button
						onclick={() => {
							globalState.settings!.persistentUiState.projectEditorLayout = {
								...DEFAULT_PROJECT_EDITOR_LAYOUT
							};
							project.projectEditorState.translationsEditor.hideList = false;
							project.projectEditorState.translationsEditor.hideSettings = false;
							menu = false;
							void UserSettings.save();
						}}
						><span class="material-icons-outlined">dashboard</span>{$workspaceMedia.reset()}</button
					>
					{#if desktopShortcuts}
						<button
							onclick={() => {
								menu = false;
								globalState.uiState.settingsTab = SettingsTab.SHORTCUTS;
								globalState.uiState.isSettingsOpen = true;
							}}
							><span class="material-icons-outlined">keyboard</span
							>{$LL.settings.shortcuts()}</button
						>
					{/if}
					<button onclick={home}
						><span class="material-icons-outlined">home</span>{$LL.batch.backToHome()}</button
					>
					{@render extras()}
				</div>
			{/if}
		</div>
		{#if display.compact}
			<div class="grow h-full" data-tauri-drag-region></div>
		{/if}
		{#if !display.compact || tab !== ProjectEditorTabs.Export}<div
				class="flex shrink-0 items-center gap-0"
				class:invisible={tab === ProjectEditorTabs.Export}
				inert={tab === ProjectEditorTabs.Export}
			>
				<button
					class="icon-button"
					type="button"
					aria-label={actionLabel('UNDO')}
					disabled={!$projectHistoryAvailability.canUndo}
					title={shortcutTitle(
						actionLabel('UNDO'),
						globalState.settings?.shortcuts.EDITOR.UNDO.keys
					)}
					onclick={() => ProjectHistoryManager.undo()}
				>
					{#if display.compact}
						<Icon name="Undo2" />
					{:else}
						<span class="material-icons text-[20px]!" aria-hidden="true">undo</span>
					{/if}
				</button>
				<button
					class="icon-button"
					type="button"
					aria-label={actionLabel('REDO')}
					disabled={!$projectHistoryAvailability.canRedo}
					title={shortcutTitle(
						actionLabel('REDO'),
						globalState.settings?.shortcuts.EDITOR.REDO.keys
					)}
					onclick={() => ProjectHistoryManager.redo()}
				>
					{#if display.compact}
						<Icon name="Redo2" />
					{:else}
						<span class="material-icons text-[20px]!" aria-hidden="true">redo</span>
					{/if}
				</button>
			</div>{/if}
		{#if !display.compact}
			{#key project}<Navigator />{/key}
		{/if}
	{/if}
	{#if showSearch && !display.compact}{@render librarySearch()}{/if}
	{#if !project}
		<div class="grow h-full" data-tauri-drag-region></div>
	{/if}
	{#if display.compact && !project && globalState.currentPage === 'home'}
		{#if showSearch}
			<button
				class="icon-button utility"
				id="library-search-toggle"
				aria-label={expanded ? $LL.common.close() : $LL.home.searchProjects()}
				aria-expanded={expanded}
				onclick={expanded ? closeSearch : focusSearch}
			>
				<Icon name={expanded ? 'X' : 'Search'} size={20} />
			</button>
		{/if}
	{:else}
		<FeatureSearch />
	{/if}
	<button
		class="icon-button utility relative"
		id="qc-assistant"
		title={$LL.editor.manualAi.community()}
		aria-label={$LL.editor.manualAi.community()}
		aria-expanded={assistant}
		onclick={() => {
			assistant = !assistant;
			if (assistant && project && !display.compact) {
				inspector.libraryOpen = true;
				inspector.open = true;
			}
			const ui = globalState.settings?.persistentUiState;
			if (assistant && ui?.showDottyHint) {
				ui.showDottyHint = false;
				void UserSettings.save();
			}
		}}
	>
		<svg
			aria-hidden="true"
			width="22"
			height="22"
			viewBox="0 0 24 24"
			class="pointer-events-none shrink-0"
		>
			<path
				d="M6 3h12a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8l-6 3V7a4 4 0 0 1 4-4Z"
				fill="none"
				stroke="currentColor"
				stroke-width="1.85"
				stroke-linejoin="round"
			/>
			<path
				d="M12 5.3C12.9 9 14 10.1 17.7 11 14 11.9 12.9 13 12 16.7 11.1 13 10 11.9 6.3 11 10 10.1 11.1 9 12 5.3Z"
				fill="var(--accent-primary)"
			/>
		</svg>
		{#if globalState.settings?.persistentUiState.showDottyHint}
			<span
				aria-hidden="true"
				class="pointer-events-none absolute top-1 end-1 size-2 rounded-full bg-blue-400 ring-2 ring-[var(--bg-primary)]"
			></span>
		{/if}
	</button>
	<button
		id="qc-settings"
		class="icon-button utility"
		type="button"
		title={shortcutTitle(
			actionLabel('SETTINGS'),
			globalState.settings?.shortcuts.EDITOR.SETTINGS.keys
		)}
		onclick={ModalManager.settingsModal}
		aria-haspopup="dialog"
		aria-expanded={globalState.uiState.isSettingsOpen}
	>
		<span class="material-icons" aria-hidden="true">settings</span>
	</button>

	{@render monitor()}
	{#if project && (!isMobile || !display.compact)}
		<button
			id="export-mode"
			class="export"
			aria-current={tab === ProjectEditorTabs.Export ? 'page' : undefined}
			onclick={async () => {
				if (
					globalState.shared.wbwEdit.requestClose &&
					!(await globalState.shared.wbwEdit.requestClose())
				)
					return;
				if (!project) return;
				if (tab === ProjectEditorTabs.Export) project.projectEditorState.currentTab = previousTab;
				else {
					previousTab = project.projectEditorState.currentTab;
					project.projectEditorState.export.selectedChoice = 'video';
					project.projectEditorState.currentTab = ProjectEditorTabs.Export;
				}
			}}
		>
			<span
				aria-hidden={tab !== ProjectEditorTabs.Export}
				class:invisible={tab !== ProjectEditorTabs.Export}
				><Icon name="ChevronLeft" />{display.width < 1530
					? $LL.common.back()
					: $LL.export.desk.back()}</span
			>
			<span
				aria-hidden={tab === ProjectEditorTabs.Export}
				class:invisible={tab === ProjectEditorTabs.Export}
				>{#if !display.compact}<Icon name="Upload" />{/if}{$LL.status.export()}</span
			>
		</button>
	{:else if !project}{@render extras()}{/if}
	{#if capabilities.windowControls && !display.compact}
		<div class="window" class:mac={macWindow} dir="ltr">
			{#if macWindow}
				<button onclick={closeButtonClick} aria-label={$LL.common.close()}
					><span class="close">&#215;</span></button
				>
				<button onclick={minimizeButtonClick} aria-label={$workspaceMedia.minimize()}
					><span class="minimize">&#8722;</span></button
				>
				<button
					onclick={maximalizeButtonClick}
					aria-label={maximized ? $workspaceMedia.restore() : $workspaceMedia.maximize()}
					><span class="zoom">+</span></button
				>
			{:else}
				<button onclick={minimizeButtonClick} aria-label={$workspaceMedia.minimize()}
					><span class="material-icons">remove</span></button
				>
				<button
					onclick={maximalizeButtonClick}
					aria-label={maximized ? $workspaceMedia.restore() : $workspaceMedia.maximize()}
					><span class="material-icons">{maximized ? 'filter_none' : 'crop_square'}</span></button
				>
				<button onclick={closeButtonClick} aria-label={$LL.common.close()}
					><Icon name="X" size={16} /></button
				>
			{/if}
		</div>
	{/if}
</header>
{#if expanded}
	<div use:androidBackButton={closeSearch} class="shrink-0">{@render librarySearch()}</div>
{/if}
{#if project && isBatchReviewActive()}<BatchReviewNavigation />{/if}

{#if globalState.uiState.isSettingsOpen}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="modal-wrapper z-[10000]!"
		transition:fade={{ duration: 200 }}
		onclick={() => (globalState.uiState.isSettingsOpen = false)}
	>
		<div onclick={(e) => e.stopPropagation()}>
			<Settings resolve={() => (globalState.uiState.isSettingsOpen = false)} />
		</div>
	</div>
{/if}

<!-- Export Monitor -->
<ExportMonitor />
<Assistant bind:open={assistant} />

<style>
	.home-search {
		display: flex;
		align-items: center;
		gap: 9px;
		position: absolute;
		inset-inline-start: 50%;
		transform: translateX(-50%);
		background: var(--bg-primary);
		color: var(--text-secondary);
		width: min(28vw, 440px);
		padding: 0 10px;
		border: 1px solid var(--border-color);
		border-radius: 8px;
		z-index: 2;
	}
	.home-search:dir(rtl) {
		transform: translateX(50%);
	}
	.home-search input {
		outline: none;
		font-size: 12px;
		padding: 0;
		border: none;
		box-shadow: none;
		background: none;
		min-width: 0;
		height: 34px;
		flex: 1;
	}
	kbd {
		font: 11px var(--font-ui);
		border: 1px solid var(--border-color);
		border-radius: 4px;
		padding: 2px 5px;
	}
	.home-search.compact {
		position: static;
		transform: none;
		width: auto;
		margin: 12px 15px 0;
		background: var(--bg-secondary);
	}
	.home-search.compact:focus-within {
		border-color: var(--accent-primary);
		color: var(--accent-primary);
	}
	.home-search.compact input {
		height: 40px;
		font-size: 16px;
	}
	@media (max-width: 400px) {
		.home-search.compact {
			margin-inline: 12px;
		}
	}

	header {
		height: var(--titlebar-height);
		padding-inline: 12px 0;
		gap: 4px;
		border-block: 1px solid var(--border-color);
		color: var(--text-primary);
	}
	header .grow {
		min-width: 12px;
	}
	header:dir(rtl):has(.window) {
		flex-direction: row-reverse;
		padding-inline: 0 12px;
	}
	header:dir(rtl):has(.window) .project {
		flex-direction: row-reverse;
	}
	header:dir(rtl):has(.window) .popup {
		inset-inline: auto 0;
	}
	button {
		cursor: pointer;
	}
	.brand,
	.name,
	.export {
		display: flex;
		align-items: center;
		gap: 8px;
		white-space: nowrap;
		border-radius: 6px;
	}
	.brand {
		flex-shrink: 0;
		font-size: 16px;
		letter-spacing: -0.55px;
		gap: 9px;
	}
	.project {
		display: flex;
		align-items: center;
		max-width: 16vw;
	}
	.project:before,
	.window:before {
		content: '';
		width: 1px;
		height: 19px;
		background: var(--border-color);
		margin: 0 7px;
		flex-shrink: 0;
	}
	.name {
		padding: 0 8px;
		min-width: 0;
		height: 32px;
		font-size: 13px;
		color: var(--text-secondary);
	}
	.popup {
		position: absolute;
		top: calc(100% + 6px);
		inset-inline-start: 0;
		background: var(--ctx-menu-background);
		border: var(--ctx-menu-border);
		box-shadow: var(--ctx-menu-shadow);
		border-radius: 10px;
		padding: 5px;
		width: max-content;
		min-width: 230px;
		max-width: 90vw;
	}
	.popup .extras {
		border-top: 1px solid var(--border-color);
	}
	.extras :global(#tools-popover) {
		inset-inline: 0 auto;
	}
	header:not(.editing) .icon-button {
		background: transparent;
		color: var(--text-secondary);
		display: grid;
		place-items: center;
		width: 30px;
	}
	header .icon-button.utility {
		width: 38px;
		height: 38px;
		border-radius: 8px;
		color: var(--text-primary);
	}
	.utility .material-icons {
		font-size: 23px;
	}
	.activity {
		position: absolute;
		top: 1px;
		inset-inline-end: 0;
		min-width: 14px;
		padding-inline: 3px;
		border-radius: 12px;
		background: var(--accent-primary);
		color: var(--text-on-accent);
		font: 700 10px/14px system-ui;
	}
	.track {
		position: absolute;
		inset: auto 5px 1px;
		height: 3px;
		border-radius: 4px;
		overflow: hidden;
		background: var(--border-color);
		color: var(--accent-primary);
	}
	.track i {
		display: block;
		height: 100%;
		background: currentColor;
	}
	.update-count {
		background: #6cb6ff;
		color: #0b1521;
	}
	.update-count.important {
		background: #facc51;
	}
	.update-count.critical {
		background: #f87171;
	}
	.activity.signal {
		background: #39bd96;
		inset-inline-start: 2px;
		inset-inline-end: auto;
		padding: 0;
	}
	.activity.paused,
	.track.paused {
		background: #e5a749;
	}
	.activity.unread {
		background: #ef6868;
	}
	.activity:empty {
		top: 4px;
		min-width: 8px;
		height: 8px;
	}
	.name:hover,
	header .icon-button:hover,
	.window button:hover {
		background: var(--bg-accent);
	}
	.export {
		margin-inline-start: 8px;
		display: grid;
		background: var(--accent-primary);
		color: var(--text-on-accent);
		height: 34px;
		padding: 0 17px;
		font-weight: 650;
	}
	.project > .icon-button[aria-expanded='false'] {
		background: transparent;
		color: var(--text-secondary);
	}
	.project > .icon-button[aria-expanded='true'] {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.export:hover {
		filter: brightness(1.09);
	}
	.window {
		display: flex;
		height: 100%;
		align-items: center;
		margin-inline-start: 3px;
	}
	.window button {
		width: 40px;
		height: 100%;
		display: grid;
		place-items: center;
		color: var(--text-secondary);
	}
	.window:not(.mac) button:last-child:hover {
		background: #c42b1c;
		color: white;
	}
	.window span {
		font-size: 15px;
	}
	.window.mac {
		padding-right: 10px;
	}
	header .window.mac button {
		width: 22px;
		height: 32px;
		background: transparent;
		color: transparent;
	}
	.window.mac span {
		width: 14px;
		height: 14px;
		border-radius: 50%;
		font:
			bold 13px/14px Arial,
			sans-serif;
		text-align: center;
	}
	.mac .close {
		background: #ff5f57;
	}
	.mac .minimize {
		background: #febc2e;
	}
	.mac .zoom {
		background: #28c840;
	}
	.window.mac:is(:hover, :focus-within) span {
		color: #000a;
	}
	@media (max-width: 1440px) {
		.project {
			max-width: 145px;
		}
		header {
			gap: 2px;
		}
	}
	@media (max-width: 1529px) {
		.editing .brand strong,
		.project:before {
			display: none;
		}
		.window button {
			width: 35px;
		}
		.project {
			max-width: 124px;
		}
	}
	@media (width < 64rem) {
		header.library {
			height: 54px;
		}
		header.library .brand {
			font-size: 14px;
		}

		header {
			height: max(46px, calc(58px * var(--density)));
			padding: 0 9px;
			gap: 1px;
		}
		.brand img {
			width: 24px;
			height: 24px;
		}
		.name {
			font-size: 14px;
			font-weight: 650;
			color: var(--text-primary);
			gap: 4px;
			padding: 0 5px;
		}
		.project {
			max-width: none;
		}
		.export {
			height: 33px;
			padding: 0 11px;
			font-size: 13px;
			border-radius: 8px;
		}
		.popup > button {
			min-height: 40px;
		}
	}

	.export span {
		grid-area: 1/1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
	}
	@media (width < 420px) {
		header.editing {
			padding-inline: 4px;
			gap: 0;
		}
		.editing .grow {
			min-width: 0;
		}
		.export {
			margin-inline-start: 0;
			padding-inline: 6px;
		}
		/* Le libellé de retour peut être plus large que celui de l'export. */
		.export span.invisible {
			display: none;
		}
	}
	@media (width < 360px) {
		header.editing .icon-button {
			width: 33px;
		}
	}
	@media (width>=64rem) {
		.editing .project {
			max-width: clamp(160px, 16vw, 320px);
		}
		.editing .name {
			font-size: 14px;
		}
	}
	@media (64rem<=width<1530px) {
		.export {
			margin-inline-start: 2px;
			padding: 0 9px;
		}
	}
	@media (64rem<=width<1200px) {
		.editing .window button {
			width: 30px;
		}
	}
</style>
