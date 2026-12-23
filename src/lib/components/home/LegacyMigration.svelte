<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { open } from '@tauri-apps/plugin-dialog';
	import LL from '$lib/i18n/i18n-svelte';
	import { openProject } from '$lib/editor/session/openProject';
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
	import Dialog from '../shared/Dialog.svelte';
	import Icon from '../shared/Icon.svelte';

	let { automatic, close }: { automatic: boolean; close: () => void } = $props();
	const copy = $derived($LL.home.migration);
	let sources = $state<Source[]>([]);
	let denied = $state<string[]>([]);
	let results = $state<Result[]>([]);
	let current = $state('');
	let loading = $state(true);
	let running = $state(false);
	let stop = $state(false);
	let progress = $state(0);
	let total = $state(0);
	const statuses = ['done', 'warning', 'duplicate', 'changed', 'failed'] as const;

	onMount(async () => {
		const scan = await discover();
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
		localStorage.setItem('migration-v4', '1');
		close();
	}

	/** @returns {Promise<void>} Ajoute uniquement les sauvegardes choisies par l'utilisateur. */
	async function choose() {
		const files = await open({
			multiple: true,
			filters: [{ name: 'JSON / ZIP', extensions: ['json', 'zip'] }]
		});
		if (!files) return;
		loading = true;
		try {
			denied.push(...(await selectLegacy(files, sources)));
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
		current = sources[first].name;
		try {
			const installed = await localEditions();
			for (let i = first; i < sources.length && !stop; i++) {
				current = sources[i].name;
				await new Promise((resolve) => setTimeout(resolve, 16));
				results[i] = await transfer(
					sources[i],
					installed,
					(name) => (current = name),
					results[i]?.status === 'changed'
				);
				progress++;
				if (retry !== undefined) break;
			}
			if (!stop && results.length === sources.length) await restoreGroups(sources, results);
		} finally {
			running = false;
		}
	}

	/** @param {number} id Identifiant vérifié. @returns {Promise<void>} Ouverture dans l'éditeur V4. */
	async function edit(id: number) {
		if (await openProject(id)) dismiss();
	}
</script>

{#if !automatic || sources.length || denied.length}
	<div class="modal-wrapper bg-primary">
		<Dialog close={dismiss}>
			<div class="flex flex-col gap-4 text-primary">
				<div class="flex items-center gap-2 text-accent-primary text-sm font-semibold">
					<Icon name="Copy" size={19} /> Quran Caption 4
				</div>
				<h2 id="dialog-heading" class="text-xl font-semibold leading-tight">
					{running || loading ? copy.converting() : results.length ? copy.report() : copy.title()}
				</h2>
				{#if running || loading}
					<div role="status" class="grid gap-3">
						<bdi class="truncate">{current}</bdi>
						<progress class="w-full h-2" value={loading ? undefined : progress} max={total || 1}
						></progress>
						{#if running}
							<strong>{progress} / {total}</strong>
							<button disabled={stop} onclick={() => (stop = true)}>{copy.stop()}</button>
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
						<p class="text-sm leading-relaxed">{copy.safe()}</p>
						<p class="text-sm text-secondary leading-relaxed">{copy.notice()}</p>
						<button class="inline-flex items-center gap-2 text-accent-primary" onclick={choose}
							><Icon name="FolderOpen" />{copy.choose()}</button
						>
					{:else}
						<div class="flex gap-2 flex-wrap text-sm">
							{#each statuses as status}
								{@const count = results.filter((r) => r.status === status).length}
								{#if count}<span class="bg-primary px-3 py-2 rounded-lg"
										>{copy[status]()} <strong>{count}</strong></span
									>{/if}
							{/each}
						</div>
						<div class="max-h-[42dvh] overflow-y-auto text-sm">
							{#each results as r, i}
								<div class="border-t border-color py-3 grid gap-1 break-words">
									<div class="flex items-center justify-between gap-2">
										<bdi class="font-semibold">{r.name}</bdi>
										{#if r.id}<button
												class="text-accent-primary shrink-0"
												onclick={() => edit(r.id!)}>{$LL.home.openProject()}</button
											>
										{:else}<button class="text-accent-primary" onclick={() => run(i)}
												>{r.status === 'changed' ? copy.copy() : copy.retry()}</button
											>{/if}
									</div>
									<span class="text-secondary">{copy[r.status]()}</span>
									{#if r.error}<bdi>{r.error}</bdi>{/if}
									{#if r.batch}<span>{copy.batch()}</span>{/if}
									{#if r.local?.length}<span>{copy.local()} — {r.local.join(', ')}</span>{/if}
									{#if r.missing?.length}<span>{copy.missing()} — {r.missing.join(', ')}</span>{/if}
									{#if r.issues?.length}<details>
											<summary>{copy.review()} ({r.issues.length})</summary><bdi
												>{r.issues.join(', ')}</bdi
											>
										</details>{/if}
								</div>
							{/each}
						</div>
					{/if}
					{#if results.length < sources.length}
						<button class="btn-accent w-full py-3" onclick={() => run()}
							>{results.length ? copy.resume() : copy.start()} ({sources.length -
								results.length})</button
						>
					{/if}
					<button class:btn-accent={!!results.length} onclick={dismiss}
						>{results.length ? copy.library() : copy.later()}</button
					>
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
	progress {
		accent-color: var(--accent-primary);
	}
</style>
