import { CustomTextClip } from '../Clip.svelte.js';
import { TrackType } from '../enums.js';
import { CustomTextTrack } from '../Track.svelte.js';
import { pickImageFile } from '$lib/platform/files';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
import { globalState } from '$lib/runes/main.svelte.js';
import type { Style } from './Style.svelte.js';
import type { StyleCategoryName, StyleName } from './types.js';
import { VideoStyleFactory } from './VideoStyleFactory.js';

/** Coordonne les contenus personnalisés associés aux styles vidéo. */
export class VideoStyleCustomClipService {
	/**
	 * Modifie un style d'un contenu texte existant.
	 * @param {StyleCategoryName} customTextId Identifiant du contenu.
	 * @param {StyleName} styleId Style à modifier.
	 * @param {Style['value']} value Nouvelle valeur.
	 * @returns {void}
	 */
	static setStyle(
		customTextId: StyleCategoryName,
		styleId: StyleName,
		value: Style['value']
	): void {
		const clip = globalState.getCustomClipTrack.clips.find(
			(candidate) => (candidate as CustomTextClip).category?.id === customTextId
		) as CustomTextClip | undefined;
		clip?.setStyle(styleId, value);
	}

	/**
	 * Ajoute un contenu texte ou image à la piste personnalisée.
	 * @param {'text' | 'image'} clipType Nature du contenu.
	 * @param {number} [startTime] Début facultatif en millisecondes.
	 * @param {number} [endTime] Fin facultative en millisecondes.
	 * @param {string} [initialText] Texte saisi avant la création du clip.
	 * @returns {Promise<void>} Promesse résolue une fois l'ajout déclenché.
	 */
	static async add(
		clipType: 'text' | 'image',
		startTime?: number,
		endTime?: number,
		initialText?: string
	): Promise<void> {
		const project = globalState.currentProject;
		if (!project) return;
		const category = await VideoStyleFactory.createCustomCategory(clipType);
		if (project !== globalState.currentProject) return;
		if (clipType === 'image') {
			const imagePath = await pickImageFile(project.detail.id);
			if (!imagePath || project !== globalState.currentProject) return;
			category.getStyle('filepath')!.value = imagePath;
		} else if (initialText !== undefined) category.getStyle('text')!.value = initialText;
		ProjectHistoryManager.track('add custom clip', () => {
			if (!project.content.timeline.doesTrackExist(TrackType.CustomClip)) {
				project.content.timeline.addTrack(new CustomTextTrack());
			}
			globalState.getCustomClipTrack.addCustomClip(category, clipType, startTime, endTime);
		});
		setTimeout(() => {
			if (project === globalState.currentProject) globalState.updateVideoPreviewUI();
		}, 10);
	}
}
