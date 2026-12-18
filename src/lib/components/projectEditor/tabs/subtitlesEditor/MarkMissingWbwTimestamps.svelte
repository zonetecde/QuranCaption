<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import {
		computeMissingWbwTimestamps,
		getSubtitleClipsWithoutWbwTimestamps
	} from '$lib/services/segmentation/review';
	import {
		isWbwComputeBusy,
		runWbwCompute
	} from '$lib/services/translations/WbwComputeStore.svelte';

	let missingWbwSegmentsCount = $derived(
		getSubtitleClipsWithoutWbwTimestamps(globalState.currentProject!).length
	);
	// Occupation hébergée hors composant (store de module) : survit au démontage du
	// Subtitles Editor lors d'une bascule d'onglet/fenêtre dans QC, donc le bouton
	// retrouve son état occupé au remontage et un double calcul est bloqué.
	const projectId = $derived(globalState.currentProject?.detail.id ?? -1);
	const isComputing = $derived(isWbwComputeBusy(projectId));

	/**
	 * Calcule à la demande les timestamps WBW manquants via l'API du Universal Aligner.
	 *
	 * Délègue au store (détaché du composant) : la bascule d'onglet/fenêtre dans QC
	 * n'interrompt plus le calcul, et une notification annonce la fin. Les clips ciblés
	 * sont capturés par référence à l'intérieur de `computeMissingWbwTimestamps`, donc
	 * les résultats se posent sur les bons sous-titres même après une bascule.
	 */
	function handleComputeWbwTimestamps(): void {
		const project = globalState.currentProject;
		if (!project || isComputing) return;
		if (missingWbwSegmentsCount <= 0) {
			toast(get(LL).editor.noMissingWbw());
			return;
		}

		const computeLabel = get(LL).editor.computeTimestamps();
		void runWbwCompute({
			projectId: project.detail.id,
			errorTitle: get(LL).editor.failedToComputeWbwTimestamps(),
			run: async () => {
				const { enriched, total } = await computeMissingWbwTimestamps(project);
				if (enriched > 0) {
					return {
						title: computeLabel,
						body: get(LL).editor.wbwTimestampsComputed({
							enriched,
							total
						}),
						level: 'success'
					};
				}
				return {
					title: computeLabel,
					body: get(LL).editor.noWbwTimestampsComputed(),
					level: 'error'
				};
			}
		});
	}
</script>

{#if missingWbwSegmentsCount > 0}
	<h3 class="text-sm font-medium text-secondary mb-3">{$LL.editor.missingWbwTimestampsShort()}</h3>

	<div class="rounded-lg border border-sky-400/25 bg-sky-500/10 p-3 space-y-3">
		<div class="space-y-2">
			<p class="text-[11px] text-thirdly">
				{$LL.editor.wbwTimestampsMissing({ count: missingWbwSegmentsCount })}
				<span
					class="material-icons align-middle text-[16px]! text-thirdly cursor-help"
					title={$LL.editor.wbwFeatureInfo()}
				>
					help_outline
				</span>
			</p>
		</div>

		<div class="space-y-2">
			<button
				class="w-full px-2 py-1.5 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-primary font-medium flex items-center justify-center gap-1.5 hover:bg-emerald-500/30 transition cursor-pointer text-xs disabled:opacity-60 disabled:cursor-not-allowed"
				type="button"
				onclick={handleComputeWbwTimestamps}
				disabled={isComputing}
			>
				{#if isComputing}
					<span
						class="h-3.5 w-3.5 rounded-full border-2 border-[var(--text-primary)] border-t-transparent animate-spin"
					></span>
				{:else}
					<span class="material-icons text-sm!">auto_awesome</span>
					{$LL.editor.computeTimestamps()}
				{/if}
			</button>
		</div>
	</div>
{/if}
