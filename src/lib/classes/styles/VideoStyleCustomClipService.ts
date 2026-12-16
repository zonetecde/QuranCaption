import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
import { CustomTextTrack } from '../timeline/tracks';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import type { Project } from '../project/Project';
import type { Style } from './Style.svelte.js';
import type { StyleCategoryName, StyleName } from './types.js';
import { VideoStyleFactory } from './VideoStyleFactory.js';

/** Coordonne les contenus personnalisés associés aux styles vidéo. */
export class VideoStyleCustomClipService {
	/**
	 * Modifie un style d'un contenu texte existant.
	 * @param {Project} project Propriétaire de la piste.
	 * @param {StyleCategoryName} customTextId Identifiant du contenu.
	 * @param {StyleName} styleId Style à modifier.
	 * @param {Style['value']} value Nouvelle valeur.
	 * @returns {void}
	 */
	static setStyle(
		project: Project,
		customTextId: StyleCategoryName,
		styleId: StyleName,
		value: Style['value']
	): void {
		const clip = getCustomStyleClips(project.content).find(
			(candidate) => candidate.category?.id === customTextId
		);
		clip?.setStyle(styleId, value);
	}

	/**
	 * Ajoute un contenu texte à la piste personnalisée.
	 * @param {Project} project Propriétaire de la piste.
	 * @param {number} [startTime] Début facultatif en millisecondes.
	 * @param {number} [endTime] Fin facultative en millisecondes.
	 * @param {string} [initialText] Texte saisi avant la création du clip.
	 * @returns {void}
	 */
	static add(project: Project, startTime?: number, endTime?: number, initialText?: string): void {
		const category = VideoStyleFactory.createCustomCategory();
		if (initialText !== undefined) category.getStyle('text')!.value = initialText;
		getProjectSession(project).history.track('add custom clip', () => {
			const { timeline } = project.content;
			let track = timeline.getCustomClipTrack();
			if (!track) {
				track = new CustomTextTrack();
				timeline.addTrack(track);
			}
			if (!track.locked)
				track.addCustomClip(
					category,
					startTime ?? project.projectEditorState.timeline.cursorPosition,
					endTime
				);
		});
		projectChanged(project, 'clips');
	}
}
