import { withSelectedFile } from '$lib/platform/files';
import { open } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { get } from 'svelte/store';
import type { Project } from '$lib/classes/project/Project';
import type { VideoStyleFileData } from '$lib/classes/styles/types';
import { VideoStyle } from '$lib/classes/styles/VideoStyle.svelte';
import { editorSignal, getProjectSession } from '$lib/editor/session/projectSession';
import { projectTask } from '$lib/services/providers/projectTask';
import {
	getPresetTranslationTargets,
	importStylePreset
} from '$lib/services/styles/StylePresetApplicationService';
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
	const current = projectTask(project);
	const translationAssignments: Record<string, string> = {};
	const availableTargets = getPresetTranslationTargets(data);
	for (const translation of project.content.projectTranslation.addedTranslationEditions) {
		if (availableTargets.includes(translation.name)) continue;
		for (const sourceTarget of availableTargets) {
			const confirm = await ModalManager.confirmModal(
				get(LL).translations.translationNoStyles({ name: translation.name }),
				true
			);
			if (!current()) return false;
			if (!confirm) continue;
			translationAssignments[translation.name] = sourceTarget;
			break;
		}
	}
	return importStylePreset(project, data, { presetId, translationAssignments });
}

/**
 * @param {Project} project Project that opened the file picker.
 * @returns {Promise<void>} Import completed or cancelled.
 */
export async function importStylesFromFile(project: Project): Promise<void> {
	if (!editorSignal(project)) return;
	const current = projectTask(project);
	const file = await open({ multiple: false, directory: false });
	if (!file || !current()) return;
	let preset: VideoStyleFileData;
	try {
		preset = JSON.parse(
			(await withSelectedFile(file, readTextFile)).toString()
		) as VideoStyleFileData;
	} catch (error) {
		if (current())
			ModalManager.errorModal(
				get(LL).settings.errorImportingStyles(),
				get(LL).settings.stylesFileInvalid(),
				JSON.stringify(error, Object.getOwnPropertyNames(error))
			);
		return;
	}
	if (preset && current()) await importStyles(project, preset);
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
