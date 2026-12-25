<script lang="ts">
	import { Channel, invoke } from '@tauri-apps/api/core';
	import { onMount } from 'svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';

	import { copyExportText } from '../export/monitor';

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
	let checking = $state(false);
	let checkedUpdates = $state(false);
	let error = $state<ErrorKey>();
	let diagnostic = $state('');
	let zipRetry = $state<Tool>();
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
	 * @returns {void}
	 */
	function showError(failure: unknown, step: string): void {
		const code =
			failure && typeof failure === 'object' && 'code' in failure ? failure.code : failure;
		const detail =
			failure && typeof failure === 'object' && 'detail' in failure ? failure.detail : failure;
		error =
			typeof code === 'string' && Object.hasOwn(copy.error, code)
				? (code as ErrorKey)
				: 'installation';
		diagnostic = [
			step,
			error,
			String(detail)
				.replace(/(?:[a-z]:[\\/]|\\\\)[^\r\n]*/gi, '[path]')
				.slice(0, 2048)
		]
			.filter((line, i, lines) => lines.indexOf(line) === i)
			.join('\n');
	}

	/**
	 * Relève les outils locaux, avec consultation du catalogue signé si demandée.
	 * @param {boolean} updates Recherche de nouvelles versions.
	 * @returns {Promise<void>} Fin de la vérification.
	 */
	async function refresh(updates: boolean): Promise<void> {
		checking = true;
		zipRetry = undefined;
		error = undefined;
		checkedUpdates = false;
		try {
			tools = await invoke<Tool[]>(
				updates ? 'media_dependencies_check_updates' : 'media_dependencies_status'
			);
			checkedUpdates = updates;
		} catch (failure) {
			showError(failure, updates ? 'Check updates' : 'Detect media tools');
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
		const total = useZip ? (tool.zipSize ?? tool.size) : tool.size;
		progress = { phase: 'downloading', received: 0, total };
		error = undefined;
		checkedUpdates = false;
		try {
			const onProgress = new Channel<Progress>();
			onProgress.onmessage = (event) => (progress = event);
			tools = await invoke<Tool[]>('install_media_dependency', {
				package: tool.package,
				revision: tool.revision,
				useZip,
				repair:
					tool.state === 'incompatible' || (tool.state === 'installed' && !tool.updateAvailable),
				onProgress
			});
			if (tool.package === 'media') window.dispatchEvent(new Event('qc-media-tools'));
		} catch (failure) {
			if (failure === 'catalogue_changed') await refresh(false);
			showError(
				failure,
				`${names[tool.package]} ${tool.availableVersion} (r${tool.revision})${useZip ? ' ZIP' : ''} · ${progress.phase} · ${progress.received}/${progress.total} B`
			);
			if (tool.zipSize && error && ['installation', 'network', 'verification'].includes(error)) {
				zipRetry = tool;
			}
		} finally {
			active = undefined;
			reportRequiredState();
			progress = undefined;
		}
	}

	/** @returns {void} Débloque le démarrage uniquement après validation native du couple FFmpeg et FFprobe. */
	function reportRequiredState(): void {
		onRequiredState?.(
			tools.some(
				(tool) =>
					tool.package === 'media' && (tool.state === 'installed' || tool.state === 'detected')
			)
		);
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
			{#if zipRetry?.zipSize}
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
			{#if onSkip && !active && !checking}
				<p class="mt-3">{copy.skipWarning()}</p>
				<button type="button" class="mt-1 underline underline-offset-2" onclick={onSkip}
					>{copy.skip()}</button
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
			onclick={() => void refresh(false)}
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
