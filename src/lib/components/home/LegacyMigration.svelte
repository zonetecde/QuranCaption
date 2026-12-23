<script lang="ts">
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
	import Progress from '../shared/Progress.svelte';
	import Dialog from '../shared/Dialog.svelte';
	import Icon from '../shared/Icon.svelte';

	let {
		automatic,
		close,
		initial
	}: { automatic: boolean; close: () => void; initial?: Awaited<ReturnType<typeof discover>> } =
		$props();
	const copy = $derived($LL.home.migration);
	let sources = $state<Source[]>([]);
	let denied = $state<string[]>([]);
	let results = $state<Result[]>([]);
	let current = $state('');
	let loading = $state(true);
	let running = $state(false);
	let stop = $state(false);
	let confirming = $state(false);
	const pending = $derived(results.length < sources.length || results.some((r) => !r.id));
	const editing = $derived(
		!!initial && (!!globalState.currentProject || globalState.currentPage !== 'home')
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
		const scan = initial ?? (await discover());
		sources = scan.sources;
		denied = scan.denied;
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
		if (loading) return;
		if (running) {
			stop = true;
			return;
		}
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

	/** @param {number} [retry] Index à reprendre ou nouvelle copie explicitement demandée.
	 * @returns {Promise<void>} Un seul document actif, y compris lors d'une reprise. */
	async function run(retry?: number) {
		if (running) return;
		running = true;
		stop = false;
		const first = retry ?? results.length;
		progress = retry === undefined ? first : 0;
		total = retry === undefined ? sources.length : 1;
		baseline = progress;
		started = Date.now();
		let preview: Promise<void> | undefined;
		current = sources[first].name;
		try {
			const installed = await localEditions();
			for (let i = first; i < sources.length && !stop; i++) {
				current = sources[i].name;
				await new Promise((resolve) => setTimeout(resolve, 16));
				const { thumbnail, ...result } = await transfer(
					sources[i],
					installed,
					(name) => (current = name),
					results[i]?.status === 'changed'
				);
				results[i] = result;
				// Au plus une miniature en attente derrière celle en cours.
				await preview;
				preview = thumbnail?.then(() => {
					progress++;
				});
				if (!thumbnail) progress++;
				if (retry !== undefined) break;
			}
			await preview;
			if (!stop && results.length === sources.length) await restoreGroups(sources, results);
		} finally {
			running = false;
		}
	}
</script>

{#if !automatic || sources.length || denied.length}
	<div
		class="modal-wrapper bg-primary"
		class:transferring={running || loading}
		class:settings-overlay={!!initial}
	>
		<Dialog close={dismiss}>
			<div class="flex flex-col gap-4 text-primary">
				<div class="flex items-center gap-2 text-accent-primary text-sm font-semibold">
					<Icon name="Copy" size={19} /> Quran Caption 4
				</div>
				<h2 id="dialog-heading" class="text-xl font-semibold leading-tight">
					{confirming
						? $LL.common.confirmation()
						: running || loading
							? copy.converting()
							: results.length
								? copy.report()
								: copy.title()}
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
							<Progress progress={percent} indeterminate={loading} label={copy.converting()} />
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
				{:else}
					{#if denied.length}<p class="text-sm break-words">
							{copy.denied()} — {denied.join(', ')}
						</p>{/if}
					{#if !results.length}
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
						<p class="text-sm leading-relaxed">{isAndroid ? copy.safe() : copy.linkedMedia()}</p>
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
