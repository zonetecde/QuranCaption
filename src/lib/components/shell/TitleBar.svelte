<script lang="ts">
	import { shortcutTitle, actionLabel } from '$lib/i18n/shortcutKey';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { saveBeforeLeave } from '$lib/editor/session/saveBeforeLeave';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { capabilities } from '$lib/platform/capabilities';
	import { getCurrentWindow } from '@tauri-apps/api/window';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import EditableText from '../shared/EditableText.svelte';
	import ExportService from '$lib/services/export/ExportService';
	import ExportMonitor from '../export/ExportMonitor.svelte';
	import ModalManager from '../modals/ModalManager';
	import { discordService } from '$lib/services/app/DiscordService';
	import { VersionService } from '$lib/services/app/VersionService.svelte';
	import { slide, fade } from 'svelte/transition';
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

	let showHelpPopover = $state(false);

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
		const currentWindow = await getCurrentWindow();
		if (await currentWindow.isDecorated()) {
			await currentWindow.setDecorations(false);
		}
		await currentWindow.close();
	}

	// Fermer le monitor quand on clique ailleurs
	function handleClickOutside(event: Event) {
		if (globalState.uiState.showExportMonitor) {
			const exportButton = document.getElementById('export-button');
			const exportMonitor = document.querySelector('[aria-labelledby="export-monitor-title"]');

			if (
				exportButton &&
				exportMonitor &&
				!exportButton.contains(event.target as Node) &&
				!exportMonitor.contains(event.target as Node)
			) {
				globalState.uiState.showExportMonitor = false;
			}
		}

		if (showHelpPopover) {
			const helpButton = document.getElementById('help-popover-button');
			const helpPopover = document.getElementById('help-popover');

			if (
				helpButton &&
				helpPopover &&
				!helpButton.contains(event.target as Node) &&
				!helpPopover.contains(event.target as Node)
			) {
				showHelpPopover = false;
			}
		}
	}
	$effect(() => {
		const key = globalState.settings?.shortcuts.EDITOR.SETTINGS;
		if (key)
			return ShortcutService.registerShortcut({
				key,
				enabled: () => !globalState.uiState.isTourActive,
				onKeyDown: () => ModalManager.settingsModal()
			});
	});
</script>

<svelte:window on:click={handleClickOutside} />

<header
	data-tauri-drag-region
	dir="ltr"
	class="bg-titlebar shadow-md p-2 flex items-center justify-between relative shrink-0 z-50 h-12 lg:h-10"
>
	<div class="flex items-center min-w-0 space-x-1 lg:space-x-5">
		<button
			class="flex min-w-0 items-center space-x-2 cursor-pointer lg:shrink-0"
			disabled={globalState.uiState.isTourActive}
			onclick={async () => {
				if (isBatchReviewActive()) {
					await leaveBatchReview('batch');
					discordService.setIdleState();
					return;
				}

				const project = globalState.currentProject;
				const batchId = project?.detail.batchId ?? null;
				if (project) {
					if (!(await saveBeforeLeave(project))) return;
					globalState.currentProject = null;
				}
				globalState.currentBatchId = batchId;
				globalState.currentPage = batchId === null ? 'home' : 'batch-workspace';
				// Discord Rich Presence
				discordService.setIdleState();
			}}
		>
			{#if globalState.currentProject}<span class="material-icons lg:hidden!">home</span>{/if}
			<img
				class={['text-indigo-400 w-8 pb-0.25', globalState.currentProject && 'max-lg:hidden']}
				alt="Logo"
				src="favicon.png"
			/>
			<h1
				class={[
					'text-lg font-semibold text-primary pt-0.75 truncate',
					globalState.currentProject && 'max-lg:sr-only'
				]}
			>
				Quran Caption
			</h1>
		</button>

		{#if VersionService.latestUpdate?.hasUpdate}
			<button
				class="w-10 cursor-pointer rounded-full hover:bg-gray-700 relative"
				type="button"
				onclick={() => ModalManager.newUpdateModal(VersionService.latestUpdate!)}
				aria-label={$LL.home.updateAvailableTitle()}
			>
				<span class="material-icons pt-2">system_update</span>
				<p
					class="absolute top-1.25 right-1.5 w-2.5 h-2.5 rounded-full bg-blue-400 outline outline-blue-600 animate-pulse"
				></p>
			</button>
		{/if}

		{#if globalState.currentProject}
			<div class="flex items-center gap-1">
				<button
					class="w-8 h-8 rounded-full duration-100 flex items-center justify-center text-primary hover:bg-accent disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-transparent"
					type="button"
					disabled={globalState.uiState.isTourActive || !$projectHistoryAvailability.canUndo}
					title={shortcutTitle(
						actionLabel('UNDO'),
						globalState.settings?.shortcuts.EDITOR.UNDO.keys
					)}
					onclick={() => ProjectHistoryManager.undo()}
				>
					<span class="material-icons text-[20px]!">undo</span>
				</button>
				<button
					class="w-8 h-8 rounded-full duration-100 flex items-center justify-center text-primary hover:bg-accent disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-transparent"
					type="button"
					disabled={globalState.uiState.isTourActive || !$projectHistoryAvailability.canRedo}
					title={shortcutTitle(
						actionLabel('REDO'),
						globalState.settings?.shortcuts.EDITOR.REDO.keys
					)}
					onclick={() => ProjectHistoryManager.redo()}
				>
					<span class="material-icons text-[20px]!">redo</span>
				</button>
			</div>

			{#if isBatchReviewActive() && globalState.currentProject.detail.batchId === globalState.shared.batchReview.batchId}
				<BatchReviewNavigation />
			{:else}
				<EditableText
					historyLabel="rename project"
					bind:value={globalState.currentProject.detail.name}
					text={$LL.home.projectName()}
					maxLength={ProjectDetail.NAME_MAX_LENGTH}
					disabled={globalState.uiState.isTourActive}
					parentClasses="min-w-0 max-lg:[&>span]:hidden lg:absolute lg:left-1/2 lg:-translate-x-1/2 lg:pr-[18px]"
					textClasses="max-lg:truncate"
				></EditableText>
			{/if}
		{/if}
	</div>
	<div class="flex items-center shrink-0 max-lg:[&>button]:w-9 lg:space-x-2">
		<button
			class="w-10 cursor-pointer rounded-full hover:bg-accent"
			type="button"
			disabled={globalState.uiState.isTourActive}
			title={shortcutTitle(
				actionLabel('SETTINGS'),
				globalState.settings?.shortcuts.EDITOR.SETTINGS.keys
			)}
			onclick={ModalManager.settingsModal}
			aria-haspopup="dialog"
			aria-expanded={globalState.uiState.isSettingsOpen}
		>
			<span class="material-icons pt-2">settings</span>
		</button>

		<!-- Si un projet est actif, alors on affiche les outils -->
		{#if globalState.currentProject}
			<button
				class="w-10 cursor-pointer rounded-full hover:bg-accent"
				type="button"
				disabled={globalState.uiState.isTourActive}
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

		<button
			id="help-popover-button"
			class="w-10 cursor-pointer rounded-full hover:bg-gray-700 relative"
			type="button"
			disabled={globalState.uiState.isTourActive}
			onclick={(event) => {
				event.stopPropagation();
				showHelpPopover = !showHelpPopover;
			}}
			aria-haspopup="dialog"
			aria-expanded={showHelpPopover}
		>
			<span class="material-icons pt-2">help_outline</span>
			{#if showHelpPopover}
				<div
					id="help-popover"
					dir="auto"
					class="absolute right-0 mt-2 w-96 bg-primary border border-color rounded-lg shadow-lg p-4 z-50 text-sm text-secondary"
					transition:slide
				>
					<div class="flex items-center justify-between mb-2">
						<h3 class="text-base font-semibold text-primary">{$LL.home.needAssistance()}</h3>
						<!-- svelte-ignore node_invalid_placement_ssr -->
						<button
							class="material-icons text-secondary hover:text-primary"
							type="button"
							onclick={(event) => {
								event.stopPropagation();
								showHelpPopover = false;
							}}
						>
							close
						</button>
					</div>
					<p class="text-thirdly text-left text-xs mb-3">
						{$LL.home.assistanceDescription()}
					</p>
					<div class="rounded-md overflow-hidden border border-color mb-3">
						<iframe
							class="w-full aspect-video"
							src="https://www.youtube.com/embed/vCRUjzATRDk"
							title={$LL.home.quranCaptionOverview()}
							allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
							allowfullscreen
						></iframe>
					</div>
					<!-- svelte-ignore node_invalid_placement_ssr -->
					<button
						class="btn-accent w-full text-center py-2 text-sm font-medium"
						type="button"
						onclick={async () => {
							await openUrl('https://qurancaption-project.vercel.app/documentation');
							showHelpPopover = false;
						}}
					>
						{$LL.home.openOnlineDocumentation()}
					</button>
				</div>
			{/if}
		</button>
		<button
			id="export-button"
			class="w-10 cursor-pointer rounded-full hover:bg-gray-700 relative"
			type="button"
			disabled={globalState.uiState.isTourActive}
			onclick={() => {
				globalState.uiState.showExportMonitor = !globalState.uiState.showExportMonitor;
			}}
		>
			<span class="material-icons pt-2">file_download</span>

			{#if ExportService.currentlyExportingProjects().length > 0}
				<p
					class="absolute top-0.5 -right-1 w-4 flex items-center pt-0.5 justify-center text-xs h-4 rounded-full bg-blue-400 outline outline-blue-600 animate-pulse"
				>
					{ExportService.currentlyExportingProjects().length}
				</p>
			{/if}
		</button>
		{#if capabilities.windowControls}
			<button
				class="w-10 cursor-pointer rounded-full hover:bg-accent"
				type="button"
				onclick={minimizeButtonClick}
			>
				<span class="material-icons pt-2">minimize</span>
			</button>
			<button
				class="w-10 cursor-pointer rounded-full hover:bg-accent"
				type="button"
				onclick={maximalizeButtonClick}
			>
				<span class="material-icons pt-2">crop_square</span>
			</button>
			<button
				class="w-10 cursor-pointer rounded-full hover:bg-red-600"
				type="button"
				onclick={closeButtonClick}
			>
				<span class="material-icons pt-2">close</span>
			</button>
		{/if}
	</div>
</header>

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
