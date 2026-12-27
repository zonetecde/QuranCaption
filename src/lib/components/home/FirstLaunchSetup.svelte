<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { onMount } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { getCurrentWindow } from '@tauri-apps/api/window';
	import { capabilities } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import QPCFontProvider from '$lib/services/styles/FontProvider';
	import {
		library,
		localLibrary,
		syncLibrary
	} from '$lib/services/translations/translationCatalog.svelte';
	import LanguageSwitcher from '../shared/LanguageSwitcher.svelte';
	import { copyExportText } from '../export/monitor';
	import MediaDependencies from '../settings/MediaDependencies.svelte';
	import MediaInstallHelp from '../settings/MediaInstallHelp.svelte';
	import FirstLaunchLanguageModal from './modals/FirstLaunchLanguageModal.svelte';

	let { complete }: { complete: () => void } = $props();
	const native = capabilities.mediaTools === 'native';
	const managed = capabilities.mediaTools === 'managed';
	const copy = $derived($LL.settings.resources);
	let chooseLanguage = $state(
		native && !globalState.settings?.persistentUiState.hasSelectedLanguage
	);
	let first = $state<boolean>();
	let mediaReady = $state<boolean | undefined>(native ? true : undefined);
	let bundleDiagnostic = $state('');
	let packageManager = $state<string | null>();
	let retriedBundle = $state(false);
	let preparing = $state(true);
	let fontReady = $state(false);
	const connected = $derived(Object.values(library.catalogs).some((catalog) => !!catalog?.synced));
	const resourcesReady = $derived(!preparing && (fontReady || connected));
	const visible = $derived(first === true || mediaReady === false);

	/** @returns {Promise<void>} Teste les outils fournis par le paquet macOS ou Linux. */
	async function checkBundle(): Promise<void> {
		retriedBundle = mediaReady === false;
		mediaReady = undefined;
		const context = { setup_surface: 'startup', archive: 'bundled' };
		try {
			const tools = await invoke<
				{
					name: string;
					resolved_path: string | null;
					version_output: string | null;
					error_code: string | null;
					package_manager?: string | null;
					attempts: { outcome: string }[];
				}[]
			>('diagnose_media_binaries', { requiredOnly: true });
			packageManager = tools[0]?.package_manager;
			bundleDiagnostic = tools
				.map(
					(tool) =>
						`${tool.name}: ${tool.error_code ?? (tool.version_output?.startsWith(tool.name + ' version ') ? 'OK' : 'Invalid version')} · ${tool.attempts.map((attempt) => attempt.outcome).join(', ')}`
				)
				.join('\n');
			const failed = ['ffmpeg', 'ffprobe'].find(
				(name) =>
					!tools.some(
						(tool) =>
							tool.name === name &&
							tool.resolved_path &&
							tool.version_output?.startsWith(name + ' version ')
					)
			);
			mediaReady = !failed;
			if (failed) {
				const tool = tools.find((item) => item.name === failed);
				AnalyticsService.track('media_tools_detection_failed', {
					...context,
					install_step: failed,
					error_code:
						tool?.error_code?.toLowerCase() ?? (tool?.resolved_path ? 'invalid_version' : 'missing')
				});
			} else if (retriedBundle) AnalyticsService.track('media_tools_detected', context);
		} catch (error) {
			AnalyticsService.track('media_tools_detection_failed', {
				...context,
				error_code: 'invoke_failed'
			});
			console.error('FFmpeg / FFprobe', error);
			bundleDiagnostic =
				'diagnose_media_binaries: ' + String(error).replace(/\/Users\/[^/]+/g, '/Users/…');
			mediaReady = false;
		}
	}

	/** @returns {Promise<void>} Utilise le disque dès le deuxième lancement et relance les transferts manquants sur demande. */
	async function prepare(): Promise<void> {
		preparing = true;
		const started = Date.now();
		try {
			await localLibrary();
			first ??= !library.installed.qpc2?.item && !connected;
			const sync = syncLibrary();
			try {
				await QPCFontProvider.loadLayout();
				fontReady = true;
			} catch (error) {
				console.warn('QPC V2', error);
				// Un fournisseur joignable suffit pour démarrer avec Hafs en cas de panne du CDN et de GitHub.
				if (first && !connected) await sync;
			}
		} catch (error) {
			AnalyticsService.diagnose('startup', 'initialize', error);
			console.error('Resource setup', error);
			first = true;
		} finally {
			preparing = false;
			if (first)
				AnalyticsService.track('resources_finished', {
					outcome: fontReady || connected ? 'completed' : 'failed',
					duration_ms: Date.now() - started,
					failure_stage: 'startup',
					reason: fontReady || connected ? undefined : navigator.onLine ? 'unknown' : 'network'
				});
		}
	}

	onMount(() => {
		void prepare();
		if (!native && !managed) void checkBundle();
	});

	$effect(() => {
		if (!chooseLanguage && first === false && mediaReady) complete();
	});
</script>

<svelte:window
	ononline={() => {
		if (first && !preparing && !fontReady) void prepare();
	}}
/>

{#if chooseLanguage}
	<FirstLaunchLanguageModal confirm={() => (chooseLanguage = false)} />
{/if}
<div
	class="fixed inset-0 overflow-auto bg-primary text-primary pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
	class:hidden={chooseLanguage || !visible}
>
	{#if !native}
		<div data-tauri-drag-region class="flex justify-end p-2">
			<button
				class="grid size-9 place-items-center rounded-lg hover:bg-red-600"
				aria-label={$LL.common.close()}
				onclick={() => getCurrentWindow().close()}
			>
				<span class="material-icons" aria-hidden="true">close</span>
			</button>
		</div>
	{/if}
	<div class="mx-auto flex min-h-[85dvh] max-w-xl flex-col justify-center p-4">
		<section
			class="space-y-5 rounded-2xl border border-color bg-secondary p-5 shadow-xl sm:p-7"
			aria-labelledby="welcome-title"
		>
			<header class="flex items-center justify-between gap-3">
				<img src="/favicon.png" alt="" class="size-14 rounded-xl" />
				{#if !native}<LanguageSwitcher />{/if}
			</header>
			<div class="space-y-2">
				<h1 id="welcome-title" class="text-2xl font-bold">{copy.welcome()}</h1>
				{#if first}
					<p class="text-sm text-secondary">{copy.connection()}</p>
				{/if}
			</div>
			{#if first}
				<div class="rounded-xl border border-color bg-primary p-4 space-y-3">
					<div class="flex items-center justify-between gap-3" role="status">
						<bdi class="font-semibold">{copy.mushafFont()}</bdi>
						{#if fontReady}
							<span class="text-sm">{$LL.settings.mediaDependencies.state.installed()}</span>
						{:else if preparing}
							<span class="text-sm"
								>{$LL.settings.mediaDependencies.phase.downloading()}
								{library.progress.qpc2 ?? 0} %</span
							>
						{/if}
					</div>
					{#if preparing}
						<progress
							aria-label={copy.mushafFont()}
							class="block h-2 w-full accent-accent-primary"
							max="100"
							value={library.progress.qpc2}
						></progress>
					{:else if !fontReady}
						<p role="alert" class="text-sm text-primary">
							{connected ? copy.hafsFallback() : copy.offline()}
						</p>
						<button class="btn-accent px-4 py-2" onclick={() => void prepare()}
							>{$LL.common.retry()}</button
						>
					{/if}
				</div>
			{/if}
			{#if managed}
				<MediaDependencies
					onRequiredState={(ready) => (mediaReady = ready)}
					onSkip={resourcesReady ? complete : undefined}
				/>
			{:else if mediaReady === false}
				<div
					role="alert"
					class="space-y-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm"
				>
					<p>{copy.reinstallTools()}</p>
					<details>
						<summary class="cursor-pointer">{$LL.common.details()}</summary>
						<pre
							dir="ltr"
							class="my-2 whitespace-pre-wrap break-all select-text text-xs">{bundleDiagnostic}</pre>
						<button class="underline" onclick={() => copyExportText(bundleDiagnostic, true)}
							>{$LL.export.copyErrorButton()}</button
						>
					</details>
					{#if retriedBundle}
						<MediaInstallHelp
							manager={import.meta.env.TAURI_ENV_PLATFORM === 'macos' ? 'brew' : packageManager}
						/>
					{/if}
					{#if resourcesReady}
						<button
							class="underline underline-offset-2"
							onclick={() => {
								AnalyticsService.track('media_tools_skipped', { setup_surface: 'startup' });
								complete();
							}}>{$LL.settings.mediaDependencies.skip()}</button
						>
					{/if}
				</div>
				<button class="btn-accent px-4 py-2" onclick={() => void checkBundle()}
					>{$LL.common.retry()}</button
				>
			{/if}
			<button
				class="btn-accent w-full py-3 disabled:opacity-50"
				disabled={!mediaReady || !resourcesReady}
				onclick={complete}>{$LL.home.continue()}</button
			>
		</section>
	</div>
</div>
