import { readStyles, saveStyles } from '$lib/classes/styles/styleDocument';
import { importImageClips } from './imageClips';
import type { Project } from '$lib/classes/project/Project';
import { editorSignal, getProjectSession } from '$lib/editor/session/projectSession';
import { projectTask } from '$lib/services/providers/projectTask';
import {
	VideoStyleSchemaService,
	type StyleSchema
} from '$lib/classes/styles/VideoStyleSchemaService';
import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import type { StylesData, VideoStyle, VideoStyleFileData } from '$lib/classes/styles';
import { importCustomStyleClips } from './ProjectStyleContentService';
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
	const imported = readStyles(options.data.videoStyle, true);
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
			const [copied] = readStyles(saveStyles([sourceStyles], true)).styles;
			copied.target = target;
			replaceTargetStyles(videoStyle, target, copied);
		}
	}

	const customClips = options.data.customClips?.length
		? options.data.customClips
		: (options.data.customTextClips ?? []);
	const textIds = importCustomStyleClips(
		options.projectContent,
		customClips.filter((c) => c.type !== 'Custom Image'),
		imported.duration
	);
	const imageIds = importImageClips(
		options.projectContent,
		[...customClips.filter((c) => c.type === 'Custom Image'), ...(options.data.imageClips ?? [])],
		imported.duration
	);
	VideoStyleSchemaService.ensureUpToDate(options.schema, videoStyle.styles, options.projectContent);
	const presetOrder = Array.isArray(options.data.overlayLayerOrder)
		? options.data.overlayLayerOrder.flatMap((id) => {
				if (typeof id !== 'string') return [];
				if (/^(custom|media):/.test(id)) return textIds.get(id) ?? imageIds.get(id) ?? [];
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
	else {
		// Les identifiants de clips ne sont valides que dans le projet de destination.
		const previous = videoStyle.styles[index];
		styles.overrides = previous.overrides;
		styles.overrideKeyframes = previous.overrideKeyframes;
		videoStyle.styles[index] = styles;
	}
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
