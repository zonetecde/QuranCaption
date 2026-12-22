import type { BatchProjectItem } from '$lib/classes/project/Batch';

export type BatchWorkspaceOperation =
	| 'media'
	| 'segmentation'
	| 'translation'
	| 'background'
	| 'style'
	| 'export'
	| 'delete';

const GLOBAL_OPERATIONS: ReadonlySet<BatchWorkspaceOperation> = new Set([
	'background',
	'style',
	'export'
]);

export class BatchWorkspaceWorkflow {
	activeOperation: BatchWorkspaceOperation | null = $state(null);
	selectedProjectIds: Set<number> = $state(new Set());

	/**
	 * Démarre une opération lorsqu'aucune autre opération Batch n'est active.
	 * @param {BatchWorkspaceOperation} operation Opération à verrouiller.
	 * @returns {boolean} `true` lorsque le verrou a été acquis.
	 */
	begin(operation: BatchWorkspaceOperation): boolean {
		if (this.activeOperation !== null) return false;
		this.activeOperation = operation;
		return true;
	}

	/**
	 * Libère le verrou uniquement pour l'opération qui le détient.
	 * @param {BatchWorkspaceOperation} operation Opération terminée.
	 * @returns {void}
	 */
	finish(operation: BatchWorkspaceOperation): void {
		if (this.activeOperation === operation) this.activeOperation = null;
	}

	/**
	 * Indique si une opération précise détient le verrou du workspace.
	 * @param {BatchWorkspaceOperation} operation Opération recherchée.
	 * @returns {boolean} `true` lorsque l'opération est active.
	 */
	isActive(operation: BatchWorkspaceOperation): boolean {
		return this.activeOperation === operation;
	}

	/**
	 * Indique si l'opération active bloque toute la table des projets.
	 * @returns {boolean} `true` pour les opérations globales.
	 */
	isGlobalOperationActive(): boolean {
		return this.activeOperation !== null && GLOBAL_OPERATIONS.has(this.activeOperation);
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
