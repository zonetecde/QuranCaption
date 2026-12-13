import { derived } from 'svelte/store';
import LL from './i18n-svelte';
import type editor from './en/editor';

export type TimelineLabels = { [K in keyof typeof editor.touchTimeline]: () => string };

export const touchTimeline = derived(
	LL,
	({ editor }) => Reflect.get(editor, 'touchTimeline') as unknown as TimelineLabels
);

/**
 * Traduit la limite signalée par le compositeur en conservant les autres diagnostics.
 * @param {string} error Erreur d’aperçu ou d’export transmise par Tauri.
 * @param {Pick<TimelineLabels, 'resourceLimit'>} labels Messages de la langue courante.
 * @returns {string} Message à afficher.
 */
export function formatTimelineError(
	error: string,
	labels: Pick<TimelineLabels, 'resourceLimit'>
): string {
	return error.includes('MULTITRACK_RESOURCE_LIMIT') ? labels.resourceLimit() : error;
}
