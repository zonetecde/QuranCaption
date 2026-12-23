import type { ExportState } from '$lib/classes/project/ProjectEditorState.svelte';

export const DEFAULT_EXPORT_FILE_NAME_FORMAT = '{project_name} ({reciter}) - {verse_range}';

export const DEFAULT_SPEECH_FILE_NAME_FORMAT = '{project_name} ({speaker})';

/**
 * @param {string} format Modèle de fichier.
 * @param {Record<string,string>} values Variables disponibles pour ce type de projet.
 * @returns {string} Nom sans extension pour l'aperçu et le fichier final.
 */
export function formatVideoName(format: string, values: Record<string, string>) {
	const speech = 'speaker' in values;
	const model =
		format.trim() || (speech ? DEFAULT_SPEECH_FILE_NAME_FORMAT : DEFAULT_EXPORT_FILE_NAME_FORMAT);
	const template = speech && !values.speaker ? model.replace(/\(\s*\{speaker\}\s*\)/g, '') : model;
	const name = template.replace(/\{(\w+)\}/g, (token, key) =>
		Object.hasOwn(values, key) ? values[key] : token
	);
	return (
		name
			.trim()
			.replace(/(?:\.(?:mp4|mov|webm))+$/i, '')
			.replace(/[/\\:*?"<>|]/g, speech ? '_' : '')
			.trim() || 'video'
	);
}

/** @param {ExportState} state Paramètres vidéo actifs. @returns {string} Extension sans le point. */
export function videoFileExtension(state?: ExportState) {
	return !state?.exportWithoutBackground
		? 'mp4'
		: state.transparentExportFormat === 'webm_vp9_alpha'
			? 'webm'
			: 'mov';
}
