import { SvelteMap } from 'svelte/reactivity';
import type { Batch, BatchProjectItem, BatchVariant } from '$lib/classes/project/Batch';
import type { BatchOutput } from '$lib/classes/export/Exportation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { beginQueue, promptSession } from '$lib/services/app/promptSession.svelte';

type Plan = { item: BatchProjectItem; v?: BatchVariant };
export type BatchRun = {
	id: string;
	name: string;
	outputs: (BatchOutput & { project: string; projectId: number })[];
	blocked: number;
	skipped: number;
	failures: SvelteMap<number, string>;
};
export const batchRuns = new SvelteMap<string, BatchRun>();

/** Publie le plan confirmé, sans soumettre de travail supplémentaire au moteur.
 * @param {Batch} batch Lot source.
 * @param {Plan[]} plan Sorties réellement demandées dans l'ordre de traitement.
 * @param {number} blocked Échecs des contrôles préalables.
 * @param {number} skipped Fichiers déjà à jour.
 * @returns {BatchRun} Exécution à retirer après la dernière sauvegarde.
 */
export function startRun(batch: Batch, plan: Plan[], blocked: number, skipped = 0): BatchRun {
	const id = crypto.randomUUID();
	const outputs = plan.map(({ item, v }, order) => ({
		runId: id,
		batchId: batch.id,
		name: batch.name,
		order,
		total: plan.length,
		project: item.projectName,
		projectId: item.projectId,
		variantId: v?.id,
		variant: v?.name
	}));
	const run: BatchRun = {
		id,
		name: batch.name,
		outputs,
		blocked,
		skipped,
		failures: new SvelteMap()
	};
	beginQueue(globalState.exportations.some((job) => job.isOnGoing()));
	promptSession.groups++;
	batchRuns.set(id, run);
	if (plan.length) globalState.uiState.showExportMonitor = true;
	return run;
}

/** Libère les résultats après lecture par l'orchestrateur.
 * @param {BatchRun} run Plan confirmé.
 * @returns {void}
 */
export function finishRun(run: BatchRun) {
	if (batchRuns.delete(run.id)) promptSession.groups--;
}

/** Compte seulement les sorties que l'orchestrateur doit encore soumettre.
 * @returns {number} Sorties à ajouter aux tâches du moteur.
 */
export function plannedCount(): number {
	let total = 0;
	for (const run of batchRuns.values()) {
		const submitted = new Set(
			globalState.exportations.filter((j) => j.batch?.runId === run.id).map((j) => j.batch!.order)
		);
		total += run.outputs.filter(
			(o) => !submitted.has(o.order) && !run.failures.has(o.order)
		).length;
	}
	return total;
}
