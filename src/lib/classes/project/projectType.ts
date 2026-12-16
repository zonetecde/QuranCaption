export const PROJECT_TYPE_OPTIONS = [
	'Taraweeh',
	'Prayer',
	'Studio',
	'Old recordings',
	'Rare recitation',
	'Others'
] as const;

export type ProjectType = string;

export const DEFAULT_PROJECT_TYPE: ProjectType = 'Others';

/** @param {unknown} value Catégorie du projet. @returns {ProjectType} Nom affichable. */
export function normalizeProjectType(value: unknown): ProjectType {
	return typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_PROJECT_TYPE;
}
