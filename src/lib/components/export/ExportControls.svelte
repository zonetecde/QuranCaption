<script lang="ts">
	import {
		type default as Exportation,
		ExportKind,
		ExportState
	} from '$lib/classes/export/Exportation.svelte';
	import ExportQueue from '$lib/services/export/ExportQueue';
	import ExportService from '$lib/services/export/ExportService';
	import Icon from '../shared/Icon.svelte';
	import Item from '../shared/MenuItem.svelte';
	import { labels as t } from './monitor';
	let {
		job,
		cancel,
		menu = false
	}: { job: Exportation; cancel: () => void; menu?: boolean } = $props();
	const paused = $derived(job.pausedAt != null);
	/** @returns {void} Transmet la pause volontaire ou la reprise à la file. */
	function togglePause() {
		job.manualPause = !paused;
		void ExportQueue.processExportQueue();
	}
</script>

{#if job.isOnGoing() && !ExportService.foreignJobs.has(job)}
	{#if job.currentState !== ExportState.WaitingForRecord && job.exportKind === ExportKind.Video && (!paused || job.manualPause)}
		{@const action = paused ? $t.resumeVideo() : $t.pauseVideo()}
		{#if menu}
			<Item onclick={togglePause}><Icon name={paused ? 'Play' : 'Pause'} />{action}</Item>
		{:else}
			<button class="ico" aria-label={action} title={action} onclick={togglePause}
				><Icon name={paused ? 'Play' : 'Pause'} /></button
			>
		{/if}
	{/if}
	{#if menu}
		<Item onclick={cancel}><Icon name="X" />{$t.cancelExport()}</Item>
	{:else}
		<button
			class="ico stop"
			aria-label={$t.cancelExport()}
			title={$t.cancelExport()}
			onclick={cancel}
			><span class="material-icons-outlined" aria-hidden="true">stop_circle</span></button
		>
	{/if}
{/if}
