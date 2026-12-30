<script lang="ts">
	import { onMount } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { listen } from '@tauri-apps/api/event';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { localTimingLabels } from '$lib/i18n/localTiming';
	import { invokeSegmentation } from '$lib/services/segmentation/operation';
	import type { LocalSegmentationStatus } from '$lib/services/segmentation/types';
	let {
		ready = $bindable(false),
		letters = $bindable(false),
		tilawa = false,
		details = false
	}: { ready?: boolean; letters?: boolean; tilawa?: boolean; details?: boolean } = $props();
	const copy = $derived($LL.editor.recitationAI);
	let status = $state<LocalSegmentationStatus>({ state: 'checking' });
	let switchFailed = $state(false);
	let active = false;
	let revision = 0;
	let download = $state.raw<AbortController>();
	let downloadSize = $state<number>();
	const canDownload = $derived(['missing', 'retry', 'storage'].includes(status.state));

	/** Diffuse uniquement l'état de la modale encore ouverte.
	 * @param {LocalSegmentationStatus} value Diagnostic natif.
	 * @returns {void} Met à jour le bouton de lancement.
	 */
	function update(value: LocalSegmentationStatus) {
		if (!active) return;
		revision++;
		status = value;
		ready = value.state === 'ready';
		if (value.state === 'ready') letters = !!value.letters;
		if ((details || tilawa) && ['missing', 'retry', 'storage'].includes(value.state)) {
			const before = revision;
			void invoke<number>('recitation_engine_download_size', { tilawa }).then(
				(size) => {
					if (active && revision === before) downloadSize = size;
				},
				() => {}
			);
		}
	}
	/** Lit l'état initial ou reprend explicitement une installation interrompue.
	 * @param {boolean} retry Demande de reprise.
	 * @param {boolean} upgrade Mise à jour définitive demandée par l’utilisateur.
	 * @returns {Promise<void>} Diagnostic du moteur.
	 */
	async function refresh(retry = false, upgrade = false) {
		switchFailed = false;
		try {
			if (retry) {
				update({ state: 'checking' });
				const controller = new AbortController();
				download = controller;
				try {
					if (tilawa) {
						update(
							await invokeSegmentation<LocalSegmentationStatus>(
								'tilawa_status',
								controller.signal,
								{ install: true }
							)
						);
						return;
					}
					await invokeSegmentation(
						'prepare_recitation_engine',
						controller.signal,
						upgrade ? { letters: true } : undefined
					);
				} catch (error) {
					if (!upgrade) throw error;
					switchFailed = !controller.signal.aborted;
				} finally {
					download = undefined;
				}
				if (!active) return;
			}
			const before = revision;
			const value = await invoke<LocalSegmentationStatus>(
				tilawa ? 'tilawa_status' : 'recitation_engine_status'
			);
			if (revision === before) update(value);
		} catch {
			update({ state: 'retry' });
		}
	}
	onMount(() => {
		active = true;
		ready = false;
		const off = listen<LocalSegmentationStatus>(tilawa ? 'tilawa-status' : 'qrtt-status', (e) =>
			update(e.payload)
		);
		void off.then(
			() => {
				if (active) void refresh();
			},
			() => update({ state: 'retry' })
		);
		return () => {
			active = false;
			download?.abort();
			void off.then(
				(fn) => fn(),
				() => {}
			);
		};
	});
</script>

<div role="status" class="space-y-2">
	{#if status.state === 'ready'}
		<div class="flex flex-wrap items-center justify-between gap-2 text-sm">
			<div class="space-y-0.5">
				<p class="font-medium">
					{tilawa ? 'Tilawa v6' : letters ? copy.letterEngine() : copy.classicEngine()}
				</p>
				{#if !details}<p class="text-teal-400">✓ {$LL.editor.readyToUse()}</p>{/if}
			</div>
			{#if !tilawa && !letters}
				<button
					class="btn-accent inline-flex min-h-10 max-w-full items-center justify-center gap-2 px-4 py-2 font-semibold focus-visible:ring-2 max-lg:min-h-11 max-sm:w-full"
					type="button"
					title={copy.useClassic()}
					disabled={!!download}
					onclick={() => refresh(true, true)}
				>
					<span class="material-icons text-lg" aria-hidden="true">system_update_alt</span>
					{copy.useLetters()}
				</button>
			{/if}
		</div>
		{#if switchFailed && !letters}<p class="text-yellow-300">{copy.switchFailed()}</p>{/if}
	{:else if status.state === 'downloading'}
		<p>{copy.prepare()} {status.progress}%</p>
		<progress class="w-full" aria-label={copy.prepare()} value={status.progress} max="100"
		></progress>
		{#if download}
			<button
				class={details ? 'btn w-full min-h-11 font-semibold' : 'btn'}
				type="button"
				onclick={() => download?.abort()}>{$LL.common.cancel()}</button
			>
		{/if}
	{:else}
		<p>{copy[status.state]()}</p>
		{#if canDownload && !download}
			{#if downloadSize !== undefined}
				<p class="pb-2 text-secondary">
					{$localTimingLabels.localTimingData({
						size: new Intl.NumberFormat($locale, {
							style: 'unit',
							unit: 'megabyte',
							maximumFractionDigits: 1
						}).format(downloadSize / 1000000)
					})}
				</p>
			{/if}
			<button
				class="btn-accent w-full min-h-11 px-4 py-2.5 font-semibold focus-visible:ring-2"
				type="button"
				onclick={() => refresh(true)}
			>
				{status.state === 'missing'
					? $LL.common.download()
					: $LL.editor.retrySegmentation()}</button
			>
		{/if}
	{/if}
</div>
