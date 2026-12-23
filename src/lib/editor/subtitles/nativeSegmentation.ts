import type { Project } from '$lib/classes/project/Project';
import ModalManager from '$lib/components/modals/ModalManager';
import LL from '$lib/i18n/i18n-svelte';
import { runNativeSegmentation } from '$lib/services/segmentation/run-native';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { editorSignal } from '../session/projectSession';

/**
 * @param {Project} project Document affiché au lancement.
 * @param {number} [targetAssetId] Audio choisi dans les ressources.
 * @returns {Promise<void>} Fin des interactions de segmentation officielle.
 */
export async function insertNativeTimings(project: Project, targetAssetId?: number): Promise<void> {
	const signal = editorSignal(project);
	const copy = get(LL).editor;
	let id: string | undefined;
	try {
		const result = await runNativeSegmentation(project, targetAssetId, {
			confirmOverwrite: () => ModalManager.confirmModal(copy.subtitlesAlreadyExistNative(), true),
			onLoading: (message) => {
				id = toast.loading(message);
			}
		});
		if (signal?.aborted) return;
		if (result?.status === 'failed') toast.error(result.message);
		if (result?.status === 'completed')
			toast.success(copy.appliedSubtitlesFromMp3Quran({ count: result.segmentsApplied }));
	} finally {
		if (id) toast.dismiss(id);
	}
}
