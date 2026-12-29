<script lang="ts">
	import { Channel, invoke } from '@tauri-apps/api/core';
	import { onMount } from 'svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { classifyFailure } from '$lib/services/app/analyticsDiagnostics';

	import { copyExportText } from '../export/monitor';
	import MediaInstallHelp from './MediaInstallHelp.svelte';

	let {
		onRequiredState,
		onSkip
	}: {
		onRequiredState?: (ready: boolean) => void;
		onSkip?: () => void;
	} = $props();
	type Package = 'media' | 'yt-dlp' | 'deno';
	type Tool = {
		package: Package;
		state: 'installed' | 'detected' | 'missing' | 'incompatible';
		installedVersion?: string;
		availableVersion: string;
		updateAvailable: boolean;
		revision: number;
		size: number;
		zipSize?: number | null;
		windowsBuild?: number;
	};
	type Progress = {
		phase: 'downloading' | 'verifying' | 'extracting' | 'testing';
		received: number;
		total: number;
	};
	type ErrorKey =
		| 'unavailable'
		| 'busy'
		| 'catalogue_changed'
		| 'network'
		| 'verification'
		| 'installation';

	const names = { media: 'FFmpeg FFprobe', 'yt-dlp': 'yt-dlp', deno: 'Deno' };
	let tools = $state<Tool[]>([]);
	const mediaTool = $derived(tools.find((tool) => tool.package === 'media'));
	const mediaReady = $derived(mediaTool?.state === 'installed' || mediaTool?.state === 'detected');
	let checking = $state(false);
	let checkedUpdates = $state(false);
	let error = $state<ErrorKey>();
	let diagnostic = $state('');
	let zipRetry = $state<Tool>();
	let manual = $state(false);
	const setupSurface = $derived(onRequiredState ? 'startup' : 'settings');
	let active = $state<Package>();
	let progress = $state<Progress>();
	const copy = $derived($LL.settings.mediaDependencies);
	const descriptions = $derived({ media: copy.media, 'yt-dlp': copy.youtube, deno: copy.runtime });
	const sizes = $derived(
		new Intl.NumberFormat($locale, {
			style: 'unit',
			unit: 'megabyte',
			maximumFractionDigits: 1
		})
	);

	/**
	 * Conserve le diagnostic sans les chemins locaux du compte Windows.
	 * @param {unknown} failure Erreur native ou échec de la commande.
	 * @param {string} step Opération en cours.
	 * @returns {Record<string, unknown>} Codes techniques sans texte libre pour la télémétrie.
	 */
	function showError(failure: unknown, step: string): Record<string, unknown> {
		const native =
			failure && typeof failure === 'object' ? (failure as Record<string, unknown>) : {};
		const code = native.code ?? failure;
		const detail = String(native.detail ?? failure);
		error =
			typeof code === 'string' && Object.hasOwn(copy.error, code)
				? (code as ErrorKey)
				: 'installation';
		diagnostic = [
			step,
			error,
			detail.replace(/(?:[a-z]:[\\/]|\\\\)[^\r\n]*/gi, '[path]').slice(0, 2048)
		]
			.filter((line, i, lines) => lines.indexOf(line) === i)
			.join('\n');
		const kind = [
			['timed out', 'timeout'],
			['exited with', 'process_exit'],
			['feature missing', 'missing_feature'],
			['Incompatible', 'incompatible'],
			['could not verify the sample', 'invalid_sample'],
			['Unexpected executable size', 'executable_size'],
			['Unexpected executable SHA-256', 'executable_hash']
		].find(([message]) => detail.includes(message))?.[1];
		const cause = classifyFailure(failure, {});
		return {
			error_code: error,
			install_step: native.step,
			os_code: cause?.os_code,
			http_status: cause?.http_status,
			diagnostic_code: cause?.diagnostic_code === 'unknown' ? undefined : cause?.diagnostic_code,
			diagnostic_kind: native.step === 'postcheck' ? native.state : kind
		};
	}

	/**
	 * Relève les outils locaux, avec consultation du catalogue signé si demandée.
	 * @param {boolean} updates Recherche de nouvelles versions.
	 * @param {boolean} recheck Nouvelle détection demandée par l'utilisateur.
	 * @returns {Promise<void>} Fin de la vérification.
	 */
	async function refresh(updates: boolean, recheck = false): Promise<void> {
		checking = true;
		if (!recheck || (!manual && !zipRetry)) {
			zipRetry = undefined;
			error = undefined;
			manual = false;
		}
		checkedUpdates = false;
		try {
			tools = await invoke<Tool[]>(
				updates ? 'media_dependencies_check_updates' : 'media_dependencies_status'
			);
			checkedUpdates = updates;
			if (recheck) {
				AnalyticsService.track(
					mediaReady ? 'media_tools_detected' : 'media_tools_detection_failed',
					{
						setup_surface: setupSurface,
						windows_build: mediaTool?.windowsBuild,
						error_code: mediaReady ? undefined : (mediaTool?.state ?? 'missing')
					}
				);
				if (mediaReady) {
					zipRetry = undefined;
					error = undefined;
					manual = false;
					window.dispatchEvent(new Event('qc-media-tools'));
				}
			}
		} catch (failure) {
			const codes = showError(failure, updates ? 'Check updates' : 'Detect media tools');
			AnalyticsService.track('media_tools_detection_failed', {
				setup_surface: setupSurface,
				windows_build: mediaTool?.windowsBuild,
				operation: updates ? 'media_tools' : undefined,
				diagnostic_step: updates ? 'refresh' : 'detect',
				...codes
			});
			if (!updates) manual = recheck;
		} finally {
			checking = false;
			reportRequiredState();
		}
	}

	/**
	 * Télécharge le composant affiché et reçoit les étapes de préparation depuis Rust.
	 * @param {Tool} tool Composant dont la taille et la révision ont été présentées.
	 * @param {boolean} useZip Utiliser l’archive ZIP de secours.
	 * @returns {Promise<void>} Fin de l'installation ou affichage de l'erreur.
	 */
	async function install(tool: Tool, useZip = false): Promise<void> {
		active = tool.package;
		zipRetry = undefined;
		manual = false;
		const started = Date.now();
		const media = tool.package === 'media';
		const repair =
			tool.state === 'incompatible' || (tool.state === 'installed' && !tool.updateAvailable);
		const context = {
			setup_surface: setupSurface,
			archive: tool.package === 'yt-dlp' ? 'exe' : useZip || tool.package === 'deno' ? 'zip' : '7z',
			tool_release: tool.availableVersion,
			revision: tool.revision,
			windows_build: tool.windowsBuild
		};
		if (media) AnalyticsService.track('media_tools_install_started', context);
		const total = useZip ? (tool.zipSize ?? tool.size) : tool.size;
		progress = { phase: 'downloading', received: 0, total };
		error = undefined;
		checkedUpdates = false;
		try {
			const onProgress = new Channel<Progress>();
			onProgress.onmessage = (event) => {
				if (active === tool.package) progress = event;
			};
			tools = await invoke<Tool[]>('install_media_dependency', {
				package: tool.package,
				revision: tool.revision,
				useZip,
				repair,
				onProgress
			});
			const state = tools.find((item) => item.package === tool.package)?.state ?? 'missing';
			if (state !== 'installed' && state !== 'detected') {
				throw { code: 'installation', step: 'postcheck', state, detail: copy.state[state]() };
			}
			if (media) {
				AnalyticsService.track('media_tools_installed', {
					...context,
					duration_ms: Date.now() - started
				});
				window.dispatchEvent(new Event('qc-media-tools'));
			}
		} catch (failure) {
			if (failure === 'catalogue_changed') await refresh(false);
			const codes = showError(
				failure,
				`${names[tool.package]} ${tool.availableVersion} (r${tool.revision})${useZip ? ' ZIP' : ''} · ${progress.phase} · ${progress.received}/${progress.total} B`
			);
			if (tool.zipSize && error && ['installation', 'network', 'verification'].includes(error)) {
				zipRetry = tool;
			}
			if (media) {
				manual =
					useZip ||
					error === 'unavailable' ||
					(!tool.zipSize && error !== 'busy' && error !== 'catalogue_changed');
			}
			AnalyticsService.track('media_tools_install_failed', {
				...context,
				...codes,
				operation: media ? undefined : tool.package,
				diagnostic_step: tool.updateAvailable ? 'update' : repair ? 'repair' : 'install',
				install_phase: progress.phase,
				received_bytes: progress.received,
				total_bytes: progress.total,
				duration_ms: Date.now() - started
			});
		} finally {
			active = undefined;
			reportRequiredState();
			progress = undefined;
		}
	}

	/** @returns {void} Débloque le démarrage uniquement après validation native du couple FFmpeg et FFprobe. */
	function reportRequiredState(): void {
		onRequiredState?.(mediaReady);
	}

	onMount(() => void refresh(false));
</script>

<section
	class="space-y-4"
	aria-labelledby="media-dependencies-title"
	aria-busy={checking || !!active}
>
	<header>
		<h3 id="media-dependencies-title" class="text-lg font-semibold text-primary">
			{copy.title()}
		</h3>
		{#if !onRequiredState}<p class="text-sm text-secondary">{copy.description()}</p>{/if}
	</header>

	{#if !onRequiredState && checking && tools.length === 0}
		<p class="text-sm text-secondary" role="status">{copy.checking()}</p>
	{/if}

	{#each tools.filter((tool) => !onRequiredState || tool.package === 'media') as tool (tool.package)}
		<article class="space-y-3 rounded-xl border border-color bg-primary p-4">
			<div class="flex flex-wrap items-start justify-between gap-2">
				<div class="min-w-0 flex-1">
					<h4 class="font-semibold text-primary"><bdi>{names[tool.package]}</bdi></h4>
					<p class="text-sm text-secondary">{descriptions[tool.package]()}</p>
				</div>
				<span class="text-xs font-medium text-secondary" aria-live="polite">
					{copy.state[tool.state]()}
					{#if tool.installedVersion}
						<bdi>{tool.installedVersion}</bdi>{/if}
				</span>
			</div>

			{#if active === tool.package && progress}
				{@const downloading = progress.phase === 'downloading'}
				<div class="space-y-1">
					<div class="flex justify-between gap-2 text-xs text-secondary" aria-live="polite">
						<span>{copy.phase[progress.phase]()}</span>
						{#if downloading}
							<span>{Math.round((progress.received / progress.total) * 100)} %</span>
						{/if}
					</div>
					<progress
						class="block h-2 w-full accent-accent-primary"
						aria-label={copy.phase[progress.phase]()}
						value={downloading ? progress.received : undefined}
						max={progress.total}
					></progress>
				</div>
			{:else if tool.state !== 'detected' && (!onRequiredState || tool.state !== 'installed')}
				<div class="flex flex-wrap items-center justify-between gap-2">
					<span class="text-xs text-secondary">
						<bdi>{tool.availableVersion}</bdi>
						{sizes.format(tool.size / 1_000_000)}
					</span>
					<button
						type="button"
						class="{tool.state === 'installed' && !tool.updateAvailable
							? 'rounded-lg border border-color hover:bg-accent'
							: 'btn-accent'} px-3 py-1.5 text-sm disabled:opacity-50"
						disabled={checking || !!active}
						onclick={() => void install(tool)}
					>
						{tool.updateAvailable
							? copy.update()
							: tool.state === 'missing'
								? copy.install()
								: copy.repair()}
					</button>
				</div>
			{/if}
		</article>
	{/each}

	{#if error}
		<div
			role="alert"
			class="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-primary"
		>
			<p>{copy.error[error]()}</p>
			{#if zipRetry?.zipSize && !checking}
				{@const retryTool = zipRetry}
				<button
					type="button"
					class="btn-accent mt-3 px-3 py-2"
					onclick={() => void install(retryTool, true)}
				>
					{$LL.common.retry()} · <bdi>ZIP ({sizes.format(zipRetry.zipSize / 1_000_000)})</bdi>
				</button>
			{/if}
			<details class="mt-2">
				<summary class="cursor-pointer">{$LL.common.details()}</summary>
				<pre
					dir="ltr"
					class="my-2 max-h-40 overflow-auto whitespace-pre-wrap break-all select-text text-xs">{diagnostic}</pre>
				<button type="button" class="underline" onclick={() => copyExportText(diagnostic, true)}
					>{$LL.export.copyErrorButton()}</button
				>
			</details>
			{#if manual}
				<MediaInstallHelp manager="winget" />
			{/if}
			{#if onSkip && !active && !checking}
				<p class="mt-3">{copy.skipWarning()}</p>
				<button
					type="button"
					class="mt-1 underline underline-offset-2"
					onclick={() => {
						AnalyticsService.track('media_tools_skipped', { setup_surface: setupSurface });
						onSkip?.();
					}}>{copy.skip()}</button
				>
			{/if}
		</div>
	{:else if checkedUpdates && !tools.some((tool) => tool.updateAvailable)}
		<p role="status" class="text-sm text-secondary">{copy.noUpdates()}</p>
	{/if}
	<div class="flex flex-wrap gap-2">
		<button
			type="button"
			class="rounded-lg border border-color px-3 py-2 text-sm text-primary hover:bg-accent disabled:opacity-50"
			disabled={checking || !!active}
			onclick={() => void refresh(false, true)}
		>
			{copy.recheck()}
		</button>
		{#if !onRequiredState}
			<button
				type="button"
				class="rounded-lg border border-color px-3 py-2 text-sm text-primary hover:bg-accent disabled:opacity-50"
				disabled={checking || !!active}
				onclick={() => void refresh(true)}
			>
				{copy.checkUpdates()}
			</button>
		{/if}
	</div>
</section>
