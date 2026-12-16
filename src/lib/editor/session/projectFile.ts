import { readStyles, saveStyles, saveText } from '$lib/classes/styles/styleDocument';
import { readTextClips } from '$lib/services/styles/ProjectStyleContentService';
import { importImageClips } from '$lib/services/styles/imageClips';
import { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { durationBetweenMs } from '$lib/core/time';
import { readProjectFile, type ProjectFile } from '$lib/core/document';
import type { ProjectCodec } from '$lib/core/ProjectStore';
import { getProjectSession } from './projectSession';
import { Project } from '$lib/classes/project/Project';
import type { ProjectEditorState } from '$lib/classes/project/ProjectEditorState.svelte';
import { SerializableBase } from '$lib/classes/serialization/SerializableBase';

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
	['Pre-defined Subtitle', 'PredefinedSubtitleClip'],
	['Custom Text', 'CustomTextClip']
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
			'markedSubtitleStart',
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
			'videoStyle',
			'category',
			'probeFailure',
			'durationLoadState',
			'durationLoadError',
			'mediaReloadToken',
			'TEXT_NO_TRANSLATION_AVAILABLE'
		])
	) as ProjectFile['content'];
	content.videoStyle = saveStyles(project.content.videoStyle.styles);
	for (const [i, track] of content.timeline.tracks.entries()) {
		if (!track.transitions?.length) delete track.transitions;
		for (const [j, clip] of track.clips.entries()) {
			const source = project.content.timeline.tracks[i].clips[j];
			if (source instanceof CustomTextClip && source.category)
				clip.category = saveText(source.category);
			clip.duration = durationBetweenMs(clip.startTime, clip.endTime);
			if (clip.type !== 'Subtitle') continue;
			clip.type = project.kind === 'speech' ? 'speech-segment' : 'quran-verse';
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
 * Refuse les métadonnées réservées au registre interne .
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
}

/**
 * Hydrate une copie privée du fichier. Seuls les discriminants connus choisissent un adaptateur.
 * @param {ProjectFile} value Fichier V4 validé.
 * @returns {Project} Projet réactif indépendant.
 */
function hydrateProject(value: ProjectFile): Project {
	const file = structuredClone(value);
	prepareData(file);
	const { styles, duration } = readStyles(file.content.videoStyle);
	file.content.videoStyle = { styles: [] };
	const images: Record<string, unknown>[] = [];
	const texts = new Map<number, (typeof file.content.timeline.tracks)[number]['clips']>();
	for (const track of file.content.timeline.tracks) {
		if (track.type !== 'CustomClip') continue;
		for (const clip of track.clips)
			if (clip.type === 'Custom Image')
				images.push({ ...clip, hidden: track.hidden, locked: track.locked });
		texts.set(
			track.id,
			track.clips.filter((c) => c.type === 'Custom Text')
		);
		track.clips = [];
	}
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
			for (const translation of Object.values(clip.translations ?? {})) {
				translation.__className =
					translation.type === 'speech'
						? 'SpeechTranslation'
						: translation.type === 'verse'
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
	const content = project.content;
	content.videoStyle.styles = styles;
	const end = content.timeline.getLongestTrackDuration().ms;
	const ids = importImageClips(content, images, duration);
	for (const track of content.timeline.tracks) {
		const raw = texts.get(track.id);
		if (!raw) continue;
		track.clips = raw
			.flatMap((item) => {
				const clips = readTextClips(item, end, duration);
				ids.set(
					'custom:' + item.id,
					clips.map((c) => 'custom:' + c.id)
				);
				return clips;
			})
			.sort((a, b) => a.startTime - b.startTime);
	}
	content.overlayLayerOrder = content.overlayLayerOrder.flatMap((id) => ids.get(id) ?? [id]);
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
