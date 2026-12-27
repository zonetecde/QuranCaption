<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { onMount, onDestroy } from 'svelte';
	import { time, labels, renderClock } from '../export/monitor';
	import { open } from '@tauri-apps/plugin-dialog';
	import { isAndroid } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import {
		discover,
		restoreGroups,
		localEditions,
		transfer,
		releaseSelection,
		selectLegacy,
		type Result,
		type Source
	} from '$lib/services/project/migration/transfer';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { migrationThumbnail, readThumbnail } from '$lib/services/project/projectThumbnail';
	import Progress from '../shared/Progress.svelte';
	import Dialog from '../shared/Dialog.svelte';
	import Icon from '../shared/Icon.svelte';

	let {
		automatic,
		previewsOnly = false,
		close,
		initial
	}: {
		automatic: boolean;
		previewsOnly?: boolean;
		close: () => void;
		initial?: Awaited<ReturnType<typeof discover>>;
	} = $props();
	const copy = $derived($LL.home.migration);
	let sources = $state<Source[]>([]);
	let denied = $state<string[]>([]);
	let results = $state<Result[]>([]);
	let choice = $state<'allPreviews' | 'recentPreviews' | 'noPreviews'>('recentPreviews');
	let generating = $state(false);
	let created = $state(0);
	let current = $state('');
	let loading = $state(true);
	let running = $state(false);
	let stop = $state(false);
	let confirming = $state(false);
	const pending = $derived(results.length < sources.length || results.some((r) => !r.id));
	const editing = $derived(
		!!initial && (!!globalState.currentProject || globalState.currentPage !== 'home')
	);
	let elapsedTransfer = 0;
	let sent = false;
	const origin = $derived(
		sources.some((s) => s.origin === 'Minbar Caption')
			? sources.some((s) => s.origin === 'Quran Caption 3')
				? 'mixed'
				: 'minbar'
			: sources.some((s) => s.origin === 'Quran Caption 3')
				? 'v3'
				: 'unknown'
	);
	let progress = $state(0);
	let total = $state(0);
	let started = $state(0);
	let baseline = $state(0);
	const elapsed = $derived(running ? Math.max(0, $renderClock - started) : 0);
	const remaining = $derived(
		progress > baseline && elapsed >= 1000 && progress < total
			? Math.max(1000, (elapsed * (total - progress)) / (progress - baseline))
			: NaN
	);
	const statuses = ['done', 'warning', 'duplicate', 'changed', 'failed'] as const;

	onMount(async () => {
		if (previewsOnly) {
			loading = false;
			running = true;
			await generate();
			running = false;
			return;
		}
		const scan = initial ?? (await discover());
		sources = scan.sources;
		denied = scan.denied;
		if (automatic)
			AnalyticsService.track('launch_classified', {
				origin:
					AnalyticsService.appInstallationTracked &&
					!sources.length &&
					!denied.length &&
					!globalState.userProjectsDetails.length
						? 'new'
						: origin
			});
		loading = false;
		if (automatic && !sources.length && !denied.length) {
			dismiss();
			return;
		}
	});
	onDestroy(() => {
		stop = true;
		void releaseSelection(sources);
	});

	/** @returns {void} Laisse finir la copie en cours avant de permettre la fermeture. */
	function dismiss() {
		if (loading || running) return;
		if (previewsOnly) return close();
		if (pending) {
			confirming = !confirming;
			return;
		}
		finish();
	}

	/** @returns {void} Ferme après transfert ou refus explicite. */
	function finish() {
		localStorage.setItem('migration-v4', '1');
		close();
	}

	/** @returns {Promise<void>} Remplace la sélection courante par la sauvegarde choisie. */
	async function choose() {
		const files = await open({
			multiple: true,
			filters: [{ name: 'JSON / ZIP', extensions: ['json', 'zip'] }]
		});
		if (!files) return;
		loading = true;
		try {
			const selected: Source[] = [];
			denied = await selectLegacy(files, selected);
			if (selected.length) {
				await releaseSelection(sources);
				sources = selected;
			}
		} finally {
			loading = false;
		}
	}

	/**
	 * Complète les aperçus sans ouvrir l’éditeur ni modifier les projets.
	 * @returns {Promise<void>} Fin du lot ou arrêt demandé.
	 */
	async function generate() {
		const ids = new Set(
			results.filter((r) => r.status === 'done' || r.status === 'warning').map((r) => r.id)
		);
		const projects = globalState.userProjectsDetails
			.filter((p) => previewsOnly || ids.has(p.id))
			.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
		total =
			!previewsOnly && choice === 'recentPreviews'
				? Math.min(30, projects.length)
				: projects.length;
		generating = true;
		progress = baseline = 0;
		started = Date.now();
		for (const { id, name } of projects.slice(0, total)) {
			if (stop) break;
			current = name;
			try {
				const preview = await readThumbnail(id);
				if (!preview?.jpeg && !stop) {
					await migrationThumbnail(await ProjectService.load(id));
					const saved = await readThumbnail(id);
					if (saved?.jpeg) created++;
				}
			} catch (error) {
				AnalyticsService.diagnose('migration', 'import', error);
				console.warn(error);
			}
			progress++;
		}
		generating = false;
	}

	/** @param {number} [retry] Index à reprendre ou nouvelle copie explicitement demandée.
	 * @returns {Promise<void>} Un seul document actif, y compris lors d'une reprise. */
	async function run(retry?: number) {
		if (running) return;
		running = true;
		stop = false;
		const transferStart = Date.now();
		const first = retry ?? results.length;
		progress = retry === undefined ? first : 0;
		total = retry === undefined ? sources.length : 1;
		baseline = progress;
		started = Date.now();
		current = sources[first].name;
		try {
			const installed = await localEditions();
			for (let i = first; i < sources.length && !stop; i++) {
				current = sources[i].name;
				await new Promise((resolve) => setTimeout(resolve, 16));
				const result = await transfer(
					sources[i],
					installed,
					(name) => (current = name),
					results[i]?.status === 'changed'
				);
				results[i] = result;
				progress++;
				if (retry !== undefined) break;
			}
			if (!stop && results.length === sources.length) {
				await restoreGroups(sources, results);
				if (
					!denied.length &&
					!sources.some((s) => s.origin === 'JSON / ZIP') &&
					results.every((r) => r.id)
				)
					localStorage.setItem('migration-v4-complete', '1');
				if (!sent) {
					const counts = Object.fromEntries(
						statuses.map((k) => [k, results.filter((r) => r.status === k).length])
					);
					AnalyticsService.track('migration_completed', {
						origin,
						detected: sources.length + denied.length,
						selected: sources.length,
						clean: counts.done,
						warnings: counts.warning,
						skipped: counts.duplicate + counts.changed,
						failed: counts.failed,
						missing_media: results.reduce((n, r) => n + (r.missing?.length ?? 0), 0),
						local_translations: results.reduce((n, r) => n + (r.local?.length ?? 0), 0),
						incidents: results.reduce((n, r) => n + (r.issues?.length ?? 0), 0),
						duration_ms: elapsedTransfer + Date.now() - transferStart,
						outcome: counts.failed ? 'partial' : 'completed'
					});
					sent = true;
				}
				if (!isAndroid && choice !== 'noPreviews') await generate();
			}
		} finally {
			elapsedTransfer += Date.now() - transferStart;
			running = false;
		}
	}
</script>

{#if !automatic || sources.length || denied.length}
	<div
		class="modal-wrapper bg-primary"
		class:transferring={running || loading}
		class:settings-overlay={!!initial || previewsOnly}
	>
		<Dialog close={dismiss} showClose={!running}>
			<div class="flex flex-col gap-4 text-primary">
				<h2
					id="dialog-heading"
					class="flex items-center gap-2 pe-6 text-xl font-semibold leading-tight"
				>
					<span class="text-accent-primary"><Icon name="Copy" size={20} /></span>
					{confirming
						? $LL.common.confirmation()
						: generating
							? copy.generating()
							: previewsOnly
								? copy.fillPreviews()
								: running || loading
									? copy.converting()
									: results.length
										? copy.report()
										: automatic
											? copy.title()
											: copy.entry()}
				</h2>
				{#if confirming}
					<p role="alert" class="text-sm leading-relaxed">{copy.warningClose()}</p>
					<button class="btn-accent w-full py-3" onclick={() => (confirming = false)}
						>{copy.resume()}</button
					>
					<button onclick={finish}>{copy.skip()}</button>
				{:else if running || loading}
					{@const percent = total ? (100 * progress) / total : 0}
					<div class="grid min-w-0 gap-4 tabular-nums">
						<div class="grid min-w-0 gap-3">
							{#if running}
								<div role="status" class="flex min-w-0 items-center gap-2 text-sm">
									<span class="text-secondary"><Icon name="FolderOpen" /></span>
									<bdi class="min-w-0 flex-1 truncate" title={current}>{current}</bdi>
									<strong class="text-accent-primary" dir="ltr">{Math.floor(percent)}%</strong>
								</div>
							{/if}
							<Progress
								progress={percent}
								indeterminate={loading}
								label={generating ? copy.generating() : copy.converting()}
							/>
						</div>
						{#if running}
							<dl class="grid grid-cols-3 rounded-lg bg-primary py-3 text-center">
								<div>
									<dt>{$LL.editor.progress()}</dt>
									<dd dir="ltr">{progress} / {total}</dd>
								</div>
								<div class="border-x border-color">
									<dt>{$labels.elapsed()}</dt>
									<dd dir="ltr">{time(elapsed)}</dd>
								</div>
								<div>
									<dt>{$labels.remaining()}</dt>
									<dd dir="ltr">{Number.isFinite(remaining) ? '≈ ' : ''}{time(remaining)}</dd>
								</div>
							</dl>
							<button class="stop" disabled={stop} onclick={() => (stop = true)}
								>{copy.stop()}</button
							>
						{/if}
					</div>
				{:else if previewsOnly}
					<p role="status">{copy.created()} · {created}</p>
					<button class="btn-accent" onclick={close}>{$LL.common.close()}</button>
				{:else}
					{#if denied.length}<p class="text-sm break-words">
							{copy.denied()} — {denied.join(', ')}
						</p>{/if}
					{#if !results.length}
						{#if sources.length}
							<p class="text-sm leading-relaxed">{copy.safe()}</p>
						{/if}
						<div class="grid gap-2">
							{#each [...new Set(sources.map((s) => s.origin))] as origin}
								<div
									class="flex items-center justify-between bg-primary rounded-xl py-3 px-4 font-medium"
								>
									<bdi>{origin}</bdi><strong class="text-accent-primary"
										>{sources.filter((s) => s.origin === origin).length}</strong
									>
								</div>
							{:else}<p>{copy.empty()}</p>{/each}
						</div>
						{#if !isAndroid && sources.length}
							<p class="text-sm leading-relaxed text-secondary">{copy.linkedMedia()}</p>
							<fieldset class="grid gap-1 text-sm">
								<legend class="mb-1 font-semibold">{copy.previewChoice()}</legend>
								<p class="mb-1 text-sm text-secondary">{copy.previewHint()}</p>
								{#each ['recentPreviews', 'allPreviews', 'noPreviews'] as const as option}
									<label
										class="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 cursor-pointer"
									>
										<input type="radio" bind:group={choice} value={option} />
										{copy[option]()}
									</label>
								{/each}
							</fieldset>
						{/if}
					{:else}
						<div class="flex gap-2 flex-wrap text-sm">
							{#each statuses as status}
								{@const count = results.filter((r) => r.status === status).length}
								{#if count}<span class="bg-primary px-3 py-2 rounded-lg"
										>{copy[status]()} <strong>{count}</strong></span
									>{/if}
							{/each}
						</div>
						<ul
							class="max-h-[42dvh] min-w-0 overflow-y-auto overflow-x-hidden text-sm [overflow-wrap:anywhere]"
						>
							{#each results as r, i}
								<li class="border-t border-color py-2.5 pe-2 flex flex-col gap-1">
									<div class="flex items-center gap-2">
										<bdi class="min-w-0 flex-1 font-semibold">{r.name}</bdi>
										{#if r.status === 'done'}
											<span class="text-green-500" role="img" aria-label={copy.done()}
												><Icon name="CircleCheck" size={16} /></span
											>
										{:else if !r.id}
											<button class="text-accent-primary" onclick={() => run(i)}
												>{r.status === 'changed' ? copy.copy() : copy.retry()}</button
											>
										{/if}
									</div>
									{#if r.status !== 'done'}<span class="text-secondary">{copy[r.status]()}</span
										>{/if}
									{#if r.error}<bdi>{r.error}</bdi>{/if}
									{#if r.batch}<span>{copy.batch()}</span>{/if}
									{#if r.local?.length}<span>{copy.local()} — {r.local.join(', ')}</span>{/if}
									{#if r.missing?.length}<span>{copy.missing()} — {r.missing.join(', ')}</span>{/if}
									{#if r.issues?.length}<details>
											<summary>{copy.review()} ({r.issues.length})</summary><bdi
												>{r.issues.join(', ')}</bdi
											>
										</details>{/if}
								</li>
							{/each}
						</ul>
					{/if}
					{#if results.length < sources.length}
						<button class="btn-accent w-full py-3" onclick={() => run()}
							>{results.length ? copy.resume() : copy.start()} ({sources.length -
								results.length})</button
						>
					{/if}
					{#if !results.length}
						<button class="backup text-accent-primary" onclick={choose}>{copy.choose()}</button>
					{:else if results.length === sources.length}
						<button class="btn-accent" onclick={dismiss}
							>{editing ? $LL.common.close() : copy.library()}</button
						>
					{/if}
				{/if}
			</div>
		</Dialog>
	</div>
{/if}

<style>
	button {
		min-height: 40px;
		font-weight: 600;
		font-size: 14px;
	}
	.settings-overlay {
		top: 0;
		height: 100%;
	}
	button.backup {
		font-size: 12px;
		margin-top: -10px;
	}
	dt {
		color: var(--text-secondary);
		font-size: 12px;
		overflow-wrap: anywhere;
	}
	dd {
		font-size: 14px;
		font-weight: 600;
		margin-top: 4px;
	}
	.transferring :global(.compact-sheet-panel) {
		height: auto !important;
		padding-bottom: calc(20px + env(safe-area-inset-bottom));
	}
	button.stop {
		border: 1px solid var(--border-color);
		border-radius: 8px;
		color: var(--text-secondary);
		font-weight: 500;
	}
	button.stop:hover:not(:disabled) {
		background: var(--bg-primary);
		color: var(--text-primary);
	}
</style>
