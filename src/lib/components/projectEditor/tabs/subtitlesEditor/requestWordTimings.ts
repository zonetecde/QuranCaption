import { get } from 'svelte/store';
import { SvelteSet } from 'svelte/reactivity';
import toast from 'svelte-5-french-toast';
import type { Project } from '$lib/classes/project/Project';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import { editorSignal } from '$lib/editor/session/projectSession';
import LL from '$lib/i18n/i18n-svelte';
import { localTimingLabels } from '$lib/i18n/localTiming';
import { globalState } from '$lib/runes/globalState.svelte';
import { cancelWbwRealign } from '$lib/services/segmentation/auto-realign.svelte';

import { supportsLocalWordTiming } from '$lib/services/segmentation/local-word-timing';
import {
	computeWbwTimestampsForClips,
	hasCloudTimingSession,
	isWbwTimestampClip,
	wordTimingKey,
	type WbwTimestampClip
} from '$lib/services/segmentation/review';
import { isWbwComputeBusy } from '$lib/services/translations/WbwComputeStore.svelte';

export const timingRequests = new SvelteSet<WbwTimestampClip>();

/** @param {Project} project Document ouvert.
 * @param {unknown} clip Cible de la commande.
 * @returns {boolean} Au moins un moteur envisageable avant contrôle du mix et de l’installation.
 */
export function canRequestWordTimings(project: Project, clip: unknown): clip is WbwTimestampClip {
	if (project.kind !== 'recitation' || !isWbwTimestampClip(clip)) return false;
	return (
		(clip instanceof SubtitleClip && supportsLocalWordTiming(project, clip)) ||
		hasCloudTimingSession(project, clip)
	);
}

/** Calcule les repères depuis le menu, le clavier ou l’inspecteur.
 * @param {Project} project Document d’origine.
 * @param {WbwTimestampClip} clip Passage demandé.
 * @param {() => boolean} [active] Sélection encore affichée par l’inspecteur.
 * @returns {Promise<boolean>} Repères appliqués au passage d’origine.
 */
export async function requestWordTimings(
	project: Project,
	clip: WbwTimestampClip,
	active?: () => boolean
): Promise<boolean> {
	if (
		!canRequestWordTimings(project, clip) ||
		timingRequests.has(clip) ||
		isWbwComputeBusy(project.detail.id)
	)
		return false;
	const session = editorSignal(project);
	const track = project.content.timeline.getRecitationTrack();
	const key = wordTimingKey(clip);
	const metadata = clip.alignmentMetadata;
	const manual = clip instanceof SubtitleClip && clip.wbwTimestampsManuallyEdited;
	/** @returns {boolean} Le passage reste accessible dans la même session. */
	const visible = () =>
		!session?.aborted &&
		globalState.currentProject === project &&
		!track.isLocked() &&
		track.clips.includes(clip) &&
		(active?.() ?? true);
	/** @returns {boolean} Le remplacement porte toujours sur les mêmes repères. */
	const current = () =>
		visible() &&
		key === wordTimingKey(clip) &&
		metadata === clip.alignmentMetadata &&
		manual === (clip instanceof SubtitleClip && clip.wbwTimestampsManuallyEdited);
	if (!current()) return false;
	timingRequests.add(clip);
	const labels = get(LL).editor;
	let loading: string | undefined;
	let cancelled = false;
	try {
		if (manual && !(await ModalManager.confirmModal(get(localTimingLabels).localTimingReplace())))
			return false;
		if (!current()) return false;
		if (clip instanceof SubtitleClip) cancelWbwRealign([clip]);
		loading = toast.loading(labels.computingWordTimings());
		const { enriched } = await computeWbwTimestampsForClips([clip], {
			localModel: globalState.settings?.autoSegmentationSettings.wordTimingModel,
			replaceManual: manual,
			shouldCommit: current,
			prepareLocal: async () => {
				if (!current()) return false;
				toast.dismiss(loading);
				cancelled = !(await ModalManager.localWordTimingSetup(project, true));
				if (cancelled || !current()) return false;
				loading = toast.loading(labels.computingWordTimings());
				return true;
			}
		});
		if (!visible() || cancelled) return false;
		if (enriched) {
			toast.success(labels.wordTimingsReady());
			return true;
		}
		if (current()) toast.error(labels.failedToComputeWbwTimestamps());
	} catch {
		if (visible()) toast.error(labels.failedToComputeWbwTimestamps());
	} finally {
		if (loading) toast.dismiss(loading);
		timingRequests.delete(clip);
	}
	return false;
}
