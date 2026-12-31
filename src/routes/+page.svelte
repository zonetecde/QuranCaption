<script lang="ts">
	import { prepareWindowClose } from '$lib/editor/session/saveBeforeLeave';
	import { display } from '$lib/runes/display.svelte';
	import { isAndroid, isIOS, isMobile } from '$lib/platform/capabilities';
	import { setupAndroidBackGuard } from '$lib/platform/android/back';
	import { onExportNotificationClick } from '$lib/platform/android/exportNotifications';
	import Home from '$lib/components/home/Home.svelte';
	import { BatchWorkspaceWorkflow } from '$lib/services/batch/BatchWorkspaceWorkflow.svelte';
	import BatchWorkspace from '$lib/components/batch/BatchWorkspace.svelte';

	import ProjectEditor from '$lib/components/projectEditor/ProjectEditor.svelte';
	import TitleBar from '$lib/components/shell/TitleBar.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { discordService } from '$lib/services/app/DiscordService';
	import { getCurrentWebview } from '@tauri-apps/api/webview';
	import { isTauri } from '@tauri-apps/api/core';
	import { getCurrentWindow, type CloseRequestedEvent } from '@tauri-apps/api/window';
	import { onDestroy, onMount } from 'svelte';
	import { Toaster } from 'svelte-5-french-toast';
	import { quranAuthService } from '$lib/services/quran/QuranAuthService.svelte';
	let allowWindowClose = false;
	let isHandlingCloseRequest = false;
	let unlistenCloseRequest: (() => void) | undefined;
	/**
	 * Check si des exports sont en cours
	 * @param event
	 */
	async function handleMainWindowClose(event: CloseRequestedEvent) {
		if (allowWindowClose) return;

		event.preventDefault();
		if (isHandlingCloseRequest) return;
		isHandlingCloseRequest = true;

		try {
			if (!(await prepareWindowClose())) return;
			allowWindowClose = true;
			await getCurrentWindow().close();
		} catch (error) {
			allowWindowClose = false;
			throw error;
		} finally {
			isHandlingCloseRequest = false;
		}
	}

	onMount(() => display.observeViewport());
	onMount(() => {
		if (isAndroid) return setupAndroidBackGuard();
	});
	onMount(() => {
		if (!isAndroid) return;
		return onExportNotificationClick(() => {
			globalState.uiState.showExportMonitor = true;
		});
	});
	let desktopZoom = 0;
	$effect(() => {
		if (isMobile || !isTauri()) return;
		const percent = globalState.settings?.persistentUiState.desktopScalePercent ?? 0;
		if (percent === desktopZoom) return;
		desktopZoom = percent;
		void getCurrentWebview()
			.setZoom(1 + percent / 100)
			.catch(console.error);
	});
	$effect(() => {
		const styles = document.documentElement.style;
		const scale = isMobile
			? 1 + (globalState.settings?.persistentUiState.editorPanelScalePercent ?? -15) / 100
			: 1;
		if (isMobile) styles.setProperty('--ui-scale', String(scale));
		if (display.visibleHeight) {
			// Sur iPhone plein écran, WebKit retire parfois les zones sûres déjà réservées par le shell.
			const fullscreen =
				isIOS && screen.width === display.width && display.visibleHeight >= display.height - 1;
			const height = fullscreen ? screen.height : display.visibleHeight;
			styles.setProperty('--visible-height', height / scale + 'px');
		}
		return () => {
			styles.removeProperty('--ui-scale');
			styles.removeProperty('--visible-height');
		};
	});

	onMount(async () => {
		await quranAuthService.init();

		// Initialiser Discord Rich Presence
		void discordService.setIdleState();

		if (!isMobile)
			unlistenCloseRequest = await getCurrentWindow().onCloseRequested(handleMainWindowClose);
	});

	onDestroy(() => {
		ShortcutService.cleanup();
		unlistenCloseRequest?.();
	});
</script>

<Toaster
	containerClassName={isAndroid || display.compact ? undefined : 'desktop-toasts'}
	containerStyle={isAndroid || display.compact
		? 'inset: calc(env(safe-area-inset-top) + 16px) calc(env(safe-area-inset-right) + 16px) calc(env(safe-area-inset-bottom) + 16px) calc(env(safe-area-inset-left) + 16px)'
		: 'top: calc(var(--titlebar-height) + 12px); clip-path: inset(0 -100% -100%);'}
	toastOptions={{ className: 'app-toast' }}
/>

<div
	class="flex flex-col h-screen overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
	class:editor-shell={!!globalState.currentProject}
	class:comfortable={globalState.settings?.persistentUiState.comfortableEditor}
	data-display={display.mode}
	style:height={isMobile ? 'var(--visible-height, 100dvh)' : undefined}
>
	<!-- Barre de titre fixe -->
	<TitleBar />

	<!-- Zone de contenu avec scroll -->
	<main class="flex-1 overflow-auto">
		{#if globalState.currentPage === 'batch-workspace' && (!globalState.currentProject || BatchWorkspaceWorkflow.running.has(globalState.currentBatchId ?? -1))}
			<!-- Conserver les files et leur progression pendant la relecture. -->
			<div class="relative isolate h-full" hidden={!!globalState.currentProject}>
				<BatchWorkspace />
			</div>
		{/if}
		{#if globalState.currentProject !== null}
			{#key globalState.currentProject.detail.id}
				<ProjectEditor />
			{/key}
		{:else if globalState.currentPage !== 'batch-workspace'}
			<Home />
		{/if}
	</main>
</div>
