import type { Project } from '$lib/classes/project/Project';
import { editorSignal, getProjectSession } from '$lib/editor/session/projectSession';
import { projectTask } from '$lib/services/providers/projectTask';
import {
	VideoStyleSchemaService,
	type StyleSchema
} from '$lib/classes/styles/VideoStyleSchemaService';
import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import type { StylesData, VideoStyle, VideoStyleFileData } from '$lib/classes/styles';
import { getCustomStyleClips, importCustomStyleClips } from './ProjectStyleContentService';
import { getOverlayLayerOrder } from './OverlayLayerService';

type ApplyStylePresetOptions = {
	schema: StyleSchema;
	projectContent: ProjectContent;
	data: VideoStyleFileData;
	translationAssignments?: Record<string, string>;
};

/**
 * Retourne les cibles de traduction disponibles dans un preset.
 * @param {VideoStyleFileData} data Données de preset existantes.
 * @returns {string[]} Identifiants de traductions disponibles.
 */
export function getPresetTranslationTargets(data: VideoStyleFileData): string[] {
	const styles = Array.isArray(data.videoStyle.styles) ? data.videoStyle.styles : [];
	return styles.flatMap((candidate) => {
		if (!candidate || typeof candidate !== 'object') return [];
		const target = (candidate as { target?: unknown }).target;
		return typeof target === 'string' &&
			target !== 'arabic' &&
			target !== 'global' &&
			!/-(quran|citation)$/.test(target)
			? [target]
			: [];
	});
}

/**
 * Applique un preset de manière déterministe à un projet explicite.
 * @param {ApplyStylePresetOptions} options Projet, styles et affectations à appliquer.
 * @returns {void} Publication synchrone des styles et des clips.
 */
export function applyStylePresetToProject(options: ApplyStylePresetOptions): void {
	const { videoStyle } = options.projectContent;
	const videoStyleConstructor = videoStyle.constructor as unknown as {
		fromJSON(data: Record<string, unknown>): VideoStyle;
	};
	const imported = videoStyleConstructor.fromJSON(options.data.videoStyle);
	imported.discardRemovedMediaStyles();
	const projectTranslations = options.projectContent.projectTranslation.addedTranslationEditions;

	const speech = videoStyle.styles.some(({ target }) => target === 'arabic-quran');
	for (const importedStyles of imported.styles) {
		if (
			speech &&
			/-(quran|citation)$/.test(importedStyles.target) &&
			videoStyle.styles.some(({ target }) => target === importedStyles.target)
		) {
			replaceTargetStyles(videoStyle, importedStyles.target, importedStyles);
			continue;
		}
		if (
			speech &&
			importedStyles.target === 'arabic' &&
			/^QPC/.test(String(importedStyles.findStyle('font-family')?.value))
		)
			importedStyles.setStyle('font-family', 'Scheherazade New');
		if (importedStyles.target === 'arabic' || importedStyles.target === 'global') {
			replaceTargetStyles(videoStyle, importedStyles.target, importedStyles);
			continue;
		}
		if (projectTranslations.some((translation) => translation.name === importedStyles.target)) {
			replaceTargetStyles(videoStyle, importedStyles.target, importedStyles);
		}
	}

	for (const [destination, origin] of Object.entries(options.translationAssignments ?? {})) {
		for (const suffix of speech ? ['', '-quran', '-citation'] : ['']) {
			const target = destination + suffix;
			const source = origin + suffix;
			const sourceStyles = imported.styles.find((styles) => styles.target === source);
			if (!sourceStyles) continue;
			const stylesConstructor = sourceStyles.constructor as unknown as {
				fromJSON(data: Record<string, unknown>): StylesData;
			};
			const copied = stylesConstructor.fromJSON(
				JSON.parse(JSON.stringify(sourceStyles)) as Record<string, unknown>
			);
			copied.target = target;
			replaceTargetStyles(videoStyle, target, copied);
		}
	}

	const customClips = options.data.customClips?.length
		? options.data.customClips
		: (options.data.customTextClips ?? []);
	const existingCustomCount = getCustomStyleClips(options.projectContent).length;
	importCustomStyleClips(options.projectContent, customClips);
	const importedCustomClips = getCustomStyleClips(options.projectContent).slice(
		existingCustomCount
	);
	VideoStyleSchemaService.ensureUpToDate(options.schema, videoStyle.styles, options.projectContent);
	const presetOrder = Array.isArray(options.data.overlayLayerOrder)
		? options.data.overlayLayerOrder.flatMap((id) => {
				if (typeof id !== 'string') return [];
				if (id.startsWith('custom:')) {
					const clip =
						importedCustomClips[customClips.findIndex((raw) => `custom:${raw.id}` === id)];
					return clip ? [`custom:${clip.id}`] : [];
				}
				const targets = projectTranslations
					.filter(
						(edition) =>
							edition.name === id || options.translationAssignments?.[edition.name] === id
					)
					.map((edition) => edition.name);
				return targets.length ? targets : [id];
			})
		: [];
	options.projectContent.overlayLayerOrder = getOverlayLayerOrder(
		options.projectContent,
		presetOrder
	);
}

/**
 * Remplace ou ajoute les styles d'une cible sans modifier le format persistant.
 * @param {VideoStyle} videoStyle Aggregate de styles cible.
 * @param {string} target Cible à remplacer.
 * @param {StylesData} styles Nouvelles valeurs.
 * @returns {void}
 */
function replaceTargetStyles(videoStyle: VideoStyle, target: string, styles: StylesData): void {
	const index = videoStyle.styles.findIndex((candidate) => candidate.target === target);
	if (index === -1) videoStyle.styles.push(styles);
	else videoStyle.styles[index] = styles;
}

/**
 * Load the catalogue before opening one history transaction, including the local preset choice.
 * @param {Project} project Owning document.
 * @param {VideoStyleFileData} data Preset contents.
 * @param {{presetId: number | null, translationAssignments: Record<string, string>}} [editor] Choices made by the active editor. Omitted for batch jobs.
 * @returns {Promise<boolean>} Whether this document was still current and updated.
 */
export async function importStylePreset(
	project: Project,
	data: VideoStyleFileData,
	editor?: { presetId: number | null; translationAssignments: Record<string, string> }
): Promise<boolean> {
	if (editor && !editorSignal(project)) return false;
	const current = projectTask(project, !editor);
	const { content } = project;
	const { videoStyle } = content;
	const schema = await VideoStyleSchemaService.load();
	if (!current() || project.content.videoStyle !== videoStyle) return false;
	const { history } = getProjectSession(project);
	history.track('import styles', () => {
		applyStylePresetToProject({
			schema,
			projectContent: content,
			data,
			translationAssignments: editor?.translationAssignments
		});
		if (editor)
			history.assign(
				project.projectEditorState.stylesEditor,
				'activeLocalPresetId',
				editor.presetId
			);
	});
	return true;
}
