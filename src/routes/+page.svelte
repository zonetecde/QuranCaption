<script lang="ts">
	import { saveBeforeLeave } from '$lib/editor/session/saveBeforeLeave';
	import { display } from '$lib/runes/display.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import { setupAndroidBackGuard } from '$lib/platform/android/back';
	import ExportHost from '$lib/platform/android/ExportHost.svelte';
	import Home from '$lib/components/home/Home.svelte';
	import BatchImportPage from '$lib/components/batch/BatchImportPage.svelte';
	import BatchWorkspace from '$lib/components/batch/BatchWorkspace.svelte';

	import ExportQueue from '$lib/services/export/ExportQueue';
	import ExportService from '$lib/services/export/ExportService';
	import DonationFloatingButton from '$lib/components/home/DonationFloatingButton.svelte';
	import DonationProgressBar from '$lib/components/home/DonationProgressBar.svelte';
	import HomepageMessageBanner from '$lib/components/home/HomepageMessageBanner.svelte';
	import ProjectEditor from '$lib/components/projectEditor/ProjectEditor.svelte';
	import TitleBar from '$lib/components/shell/TitleBar.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { discordService } from '$lib/services/app/DiscordService';
	import { get } from 'svelte/store';
	import LL from '$lib/i18n/i18n-svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { getCurrentWindow, type CloseRequestedEvent } from '@tauri-apps/api/window';
	import { onDestroy, onMount } from 'svelte';
	import toast, { Toaster } from 'svelte-5-french-toast';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { quranAuthService } from '$lib/services/quran/QuranAuthService.svelte';
	import QuranReflectionPrompt from '$lib/components/reflection/QuranReflectionPrompt.svelte';
	import {
		getHomepageMessage,
		type HomepageMessage
	} from '$lib/services/styles/StylePresetLibraryService';

	let allowWindowClose = false;
	let isHandlingCloseRequest = false;
	let unlistenCloseRequest: (() => void) | undefined;
	let homepageMessage = $state<HomepageMessage | null>(null);
	let homepageMessageLoaded = $state(false);
	let homepageMessageVisible = $state(false);

	async function cancelOngoingExports() {
		const ongoingExports = ExportService.currentlyExportingProjects();
		await Promise.all(
			ongoingExports.map((exportation) => ExportQueue.cancel(exportation, 'app_close'))
		);
		await ExportService.saveExports();
		await ExportService.flushExportLogs().catch((error) =>
			console.error('Unable to write export logs:', error)
		);
	}

	/**
	 * Check si des exports sont en cours
	 * @param event
	 */
	async function handleMainWindowClose(event: CloseRequestedEvent) {
		if (allowWindowClose) return;

		const ongoingExports = ExportService.currentlyExportingProjects();

		event.preventDefault();
		if (isHandlingCloseRequest) return;
		isHandlingCloseRequest = true;

		try {
			if (ongoingExports.length > 0) {
				// Si des exports sont en cours alors on demande confirmation
				const confirmed = await ModalManager.confirmModal(
					get(LL).home.exportInProgressWarning(),
					true
				);
				if (!confirmed) return;
				await cancelOngoingExports();
			} else {
				await ExportService.flushExportLogs().catch((error) =>
					console.error('Unable to write export logs:', error)
				);
			}

			const project = globalState.currentProject;
			if (project && !(await saveBeforeLeave(project))) return;
			allowWindowClose = true;
			await getCurrentWindow().close();
		} finally {
			isHandlingCloseRequest = false;
		}
	}

	/**
	 * Masque le message courant et mémorise son contenu pour les prochains lancements.
	 *
	 * @returns {Promise<void>}
	 */
	async function dismissHomepageMessage(): Promise<void> {
		homepageMessageVisible = false;
		if (!homepageMessage || !globalState.settings) return;

		globalState.settings.persistentUiState.dismissedHomepageMessageFingerprint =
			homepageMessage.fingerprint;
		try {
			await Settings.save();
		} catch (error) {
			console.error('Failed to persist homepage message dismissal:', error);
			toast.error(get(LL).donation.failedToSavePreference());
		}
	}

	/**
	 * Charge le message d’accueil sans bloquer les autres services de démarrage.
	 *
	 * @returns {Promise<void>}
	 */
	async function loadHomepageMessage(): Promise<void> {
		try {
			const message = await getHomepageMessage();
			const hasContent = Boolean(
				message.enabled && message.title.trim() && message.description.trim()
			);
			homepageMessage = hasContent ? message : null;
			homepageMessageVisible = Boolean(
				hasContent &&
					message.fingerprint !==
						globalState.settings?.persistentUiState.dismissedHomepageMessageFingerprint
			);
		} catch (error) {
			console.error('Failed to load homepage message:', error);
		} finally {
			homepageMessageLoaded = true;
		}
	}

	onMount(() => display.observeViewport());
	onMount(() => {
		if (isAndroid) return setupAndroidBackGuard();
	});
	$effect(() => {
		const styles = document.documentElement.style;
		styles.setProperty(
			'--compact-scale',
			String(1 + (globalState.settings?.persistentUiState.editorPanelScalePercent ?? -15) / 100)
		);
		if (display.visibleHeight) styles.setProperty('--visible-height', display.visibleHeight + 'px');
		return () => {
			styles.removeProperty('--compact-scale');
			styles.removeProperty('--visible-height');
		};
	});

	onMount(async () => {
		void loadHomepageMessage();
		await quranAuthService.init();

		// Initialiser Discord Rich Presence
		discordService
			.init()
			.then(() => {
				discordService.setIdleState();
			})
			.catch((err) => {
				console.error('Failed to initialize Discord Rich Presence:', err);
			});

		if (!isAndroid)
			unlistenCloseRequest = await getCurrentWindow().onCloseRequested(handleMainWindowClose);
	});

	onDestroy(() => {
		ShortcutService.cleanup();
		unlistenCloseRequest?.();
	});
</script>

{#if isAndroid}<ExportHost />{/if}
<Toaster
	containerClassName={isAndroid || display.compact ? undefined : 'desktop-toasts'}
	containerStyle={isAndroid || display.compact
		? 'inset: calc(env(safe-area-inset-top) + 16px) calc(env(safe-area-inset-right) + 16px) calc(env(safe-area-inset-bottom) + 16px) calc(env(safe-area-inset-left) + 16px)'
		: 'top: calc(var(--titlebar-height) + 12px); clip-path: inset(0 -100% -100%);'}
	toastOptions={{ className: 'app-toast' }}
/>
<QuranReflectionPrompt />

<div
	class="flex flex-col h-screen overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
	class:editor-shell={!!globalState.currentProject}
	class:comfortable={globalState.settings?.persistentUiState.comfortableEditor}
	data-display={display.mode}
	style:height={isAndroid && display.visibleHeight ? `${display.visibleHeight}px` : undefined}
>
	<!-- Barre de titre fixe -->
	<TitleBar />

	<!-- Zone de contenu avec scroll -->
	<main class="flex-1 overflow-auto">
		{#if globalState.currentProject !== null}
			{#key globalState.currentProject.detail.id}
				<ProjectEditor />
			{/key}
		{:else if globalState.currentPage === 'batch-import'}
			<BatchImportPage />
		{:else if globalState.currentPage === 'batch-workspace'}
			<BatchWorkspace />
		{:else}
			<Home />
		{/if}
		<DonationFloatingButton />
		{#if homepageMessage && homepageMessageVisible}
			<HomepageMessageBanner message={homepageMessage} ondismiss={dismissHomepageMessage} />
		{/if}
		<DonationProgressBar suppressed={!homepageMessageLoaded || homepageMessageVisible} />
	</main>
</div>
