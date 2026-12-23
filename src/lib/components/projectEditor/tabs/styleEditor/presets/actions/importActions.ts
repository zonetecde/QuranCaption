import { materialize } from '$lib/services/styles/presetFiles';
import { presetProduct } from '$lib/classes/styles/VideoStylePresetSerializer';
import { withSelectedFile } from '$lib/platform/files';
import { open } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { get } from 'svelte/store';
import type { Project } from '$lib/classes/project/Project';
import type { VideoStyleFileData } from '$lib/classes/styles/types';
import { VideoStyle } from '$lib/classes/styles/VideoStyle.svelte';
import { editorSignal, getProjectSession } from '$lib/editor/session/projectSession';
import { projectTask } from '$lib/services/providers/projectTask';
import { autoMatch, importStylePreset } from '$lib/services/styles/StylePresetApplicationService';
import ModalManager from '$lib/components/modals/ModalManager';
import LL from '$lib/i18n/i18n-svelte';

/**
 * Resolve missing translation styles before applying the preset.
 * @param {Project} project Document displayed when the user chose the preset.
 * @param {VideoStyleFileData} data Serialized preset.
 * @param {number | null} [presetId] Local preset identifier, if any.
 * @returns {Promise<boolean>} Whether the preset was applied.
 */
export async function importStyles(
	project: Project,
	data: VideoStyleFileData,
	presetId: number | null = null
): Promise<boolean> {
	if (!editorSignal(project)) return false;
	const translationAssignments = autoMatch(project.content, data);
	return importStylePreset(project, data, { presetId, translationAssignments });
}

/**
 * @param {Project} project Project that opened the file picker.
 * @returns {Promise<VideoStyleFileData | undefined>} Import completed or cancelled.
 */
export async function importStylesFromFile(
	project: Project
): Promise<VideoStyleFileData | undefined> {
	if (!editorSignal(project)) return;
	const current = projectTask(project);
	const file = await open({ multiple: false, directory: false });
	if (!file || !current()) return;
	let preset: VideoStyleFileData;
	try {
		preset = JSON.parse(
			(await withSelectedFile(file, readTextFile)).toString()
		) as VideoStyleFileData;
		if (preset.product !== presetProduct(project.kind)) throw Error('Invalid product');
		const embedded = (preset as VideoStyleFileData & { files?: Record<string, string> }).files;
		Reflect.deleteProperty(preset, 'files');
		preset = await materialize(preset, async (key) =>
			Uint8Array.from(atob(embedded?.[key] ?? ''), (c) => c.charCodeAt(0))
		);
	} catch (error) {
		if (current())
			ModalManager.errorModal(
				get(LL).settings.errorImportingStyles(),
				get(LL).settings.stylesFileInvalid(),
				JSON.stringify(error, Object.getOwnPropertyNames(error))
			);
		return;
	}
	if (preset && current()) return preset;
}

/**
 * @param {Project} project Project that requested default styles.
 * @returns {Promise<void>} Reset completed or cancelled.
 */
export async function resetStyles(project: Project): Promise<void> {
	if (!editorSignal(project)) return;
	const current = projectTask(project);
	const previous = project.content.videoStyle;
	const confirmation = await ModalManager.confirmModal(
		get(LL).translations.resetAllStylesConfirm(),
		false
	);
	if (!confirmation || !current()) return;
	const styles = await VideoStyle.getDefaultVideoStyle(
		project.content.projectTranslation.addedTranslationEditions,
		project.kind
	);
	if (!current() || project.content.videoStyle !== previous) return;
	const { history } = getProjectSession(project);
	history.track('reset styles', () => {
		project.content.videoStyle = styles;
		history.assign(project.projectEditorState.stylesEditor, 'activeLocalPresetId', null);
	});
}
