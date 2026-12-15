<script lang="ts">
	import { installResource } from '$lib/services/translations/translationCatalog.svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ExportState } from '$lib/classes/export/Exportation.svelte';
	import ExportService, { applyExportProgress } from '$lib/services/export/ExportService';
	import LL from '$lib/i18n/i18n-svelte';

	let frame: HTMLIFrameElement | undefined = $state();
	const exportId = $derived(globalState.uiState.activeExportId);

	/**
	 * Seul le coordinateur de l'export courant peut utiliser le canal IPC du parent.
	 * @param {MessageEvent} event Requête du coordinateur.
	 * @returns {Promise<void>} Transmission de la réponse ou de la progression.
	 */
	async function receive({ source, origin, data }: MessageEvent): Promise<void> {
		if (!exportId || !source || source !== frame?.contentWindow || origin !== location.origin)
			return;
		if (data?.type === 'export-progress' && String(data.payload?.exportId) === exportId) {
			applyExportProgress(data.payload);
		} else if (data?.type === 'export-finished' && data.exportId === exportId) {
			globalState.uiState.activeExportId = null;
		} else if (data?.type === 'export-invoke' && typeof data.command === 'string') {
			const response = { type: 'export-result', id: data.id };
			try {
				// Une annulation reçue pendant le chargement doit empêcher le lancement du rendu.
				if (
					data.command === 'render_project' &&
					ExportService.findExportById(Number(exportId))?.currentState === ExportState.Canceled
				) {
					throw new Error('EXPORT_CANCELLED');
				}
				const result =
					data.command === 'resource_install'
						? await installResource(data.args.id, data.args.force)
						: await invoke(data.command, data.args, data.options);
				source.postMessage({ ...response, result }, origin);
			} catch (error) {
				source.postMessage({ ...response, error: String(error) }, origin);
			}
		}
	}
</script>

<svelte:window onmessage={receive} />
{#if exportId}
	<iframe
		bind:this={frame}
		class="pointer-events-none fixed top-0 left-0 size-px opacity-0"
		src={'/exporter?id=' + exportId + '&embedded=1'}
		title={$LL.export.exportVideo()}
		aria-hidden="true"
		tabindex="-1"
	></iframe>
{/if}
