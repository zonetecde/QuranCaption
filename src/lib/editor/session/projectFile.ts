import { resourceInfo } from '$lib/services/translations/translationCatalog.svelte';
import { environmentDefaults, readCamera, readEnvironment } from '$lib/core/cameraMotion';
import { readText, readStyles, saveStyles, saveText } from '$lib/classes/styles/styleDocument';
import { CustomTextClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { initialVerse } from '$lib/classes/translations/ProjectTranslation.svelte';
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
	const result = SerializableBase.data(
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
	) as Record<string, unknown>;
	const original = reviewPreferences.get(state);
	if (original)
		for (const [key, values] of Object.entries(original))
			Object.assign(result[key] as object, values);
	return result;
}
export const reviewPreferences = new WeakMap<
	ProjectEditorState,
	Record<string, Record<string, unknown>>
>();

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
	// Distinguer une activation volontaire des anciens fichiers au réglage identique.
	const env = project.content.environment;
	if (env.kind === 'staticScene' && env.mode === 2) content.videoBackgroundSelected = true;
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
					? ['kind', 'reciter', 'reciterCalligraphy', 'transcriptionProgress']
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
	const env = readEnvironment(file.content.environment);
	const styles = readStyles(file.content.videoStyle);
	// Les anciens projets activaient la parallaxe même sans décor ni texte 3D.
	if (env.kind === 'staticScene' && env.mode === 2 && !file.content.videoBackgroundSelected) {
		const pilot = styles.find((style) => style.target === env.pilot);
		const motion = pilot?.findStyle('animation-13');
		if (
			!motion?.value &&
			!motion?.keyframes.length &&
			!Object.values(pilot?.overrides ?? {}).some((local) => local['animation-13']) &&
			!Object.values(pilot?.overrideKeyframes ?? {}).some(
				(local) => local['animation-13']?.length
			) &&
			JSON.stringify(env) === JSON.stringify({ ...environmentDefaults('staticScene'), mode: 2 })
		)
			env.mode = 0;
	}
	delete file.content.videoBackgroundSelected;
	file.content.environment = env;
	file.content.cameraMotion = readCamera(file.content.cameraMotion);
	file.content.videoStyle = { styles: [] };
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
			if (track.type === 'Video' && 'loopUntilAudioEnd' in clip) {
				clip.loopToClipEnd ??= clip.loopUntilAudioEnd === true;
				delete clip.loopUntilAudioEnd;
			}
			if (clip.type === 'Custom Text')
				clip.category = readText(clip.category as Record<string, unknown>).toJSON();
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
	// Les anciens projets gardent aussi le texte simple si le nom a depuis reçu une calligraphie.
	if (file.kind === 'recitation' && !('reciterCalligraphy' in file.detail))
		file.detail.reciterCalligraphy = 0;
	const project = Project.fromJSON<Project>({
		detail: { ...file.detail, kind: file.kind },
		content: file.content,
		projectEditorState: file.preferences
	});
	// Les projets antérieurs regroupaient les découpages communautaires sous « fetched ».
	const { filters } = project.projectEditorState.translationsEditor;
	if (project.kind === 'recitation') {
		// Rectifier les bornes enregistrées sans initialiser le résumé vide d'un brouillon.
		const track = project.content.timeline.getSubtitleTrack();
		if (project.detail.verseRange?.parts.length) project.detail.updateVerseRange(track);
		// Une édition récupérée peut n'avoir conservé que certaines lignes. Ne pas deviner leur texte.
		const catalog = project.content.projectTranslation;
		for (const edition of catalog.addedTranslationEditions) {
			if (edition.personal !== 'project') continue;
			let missing = false;
			for (const clip of track.clips) {
				if (!(clip instanceof SubtitleClip) || clip.translations[edition.name]) continue;
				clip.translations[edition.name] = initialVerse(edition, undefined, clip.isFullVerse);
				missing = true;
			}
			if (missing && !project.detail.translations[edition.name])
				catalog.updateProjectPercentage(project, edition);
		}
		filters.community ??= !!filters.fetched;
		// Seul le filtre « Tous » doit inclure automatiquement les traductions vierges.
		filters['to translate'] ??= Object.values(filters).every(Boolean);
	}
	const content = project.content;
	for (const entry of content.projectTranslation.addedTranslationEditions) {
		// Les anciennes coupes pouvaient laisser une progression périmée. Préserver le libellé du fichier.
		const summary = project.detail.translations?.[entry.name];
		if (summary) summary.percentage = content.projectTranslation.projectPercentage(project, entry);
		// Corrige les crédits turcs sans toucher aux textes, aux clés ni aux bornes sauvegardées.
		const edition = entry.quranEdition ?? entry;
		if (edition.personal || typeof edition.key !== 'string' || !edition.key.startsWith('qc-tur-'))
			continue;
		const item = resourceInfo(edition.key);
		if (!item || item.version !== edition.version) continue;
		if (summary && summary.label === edition.author) summary.label = item.author;
		edition.author = item.author;
		edition.title = item.title;
	}
	content.videoStyle.styles = styles;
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
