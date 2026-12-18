<script lang="ts">
	import { onMount } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { listen } from '@tauri-apps/api/event';
	import LL from '$lib/i18n/i18n-svelte';
	import type { LocalSegmentationStatus } from '$lib/services/segmentation/types';
	let { ready = $bindable(false) }: { ready?: boolean } = $props();
	const copy = $derived($LL.editor.recitationAI);
	let status = $state<LocalSegmentationStatus>({ state: 'checking' });
	let active = false;
	let revision = 0;

	/** Diffuse uniquement l'état de la modale encore ouverte.
	 * @param {LocalSegmentationStatus} value Diagnostic natif.
	 * @returns {void} Met à jour le bouton de lancement.
	 */
	function update(value: LocalSegmentationStatus) {
		if (!active) return;
		revision++;
		status = value;
		ready = value.state === 'ready';
	}
	/** Lit l'état initial ou reprend explicitement une installation interrompue.
	 * @param {boolean} retry Demande de reprise.
	 * @returns {Promise<void>} Diagnostic du moteur.
	 */
	async function refresh(retry = false) {
		try {
			if (retry) {
				update({ state: 'checking' });
				await invoke('prepare_recitation_engine');
				if (!active) return;
			}
			const before = revision;
			const value = await invoke<LocalSegmentationStatus>('recitation_engine_status');
			if (revision === before) update(value);
		} catch {
			update({ state: 'retry' });
		}
	}
	onMount(() => {
		active = true;
		ready = false;
		const off = listen<LocalSegmentationStatus>('qrtt-status', (e) => update(e.payload));
		void off.then(
			() => {
				if (active) void refresh();
			},
			() => update({ state: 'retry' })
		);
		return () => {
			active = false;
			void off.then(
				(fn) => fn(),
				() => {}
			);
		};
	});
</script>

<div role="status" class="space-y-2">
	{#if status.state === 'ready'}<p class="text-teal-400">✓ {$LL.editor.readyToUse()}</p>
	{:else if status.state === 'downloading'}
		<p>{copy.prepare()} · {status.progress}%</p>
		<progress class="w-full" value={status.progress} max="100"></progress>
	{:else}
		<p>{copy[status.state]()}</p>
		{#if ['missing', 'retry', 'storage'].includes(status.state)}
			<button class="btn" onclick={() => refresh(true)}>{$LL.editor.retrySegmentation()}</button>
		{/if}
	{/if}
</div>
