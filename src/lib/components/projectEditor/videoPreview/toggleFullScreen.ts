import { getCurrentWindow } from '@tauri-apps/api/window';
import { get } from 'svelte/store';
import type { VideoPreviewState } from '$lib/classes/project/ProjectEditorState.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import LL from '$lib/i18n/i18n-svelte';
import { capabilities } from '$lib/platform/capabilities';

/**
 * @param {VideoPreviewState} preview Preview requesting the window change.
 * @returns {Promise<void>} Window operation completed or error presented.
 */
export async function toggleFullScreen(preview: VideoPreviewState): Promise<void> {
	preview.isFullscreen = !preview.isFullscreen;
	if (!capabilities.windowControls) return;
	try {
		await getCurrentWindow().setFullscreen(preview.isFullscreen);
	} catch (err: unknown) {
		ModalManager.errorModal(
			get(LL).common.error(),
			get(LL).common.unexpectedError(),
			JSON.stringify(err)
		);
	}
}
