import type { StyleName } from '$lib/classes/styles/types';
import { readStyles, saveStyles } from '$lib/classes/styles/styleDocument';
import { importImageClips } from './imageClips';
import type { Project } from '$lib/classes/project/Project';
import { editorSignal, getProjectSession } from '$lib/editor/session/projectSession';
import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import type { StylesData, VideoStyleFileData } from '$lib/classes/styles';
import { importCustomStyleClips } from './ProjectStyleContentService';
import { applyLayerOrder, getOverlayLayerOrder, layerFlags } from './OverlayLayerService';

type ApplyStylePresetOptions = {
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
	const content = options.projectContent;
	const existing = getOverlayLayerOrder(content);
	const { videoStyle } = content;
	const imported = readStyles(options.data.videoStyle, true);
	const projectTranslations = options.projectContent.projectTranslation.addedTranslationEditions;

	const speech = videoStyle.styles.some(({ target }) => target === 'arabic-quran');
	for (const importedStyles of imported) {
		if (
			speech &&
			/-(quran|citation)$/.test(importedStyles.target) &&
			videoStyle.styles.some(({ target }) => target === importedStyles.target)
		) {
			replaceTargetStyles(content, importedStyles.target, importedStyles);
			continue;
		}
		if (
			speech &&
			importedStyles.target === 'arabic' &&
			/^QPC/.test(String(importedStyles.findStyle('font-family')?.value))
		)
			importedStyles.setStyle('font-family', 'Scheherazade New');
		if (importedStyles.target === 'arabic' || importedStyles.target === 'global') {
			replaceTargetStyles(content, importedStyles.target, importedStyles);
			continue;
		}
		if (projectTranslations.some((translation) => translation.name === importedStyles.target)) {
			replaceTargetStyles(content, importedStyles.target, importedStyles);
		}
	}

	for (const [destination, origin] of Object.entries(options.translationAssignments ?? {})) {
		for (const suffix of speech ? ['', '-quran', '-citation'] : ['']) {
			const target = destination + suffix;
			const source = origin + suffix;
			const sourceStyles = imported.find((styles) => styles.target === source);
			if (!sourceStyles) continue;
			const [copied] = readStyles(saveStyles([sourceStyles], true));
			copied.target = target;
			replaceTargetStyles(content, target, copied);
		}
	}

	const textIds = importCustomStyleClips(options.projectContent, options.data.customClips ?? []);
	const imageIds = importImageClips(options.projectContent, options.data.imageClips ?? []);
	const presetOrder = Array.isArray(options.data.overlayLayerOrder)
		? options.data.overlayLayerOrder.flatMap((id) => {
				if (typeof id !== 'string') return [];
				if (/^(custom|track):/.test(id)) return textIds.get(id) ?? imageIds.get(id) ?? [];
				const targets = projectTranslations
					.filter(
						(edition) => (options.translationAssignments?.[edition.name] ?? edition.name) === id
					)
					.map((edition) => edition.name);
				return targets.length || options.translationAssignments?.[id] ? targets : [id];
			})
		: [];
	// Seuls les calques communs et modifiables échangent leurs emplacements.
	const live = new Set(getOverlayLayerOrder(content));
	const old = new Set(existing);
	const ordered = [...new Set(presetOrder)].filter(
		(id) => live.has(id) && (!old.has(id) || !layerFlags(content, id).locked)
	);
	const anchors = ordered.filter((id) => old.has(id));
	const members = new Set(anchors);
	let index = 0;
	const result = existing.map((id) => (members.has(id) ? anchors[index++] : id));
	// Insérer les nouveaux textes et images au voisinage de leur ancre dans le preset.
	let at = anchors.length ? result.indexOf(anchors[0]) : result.length;
	for (const id of ordered) {
		if (old.has(id)) at = result.indexOf(id) + 1;
		else result.splice(at++, 0, id);
	}
	applyLayerOrder(content, getOverlayLayerOrder(content, result));
}

/**
 * Remplace ou ajoute les styles d'une cible sans modifier le format persistant.
 * @param {ProjectContent} content Document cible.
 * @param {string} target Cible à remplacer.
 * @param {StylesData} styles Nouvelles valeurs.
 * @returns {void}
 */
function replaceTargetStyles(content: ProjectContent, target: string, styles: StylesData): void {
	const { videoStyle } = content;
	if (layerFlags(content, target.replace(/-(quran|citation)$/, '')).locked) return;
	const index = videoStyle.styles.findIndex((candidate) => candidate.target === target);
	if (index === -1) videoStyle.styles.push(styles);
	else {
		// Les identifiants de clips ne sont valides que dans le projet de destination.
		const previous = videoStyle.styles[index];
		if (target === 'global') {
			for (const category of styles.categories) {
				category.styles = category.styles.map((style) => {
					const id = style.id === 'overlay-custom-css' ? 'overlay-svg' : category.id;
					return layerFlags(content, id).locked
						? (previous.findStyle(style.id as StyleName) ?? style)
						: style;
				});
			}
		}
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
	const { content } = project;
	const { history } = getProjectSession(project);
	history.track('import styles', () => {
		applyStylePresetToProject({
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
