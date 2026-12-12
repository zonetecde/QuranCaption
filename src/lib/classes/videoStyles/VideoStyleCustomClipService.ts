import { getCustomStyleClips } from '$lib/services/ProjectStyleContentService';
import { TrackType } from '../enums.js';
import { CustomTextTrack } from '../Track.svelte.js';
import { pickImageFile } from '$lib/platform/files';
import { getProjectSession } from '$lib/editor/projectSession';
import { projectTask } from '$lib/services/providers/projectTask';
import type { Project } from '../Project';
import { globalState } from '$lib/runes/main.svelte.js';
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
	 * Ajoute un contenu texte ou image à la piste personnalisée.
	 * @param {Project} project Propriétaire de la piste.
	 * @param {'text' | 'image'} clipType Nature du contenu.
	 * @param {number} [startTime] Début facultatif en millisecondes.
	 * @param {number} [endTime] Fin facultative en millisecondes.
	 * @param {string} [initialText] Texte saisi avant la création du clip.
	 * @returns {Promise<void>} Promesse résolue une fois l'ajout déclenché.
	 */
	static async add(
		project: Project,
		clipType: 'text' | 'image',
		startTime?: number,
		endTime?: number,
		initialText?: string
	): Promise<void> {
		const current = projectTask(project);
		const category = await VideoStyleFactory.createCustomCategory(clipType);
		if (!current()) return;
		if (clipType === 'image') {
			const imagePath = await pickImageFile(project.detail.id);
			if (!imagePath || !current()) return;
			category.getStyle('filepath')!.value = imagePath;
		} else if (initialText !== undefined) category.getStyle('text')!.value = initialText;
		getProjectSession(project).history.track('add custom clip', () => {
			if (!project.content.timeline.doesTrackExist(TrackType.CustomClip)) {
				project.content.timeline.addTrack(new CustomTextTrack());
			}
			(project.content.timeline.getTrack(TrackType.CustomClip) as CustomTextTrack).addCustomClip(
				category,
				clipType,
				startTime,
				endTime
			);
		});
		setTimeout(() => {
			if (project === globalState.currentProject) globalState.updateVideoPreviewUI();
		}, 10);
	}
}
