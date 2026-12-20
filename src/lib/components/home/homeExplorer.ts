import type { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import type { ProjectKind } from '$lib/classes/project/Project';

export type Person = { kind: ProjectKind; reciter: string };
export type ExplorerSelection = { kind: 'all' | 'starred' | 'batches' } | Person;

export type HomeSortProperty =
	| 'updatedAt'
	| 'createdAt'
	| 'name'
	| 'reciter'
	| 'duration'
	| 'surah';

export const ALL_PROJECTS_SELECTION: ExplorerSelection = { kind: 'all' };

/**
 * Exclut les projets représentés par leur carte de batch parente.
 * @param {ProjectDetail[]} projects Détails de projets chargés.
 * @returns {ProjectDetail[]} Projets autonomes affichables sur la homepage.
 */
export function filterStandaloneProjects(projects: ProjectDetail[]): ProjectDetail[] {
	return projects.filter((project) => project.batchId === null);
}

/**
 * Regroupe les personnes d'un même mode, sans confondre deux noms identiques.
 * @param {ProjectDetail[]} projects Résumés autonomes.
 * @param {ProjectKind} kind Mode de création.
 * @returns {Array<Person & {count:number}>} Personnes les plus présentes en premier.
 */
export function projectPeople(projects: ProjectDetail[], kind: ProjectKind) {
	const names = new Map<string, number>();
	for (const project of projects)
		if (project.kind === kind) names.set(project.reciter, (names.get(project.reciter) ?? 0) + 1);
	return Array.from(names, ([reciter, count]) => ({ kind, reciter, count })).sort(
		(a, b) => b.count - a.count
	);
}

/**
 * Applique la sélection de la bibliothèque aux projets autonomes.
 * @param {ProjectDetail[]} projects Résumés autonomes.
 * @param {ExplorerSelection} selection Filtre courant.
 * @returns {ProjectDetail[]} Résumés correspondants.
 */
export function filterProjectsForSelection(
	projects: ProjectDetail[],
	selection: ExplorerSelection
): ProjectDetail[] {
	if ('reciter' in selection)
		return projects.filter((p) => p.kind === selection.kind && p.reciter === selection.reciter);
	if (selection.kind === 'starred') return projects.filter((p) => p.starred);
	return selection.kind === 'all' ? projects : [];
}
