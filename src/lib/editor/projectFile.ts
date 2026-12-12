import { readProjectFile, type ProjectFile } from '$lib/core/document';
import type { ProjectCodec } from '$lib/core/ProjectStore';
import { getProjectSession } from './projectSession';
import { Project } from '$lib/classes/Project';
import type { ProjectEditorState } from '$lib/classes/ProjectEditorState.svelte';
import { SerializableBase } from '$lib/classes/misc/SerializableBase';

const trackAdapters = {
	Video: 'AssetTrack',
	Audio: 'AssetTrack',
	Subtitle: 'SubtitleTrack',
	CustomClip: 'CustomTextTrack'
};
const clipAdapters = new Map([
	['Asset', 'AssetClip'],
	['quran-verse', 'SubtitleClip'],
	['speech-segment', 'SpeechClip'],
	['Silence', 'SilenceClip'],
	['Pre-defined Subtitle', 'PredefinedSubtitleClip'],
	['Custom Text', 'CustomTextClip'],
	['Custom Image', 'CustomImageClip']
]);

/**
 * Écarte les gestes en cours et les sélections contenant des références au document.
 * @param {ProjectEditorState} state État des cinq onglets.
 * @returns {Record<string, unknown>} Préférences à restaurer.
 */
export function preferences(state: ProjectEditorState): Record<string, unknown> {
	return SerializableBase.data(
		state,
		new Set([
			'showDropScreen',
			'selectedSubtitles',
			'selectedVideos',
			'scrollAndHighlight',
			'editSubtitle',
			'pendingSplitEditNextId',
			'wasCursorDragged',
			'movePreviewTo',
			'previewRefreshToken',
			'isPlaying',
			'isFullscreen',
			'showAlignmentGridWhileDragging'
		])
	);
}

/**
 * Produit le contrat d'échange et de stockage, sans noms de constructeurs.
 * @param {Project} project Projet affiché ou traité en arrière-plan.
 * @returns {ProjectFile} Copie indépendante de la révision demandée.
 */
function toProjectFile(project: Project): ProjectFile {
	const content = SerializableBase.data(
		project.content,
		new Set([
			'durationPromise',
			'durationLoadState',
			'durationLoadError',
			'mediaReloadToken',
			'TEXT_NO_TRANSLATION_AVAILABLE'
		])
	) as ProjectFile['content'];
	for (const track of content.timeline.tracks) {
		for (const clip of track.clips) {
			clip.duration = clip.endTime - clip.startTime;
			if (clip.type !== 'Subtitle') continue;
			clip.type = project.kind === 'speech' ? 'speech-segment' : 'quran-verse';
			for (const translation of Object.values(clip.translations ?? {})) {
				if (project.kind === 'speech') {
					// Le texte et les indices globaux appartiennent aux clips de récitation.
					delete translation.text;
					delete translation.inlineStyleRuns;
					delete translation.wbwRanges;
					delete translation.startWordIndex;
					delete translation.endWordIndex;
				} else {
					delete translation.partTexts;
					delete translation.partStyles;
					delete translation.partWbwRanges;
				}
			}
		}
	}
	return {
		version: 4,
		kind: project.kind,
		detail: SerializableBase.data(
			project.detail,
			new Set(
				project.kind === 'speech'
					? ['kind', 'reciter', 'transcriptionProgress']
					: ['kind', 'speaker', 'transcriptionProgress', 'audioLanguage']
			)
		) as ProjectFile['detail'],
		content,
		preferences: preferences(project.projectEditorState)
	};
}

/**
 * Refuse les métadonnées réservées au registre interne et rétablit les styles composites.
 * @param {unknown} value Valeur issue d'un fichier externe.
 * @returns {void} Lève une erreur sur une clé réservée.
 */
function prepareData(value: unknown): void {
	if (!value || typeof value !== 'object') return;
	for (const key of Object.keys(value)) {
		if (['__className', '__proto__', 'constructor', 'prototype'].includes(key))
			throw new TypeError('Invalid data key');
		prepareData(Reflect.get(value, key));
	}
	if ('valueType' in value && 'value' in value && Array.isArray(value.value)) {
		for (const child of value.value) {
			if (child && typeof child === 'object' && 'valueType' in child) child.__className = 'Style';
		}
	}
}

/**
 * Hydrate une copie privée du fichier. Seuls les discriminants connus choisissent un adaptateur.
 * @param {ProjectFile} value Fichier V4 validé.
 * @returns {Project} Projet réactif indépendant.
 */
function hydrateProject(value: ProjectFile): Project {
	const file = structuredClone(value);
	prepareData(file);
	for (const track of file.content.timeline.tracks) {
		Object.assign(track, {
			__className:
				file.kind === 'speech' && track.type === 'Subtitle'
					? 'SpeechTrack'
					: trackAdapters[track.type]
		});
		for (const clip of track.clips) {
			const adapter = clipAdapters.get(clip.type);
			if (!adapter) throw new TypeError('Unknown clip');
			clip.__className = adapter;
			if (clip.type === 'quran-verse' || clip.type === 'speech-segment') clip.type = 'Subtitle';
			if (clip.category) Object.assign(clip.category, { __className: 'Category' });
			for (const translation of Object.values(clip.translations ?? {})) {
				if (file.kind === 'speech' && clip.type === 'Subtitle') translation.text = '';
				translation.__className =
					translation.type === 'verse'
						? 'VerseTranslation'
						: translation.type === 'predefined'
							? 'PredefinedSubtitleTranslation'
							: 'Translation';
			}
		}
	}
	const project = Project.fromJSON<Project>({
		detail: { ...file.detail, kind: file.kind },
		content: file.content,
		projectEditorState: file.preferences
	});
	getProjectSession(project);
	return project;
}

export const editorCodec: ProjectCodec<Project> = {
	kind: ['recitation', 'speech'],
	encode: toProjectFile,
	decode: hydrateProject,
	session: getProjectSession
};

/**
 * @param {Project} project Révision à publier hors du stockage de l'éditeur.
 * @returns {ProjectFile} Document V4 validé.
 */
export function encodeProject(project: Project): ProjectFile {
	return readProjectFile(toProjectFile(project), editorCodec.kind);
}

/**
 * @param {unknown} value Données externes.
 * @returns {Project} Projet indépendant après validation.
 */
export function decodeProject(value: unknown): Project {
	return hydrateProject(readProjectFile(value, editorCodec.kind));
}
