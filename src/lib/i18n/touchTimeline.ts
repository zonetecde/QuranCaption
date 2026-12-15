import { derived, get } from 'svelte/store';
import LL from './i18n-svelte';
import type { TranslationFunctions } from './i18n-types';

export type TimelineLabels = TranslationFunctions['editor']['touchTimeline'];

export const touchTimeline = derived(LL, ({ editor }) => editor.touchTimeline);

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
	if (error.includes('VIDEO_TRANSITION_HANDLE')) return get(transitionLabels).noHandles();
	return error.includes('MULTITRACK_RESOURCE_LIMIT') ? labels.resourceLimit() : error;
}

export const transitionLabels = derived(LL, ({ editor }) => editor.transitions);
