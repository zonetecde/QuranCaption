import { derived, get } from 'svelte/store';
import type preview from './en/editor/nativePreview';
import type media from './en/editor/media';
import LL from './i18n-svelte';
import type { TranslationFunctions } from './i18n-types';

type PreviewLabels = Record<keyof typeof preview.nativePreview, () => string>;
export const previewLabels = derived(
	LL,
	({ editor }) => editor.nativePreview as unknown as PreviewLabels
);

type WorkspaceLabels = Record<keyof typeof media.workspaceMedia, () => string>;
export const workspaceMedia = derived(
	LL,
	({ editor }) => (editor as unknown as { workspaceMedia: WorkspaceLabels }).workspaceMedia
);

export type TimelineLabels = TranslationFunctions['editor']['touchTimeline'];

type TouchHelp = Record<
	| 'inheritedLock'
	| 'navigate'
	| 'backTwoSeconds'
	| 'forwardTwoSeconds'
	| 'previousMarked'
	| 'nextMarked'
	| 'mergeOrSeparate'
	| 'reloadTimings'
	| 'deleteHere'
	| 'holdHint'
	| 'mobileGestureHint'
	| 'multipleHelp'
	| 'previewSnapHelp'
	| 'transferHelp'
	| 'gapBefore'
	| 'gapAfter'
	| 'splitByWords'
	| 'splitKeepText',
	() => string
>;
export const touchTimeline = derived(
	LL,
	({ editor }) => editor.touchTimeline as TimelineLabels & TouchHelp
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
	if (error.includes('VIDEO_TRANSITION_HANDLE')) return get(transitionLabels).noHandles();
	return error.includes('MULTITRACK_RESOURCE_LIMIT') ? labels.resourceLimit() : error;
}

export const transitionLabels = derived(
	LL,
	({ editor }) =>
		editor.transitions as typeof editor.transitions & {
			overlap: (args: { seconds: number }) => string;
		}
);
