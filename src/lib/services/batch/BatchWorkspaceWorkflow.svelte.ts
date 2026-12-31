import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { runBatchWorkerPool } from './BatchWorkerPool';
import type { Batch, BatchProjectItem } from '$lib/classes/project/Batch';

export type BatchWorkspaceOperation =
	| 'media'
	| 'segmentation'
	| 'translation'
	| 'aiSplitLongSubtitles'
	| 'aiTrimTranslations'
	| 'variants'
	| `edit:${string}`
	| 'addEdition'
	| 'background'
	| 'style'
	| 'export'
	| 'delete';

export class BatchWorkspaceWorkflow {
	static readonly running = new SvelteMap<number, BatchWorkspaceWorkflow>();
	readonly pending = new SvelteMap<BatchWorkspaceOperation, SvelteSet<number> | null>();
	private readonly waiting = new Set<() => void>();
	batch = $state<Batch | null>(null);
	selectedProjectIds: Set<number> = $state(new Set());

	/** @param {Batch | null} [batch] Manifeste partagé avec l'éditeur pendant les opérations. */
	constructor(batch: Batch | null = null) {
		this.batch = batch;
	}

	/** @returns {BatchWorkspaceOperation | null} Première opération encore en cours. */
	get activeOperation(): BatchWorkspaceOperation | null {
		return this.pending.keys().next().value ?? null;
	}

	/** @param {BatchWorkspaceOperation} operation Action demandée. @returns {boolean} Compatibilité avec les files actives. */
	canBegin(operation: BatchWorkspaceOperation): boolean {
		if (!this.pending.size) return true;
		if (operation === 'delete' || this.isGlobalOperationActive() || this.isActive(operation))
			return false;
		// L'import JSON et l'IA utilisent le même moteur de segmentation exclusif.
		return !(
			(operation === 'segmentation' && this.isActive('edit:importSeg')) ||
			(operation === 'edit:importSeg' && this.isActive('segmentation'))
		);
	}

	/**
	 * Réserve les projets ciblés, ou tout le lot pour une modification de sa structure.
	 * @param {BatchWorkspaceOperation} operation Opération à lancer.
	 * @param {Iterable<number>} [ids] Projets concernés.
	 * @returns {boolean} Réservation obtenue.
	 */
	begin(operation: BatchWorkspaceOperation, ids?: Iterable<number>): boolean {
		if ((!ids && this.pending.size) || !this.canBegin(operation)) return false;
		this.pending.set(operation, ids ? new SvelteSet(ids) : null);
		if (this.batch) BatchWorkspaceWorkflow.running.set(this.batch.id, this);
		return true;
	}

	/** @param {BatchWorkspaceOperation} operation File concernée. @param {number} [id] Projet terminé, ou toute la file. @returns {void} */
	release(operation: BatchWorkspaceOperation, id?: number): void {
		if (id === undefined) this.pending.delete(operation);
		else this.pending.get(operation)?.delete(id);
		for (const resume of this.waiting) resume();
		this.waiting.clear();
	}

	/** @param {BatchWorkspaceOperation} operation Opération terminée. @returns {void} */
	finish(operation: BatchWorkspaceOperation): void {
		this.release(operation);
		if (!this.pending.size && this.batch) BatchWorkspaceWorkflow.running.delete(this.batch.id);
	}

	/** @param {number} id Projet à ouvrir. @returns {boolean} Projet libre de toute écriture. */
	canOpen(id: number): boolean {
		for (const ids of this.pending.values()) if (!ids || ids.has(id)) return false;
		return true;
	}

	/** @param {BatchWorkspaceOperation} operation Action visée. @param {number} id Projet ciblé. @returns {boolean} Projet réservé par cette action. */
	has(operation: BatchWorkspaceOperation, id: number): boolean {
		return this.pending.get(operation)?.has(id) ?? false;
	}

	/** @param {number} id Projet ciblé. @returns {boolean} Une opération doit encore produire les sous-titres. */
	createsSubtitles(id: number): boolean {
		return (
			this.has('segmentation', id) ||
			this.has('edit:importSeg', id) ||
			this.has('edit:timingRows', id) ||
			this.has('edit:transcribe', id)
		);
	}

	/**
	 * Seules les demandes antérieures comptent, même si d'autres arrivent pendant l'attente.
	 * @param {BatchWorkspaceOperation} operation File à exécuter.
	 * @param {number} id Projet ciblé.
	 * @returns {boolean} Une opération précédente réserve encore ce projet.
	 */
	isWaiting(operation: BatchWorkspaceOperation, id: number): boolean {
		for (const [key, ids] of this.pending) {
			if (key === operation) break;
			if (ids?.has(id)) return true;
		}
		return false;
	}

	/** @param {BatchWorkspaceOperation} operation File à exécuter. @param {number} id Projet ciblé. @returns {Promise<void>} Fin des opérations précédentes. */
	async waitFor(operation: BatchWorkspaceOperation, id: number): Promise<void> {
		while (this.isWaiting(operation, id))
			await new Promise<void>((resume) => this.waiting.add(resume));
	}

	/**
	 * Prend la prochaine ligne disponible sans immobiliser les workers sur les premières du lot.
	 * @param {BatchWorkspaceOperation} operation File à exécuter.
	 * @param {BatchProjectItem[]} remaining Projets encore à distribuer.
	 * @returns {Promise<BatchProjectItem>} Projet disponible.
	 */
	async takeReady(
		operation: BatchWorkspaceOperation,
		remaining: BatchProjectItem[]
	): Promise<BatchProjectItem> {
		while (true) {
			const index = remaining.findIndex((item) => !this.isWaiting(operation, item.projectId));
			if (index >= 0) return remaining.splice(index, 1)[0];
			await new Promise<void>((resume) => this.waiting.add(resume));
		}
	}

	/** @param {BatchWorkspaceOperation} operation File recherchée. @returns {boolean} File active. */
	isActive(operation: BatchWorkspaceOperation): boolean {
		return this.pending.has(operation);
	}

	/**
	 * Indique si l'opération active bloque toute la table des projets.
	 * @returns {boolean} `true` pour les opérations globales.
	 */
	isGlobalOperationActive(): boolean {
		return [...this.pending.values()].some((ids) => ids === null);
	}

	/**
	 * Remplace la sélection courante par les identifiants fournis.
	 * @param {Iterable<number>} projectIds Identifiants à sélectionner.
	 * @returns {void}
	 */
	replaceSelection(projectIds: Iterable<number>): void {
		this.selectedProjectIds = new Set(projectIds);
	}

	/**
	 * Inverse la sélection d'un projet.
	 * @param {number} projectId Identifiant du projet concerné.
	 * @returns {void}
	 */
	toggleProject(projectId: number): void {
		const next = new Set(this.selectedProjectIds);
		if (next.has(projectId)) next.delete(projectId);
		else next.add(projectId);
		this.selectedProjectIds = next;
	}

	/**
	 * Sélectionne les projets consultables ou vide une sélection déjà complète.
	 * @param {BatchProjectItem[]} projects Projets affichés dans le workspace.
	 * @returns {void}
	 */
	toggleAllProjects(projects: BatchProjectItem[]): void {
		const selected = new Set(this.selectedProjectIds);
		const clear = this.areAllProjectsSelected(projects);
		for (const { projectId } of projects) {
			if (clear) selected.delete(projectId);
			else selected.add(projectId);
		}
		this.replaceSelection(selected);
	}

	/**
	 * Retourne les projets sélectionnés dans leur ordre d'affichage.
	 * @param {BatchProjectItem[]} projects Projets affichés dans le workspace.
	 * @returns {BatchProjectItem[]} Projets dont l'identifiant est sélectionné.
	 */
	getSelectedProjects(projects: BatchProjectItem[]): BatchProjectItem[] {
		return projects.filter((project) => this.selectedProjectIds.has(project.projectId));
	}

	/**
	 * Indique si tous les projets affichés sont sélectionnés.
	 * @param {BatchProjectItem[]} projects Projets affichés dans le workspace.
	 * @returns {boolean} `true` lorsque la sélection couvre une liste non vide.
	 */
	areAllProjectsSelected(projects: BatchProjectItem[]): boolean {
		return (
			projects.length > 0 &&
			projects.every((project) => this.selectedProjectIds.has(project.projectId))
		);
	}
}

/**
 * Distribue les projets disponibles au pool en respectant les réservations du lot.
 * @param {Batch} batch Manifeste actif.
 * @param {BatchWorkspaceOperation} operation File du traitement.
 * @param {BatchProjectItem[]} items Projets réservés.
 * @param {number} concurrency Nombre maximal de traitements simultanés.
 * @param {(item: BatchProjectItem) => Promise<void>} process Traitement complet d'un projet.
 * @returns {Promise<void>} Fin de tous les traitements.
 */
export async function runBatchProjects(
	batch: Batch,
	operation: BatchWorkspaceOperation,
	items: BatchProjectItem[],
	concurrency: number,
	process: (item: BatchProjectItem) => Promise<void>
): Promise<void> {
	const flow = BatchWorkspaceWorkflow.running.get(batch.id);
	if (!flow?.isActive(operation)) return runBatchWorkerPool(items, concurrency, process);
	const remaining = [...items];
	await runBatchWorkerPool(items, concurrency, async () => {
		const item = await flow.takeReady(operation, remaining);
		try {
			await process(item);
		} finally {
			flow.release(operation, item.projectId);
		}
	});
}

export type Scope = 'selection' | 'filtered' | 'all';
/** Résout la portée sans élargir une sélection vide.
 * @param {BatchProjectItem[]} projects Lot ordonné.
 * @param {BatchProjectItem[]} filtered Résultats visibles.
 * @param {Set<number>} ids Sélection persistée.
 * @param {Scope} scope Portée demandée.
 * @returns {BatchProjectItem[]} Cibles dans l'ordre choisi.
 */
export function targets(
	projects: BatchProjectItem[],
	filtered: BatchProjectItem[],
	ids: Set<number>,
	scope: Scope
): BatchProjectItem[] {
	return scope === 'all'
		? [...projects]
		: scope === 'filtered'
			? [...filtered]
			: projects.filter((p) => ids.has(p.projectId));
}
/** @param {BatchProjectItem} item Ligne à inspecter. @returns {boolean} Présence d'une alerte. */
export function flagged(item: BatchProjectItem): boolean {
	return (
		item.segmentation.status === 'needs_review' ||
		Object.values(item.translations).some((e) => e.status === 'needs_review')
	);
}
