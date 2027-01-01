import { beginQueue, promptSession } from '$lib/services/app/promptSession.svelte';
import { videoFileExtension } from '$lib/constants/export';
import { validVideoRange, type TimeRange } from './exportRanges';
import type { SubtitleExportSettings } from '$lib/classes/settings/Settings.svelte';
import { getProjectSubtitleClips } from '$lib/editor/translations/translationEdits';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { validateTranscriptQuranReferences } from '$lib/services/speech/TranscriptReferenceService';
import { generateSubtitles, generateSubtitlesJson } from '$lib/services/export/subtitleContent';
import { generateYouTubeChapters } from '$lib/services/export/youtubeChapters';
import { isPermissionGranted, requestPermission } from '@tauri-apps/plugin-notification';
import { isAndroid } from '$lib/platform/capabilities';
import { invoke } from '@tauri-apps/api/core';
import { globalState } from '$lib/runes/globalState.svelte';
import ExportQueue from '$lib/services/export/ExportQueue';
import { AssetTrack } from '$lib/classes/timeline/tracks';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Utilities } from '$lib/core/Utilities';
import ExportService from '$lib/services/export/ExportService';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { join } from '@tauri-apps/api/path';
import { exists, remove, readDir, type DirEntry } from '@tauri-apps/plugin-fs';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import ExportFileService from '$lib/services/export/ExportFileService';
import { type default as Exportation, ExportKind } from '$lib/classes/export/Exportation.svelte';
import type { Project } from '$lib/classes/project/Project';
import { encodeProject } from '$lib/editor/session/projectFile';
import { ProjectService } from '$lib/services/project/ProjectService';
import { BatchService } from '$lib/services/batch/BatchService';
import { AssetType, SourceType, TrackType } from '$lib/classes/enums';

const RANDOM_BACKGROUND_EXTENSIONS = new Set([
	'png',
	'jpg',
	'jpeg',
	'gif',
	'bmp',
	'webp',
	'mp4',
	'avi',
	'mov',
	'mkv',
	'flv',
	'webm'
]);

export type RandomBackgroundDirectoryEntry = Pick<DirEntry, 'name' | 'isFile' | 'isDirectory'>;

export type RandomBackgroundPreparationOptions = {
	videoTrackId?: number;
	readDirectory?: (folder: string) => Promise<readonly RandomBackgroundDirectoryEntry[]>;
	randomValue?: number;
	joinPath?: (folder: string, fileName: string) => Promise<string>;
};

/**
 * Filtre les fichiers image et vidéo compatibles présents directement dans un dossier.
 * @param {readonly RandomBackgroundDirectoryEntry[]} entries Entrées du dossier à filtrer.
 * @returns {string[]} Noms des médias compatibles.
 */
export function getRandomBackgroundCandidates(
	entries: readonly RandomBackgroundDirectoryEntry[]
): string[] {
	return entries
		.filter((entry) => entry.isFile && !entry.isDirectory)
		.map((entry) => entry.name)
		.filter((name) => {
			const extension = name.split('.').at(-1)?.toLowerCase();
			return extension !== undefined && RANDOM_BACKGROUND_EXTENSIONS.has(extension);
		});
}

/**
 * Sélectionne un média compatible à partir d'une valeur aléatoire.
 * @param {readonly RandomBackgroundDirectoryEntry[]} entries Entrées du dossier à parcourir.
 * @param {number} randomValue Valeur pseudo-aléatoire comprise entre 0 et 1.
 * @returns {string | null} Nom du média choisi, ou `null` si aucun média n'est disponible.
 */
export function selectRandomBackgroundCandidate(
	entries: readonly RandomBackgroundDirectoryEntry[],
	randomValue: number = Math.random()
): string | null {
	const candidates = getRandomBackgroundCandidates(entries);
	if (candidates.length === 0) return null;

	const normalizedValue = Number.isFinite(randomValue)
		? Math.min(Math.max(randomValue, 0), 0.999999999)
		: 0;
	return candidates[Math.floor(normalizedValue * candidates.length)] ?? null;
}

/**
 * Construit le clip de fond temporaire correspondant au type de média sélectionné.
 * @param {number} assetId Identifiant de l'asset à utiliser.
 * @param {AssetType.Image | AssetType.Video} assetType Type de média sélectionné.
 * @param {number} audioDurationMs Durée audio totale du projet en millisecondes.
 * @returns {AssetClip} Clip prêt à être ajouté à la piste vidéo temporaire.
 */
export function createRandomBackgroundClip(
	assetId: number,
	assetType: AssetType.Image | AssetType.Video,
	audioDurationMs: number
): AssetClip {
	if (assetType === AssetType.Image) return new AssetClip(0, 0, assetId);

	const clip = new AssetClip(0, Math.max(0, audioDurationMs), assetId);
	clip.loopToClipEnd = true;
	return clip;
}

/**
 * Ajoute un arrière-plan aléatoire au clone destiné à l'export, sans modifier le projet source.
 * @param {Project} project Clone du projet à préparer.
 * @param {string} folder Dossier global contenant la pool de médias.
 * @param {RandomBackgroundPreparationOptions} options Piste cible et accès au dossier.
 * @returns {Promise<void | boolean>} Succès ou absence de média exploitable.
 */
export async function prepareRandomBackgroundProject(
	project: Project,
	folder: string,
	options: RandomBackgroundPreparationOptions = {}
): Promise<void | boolean> {
	const exportState = project.projectEditorState.export;
	if (!exportState.addRandomBackground || exportState.exportWithoutBackground) return;

	const folderPath = folder.trim();
	// Sans dossier configuré, conserver les pistes de la copie, y compris pour un lot.
	if (!folderPath) {
		exportState.addRandomBackground = false;
		return true;
	}

	const { timeline } = project.content;
	const videos = timeline.tracks.filter((track) => track.type === TrackType.Video);
	const audioDurationMs = timeline.getLongestTrackDuration().ms;

	let entries: readonly RandomBackgroundDirectoryEntry[];
	try {
		const readDirectory = options.readDirectory ?? ((path: string) => readDir(path));
		entries = await readDirectory(folderPath);
	} catch {
		return;
	}

	const candidate = selectRandomBackgroundCandidate(entries, options.randomValue);
	if (!candidate) return;

	try {
		const joinPath = options.joinPath ?? ((path: string, fileName: string) => join(path, fileName));
		const assetPath = await joinPath(folderPath, candidate);
		const asset = project.content.addAssetHeadless(assetPath, undefined, SourceType.Local, {
			suppressUiEffects: true
		});
		if (!asset || (asset.type !== AssetType.Image && asset.type !== AssetType.Video)) return;

		await asset.checkExistence();
		if (!asset.exists) return;
		if (asset.type === AssetType.Video) {
			await asset.ensureDurationLoaded();
			if (!asset.exists || asset.hasDurationLoadError()) return;
		}

		// Travailler uniquement sur le clone d'export. Masquer les anciens plans préserve
		// la durée du montage, même lorsque la vidéo dépasse la dernière piste audio.
		const background = createRandomBackgroundClip(asset.id, asset.type, audioDurationMs);
		const target = videos.length
			? timeline.getMediaTrack(TrackType.Video, options.videoTrackId)
			: null;
		const videoTrack = target && !target.clips.length ? target : new AssetTrack(TrackType.Video);
		if (videoTrack !== target) timeline.addTrack(videoTrack);
		for (const track of videos) track.hidden = track.id !== videoTrack.id;
		videoTrack.clips = [background];
		const key = 'track:' + videoTrack.id;
		const order = project.content.overlayLayerOrder;
		if (order?.length)
			project.content.overlayLayerOrder = [key, ...order.filter((id) => id !== key)];
		return true;
	} catch {
		// Une pool indisponible ou un média illisible ne doit pas bloquer l'export.
		return;
	}
}

/**
 * Conserve la plage d'export d'un projet même si elle dure moins d’une seconde.
 * @param {number} videoStartTime Début d'export enregistré en millisecondes.
 * @param {number} videoEndTime Fin d'export enregistrée en millisecondes.
 * @param {number} audioDuration Durée audio totale en millisecondes.
 * @returns {[number, number]} Plage enregistrée ou plage complète en l’absence de sélection.
 */
export function resolveProjectVideoExportRange(
	videoStartTime: number,
	videoEndTime: number,
	audioDuration: number
): [number, number] {
	if (!Number.isFinite(audioDuration) || audioDuration <= 0)
		throw new Error('INVALID_EXPORT_DURATION');
	if (validVideoRange(videoStartTime, videoEndTime, audioDuration))
		return [videoStartTime, videoEndTime];
	if (!videoStartTime && !videoEndTime) return [0, audioDuration];
	throw new Error('INVALID_EXPORT_DURATION');
}

/**
 * Fige les préférences de rendu et de partage à la demande d’export.
 * @returns {Exportation['preferences']} Options indépendantes des réglages futurs.
 */
function capturePreferences(): Exportation['preferences'] {
	const settings = globalState.settings?.exportSettings;
	if (!settings) return;
	const { videoCodec, includeQuranCaptionPromotion, quranCaptionPromotionPosition } = settings;
	return {
		videoCodec,
		performanceProfile: 'balanced',
		renderer: settings.renderer ?? 'auto',
		shareTranslationSplits: settings.shareTranslationSplits,
		includeQuranCaptionPromotion,
		quranCaptionPromotionPosition
	};
}

/** Fige les options communes à toutes les vidéos de la demande.
 * @returns {object} Réglages d'encodage, arrière-plans et modèle de nommage.
 */
export function captureVideoOptions() {
	return {
		preferences: capturePreferences(),
		randomBackgroundFolder: globalState.settings?.exportSettings.randomBackgroundFolder ?? '',
		fileNameFormats: {
			speech: globalState.settings?.defaultValuesSettings.speechFileNameFormat ?? '',
			recitation: globalState.settings?.defaultValuesSettings.exportFileNameFormat ?? ''
		}
	};
}

export default class Exporter {
	/** Demande au premier export le droit de publier la progression Android.
	 * @returns {Promise<void>} Fin de la demande.
	 */
	private static async requestExportNotificationPermission(): Promise<void> {
		try {
			if (!(await isPermissionGranted())) await requestPermission();
		} catch (error) {
			console.warn('Unable to request export notification permission:', error);
		}
	}

	/**
	 * Exporte le projet sous forme de sous-titres
	 */
	static async exportSubtitles(source: Project, options: SubtitleExportSettings) {
		const projectName = ExportFileService.getProjectNameForFile(source);
		const customFileName = options.customFileName
			.trim()
			.replace(/\.(srt|vtt)$/i, '')
			.replace(/[/\\:*?"<>|]/g, '_');
		const { fileContent, settings, count } = await generateSubtitles(source, options);
		const extension = settings.format.toLowerCase();
		const fileName = customFileName
			? `${customFileName}.${extension}`
			: `qurancaption_subtitles_${projectName}.${extension}`;
		if (!(await ExportFileService.saveTextFile(fileName, fileContent, 'Subtitles'))) return;
		AnalyticsService.trackSubtitlesExport(
			settings.format,
			settings.includedTargets,
			settings.exportVerseNumbers,
			count
		);
	}

	/** @param {Project} projectData Document à encoder. @returns {Promise<void>} Fin de l'export JSON. */
	static async exportProjectData(projectData: Project, name = '') {
		if (!projectData) {
			console.error('No project data available for export.');
			return;
		}

		const json = JSON.stringify(encodeProject(projectData), null, 2);
		const projectName = ExportFileService.getProjectNameForFile(projectData);
		const fileName = name.trim()
			? ExportFileService.sanitizeFileName(name.replace(/\.json$/i, '')) + '.json'
			: `qurancaption_project_${projectName}.json`;
		AnalyticsService.track('project_data_exported', {
			project_type: projectData.kind,
			outcome: (await ExportFileService.saveTextFile(fileName, json, 'Project data'))
				? 'completed'
				: 'canceled'
		});
	}

	/**
	 * Exporte un projet avec ses assets dans un paquet `.qc`.
	 * @param {Project | null | undefined} project Projet à exporter.
	 * @returns {Promise<void>} Promesse résolue lorsque le paquet est enregistré.
	 */
	static async exportProjectPackage(project: Project, name = ''): Promise<void> {
		const projectData = project.clone();

		if (!projectData) {
			console.error('No project data available for package export.');
			return;
		}

		const projectName = ExportFileService.getProjectNameForFile(projectData);
		const fileName = name.trim()
			? ExportFileService.sanitizeFileName(name.replace(/\.qc$/i, '')) + '.qc'
			: `qurancaption_project_${projectName}.qc`;
		if (isAndroid) {
			const temporary = await join(
				await ProjectService.ensureFolder(ExportService.exportFolder),
				'project-package-' + Utilities.randomId() + '.qc'
			);
			try {
				await ProjectService.exportProjectPackage(projectData, temporary);
				const uri = await invoke<string>('publish_android_export', {
					sourcePath: temporary,
					destinationUri: fileName,
					folder: globalState.settings?.persistentUiState.androidExportFolder
				});
				await ExportFileService.trackExportedFile(uri, get(LL).home.exportProject(), fileName);
				AnalyticsService.track('project_data_exported', {
					project_type: project.kind,
					outcome: 'completed'
				});
			} finally {
				if (await exists(temporary)) await remove(temporary);
			}
			return;
		}
		const exportFolder = await ExportService.getExportFolder();
		const filePath = await ExportService.constrainFilePathLength(
			await join(exportFolder, fileName)
		);

		const result = await ExportFileService.destination(filePath, true, (path, overwrite) =>
			ProjectService.exportProjectPackage(projectData, path, overwrite)
		);
		AnalyticsService.track('project_data_exported', {
			project_type: project.kind,
			outcome: result ? 'completed' : 'canceled'
		});
		if (result)
			await ExportFileService.trackExportedFile(result.path, get(LL).home.exportProject());
	}

	/**
	 * Exporte les sous-titres édités et les données de chaque mot.
	 * @returns {Promise<void>}
	 */
	static async exportSubtitlesJson(project: Project, name = ''): Promise<void> {
		if (!project) {
			console.error('No project data available for subtitle JSON export.');
			return;
		}

		const projectData = project.kind === 'speech' ? project.clone() : project;
		if (projectData.kind === 'speech') {
			// Le panneau d'export peut être ouvert avant le chargement du corpus par la preview.
			for (const clip of projectData.content.timeline.getSubtitleTrack().clips) {
				if (!(clip instanceof SpeechClip)) continue;
				const error = await validateTranscriptQuranReferences(clip.parts);
				if (error) throw new Error(error);
			}
			const catalog = projectData.content.projectTranslation;
			await catalog.prepareSpeechReferences(projectData, catalog.addedTranslationEditions);
		}
		const { content } = generateSubtitlesJson(projectData);
		const projectName = ExportFileService.getProjectNameForFile(projectData);
		const fileName = name.trim()
			? ExportFileService.sanitizeFileName(name.replace(/\.json$/i, '')) + '.json'
			: `qurancaption_subtitles_data_${projectName}.json`;
		AnalyticsService.track('project_data_exported', {
			project_type: projectData.kind,
			outcome: (await ExportFileService.saveTextFile(fileName, content, 'Subtitle JSON'))
				? 'completed'
				: 'canceled'
		});
	}

	static async backupAllProjects() {
		const projectIds = await ProjectService.getProjectIdsForBackup();
		const batches = await BatchService.loadAll();
		if (!projectIds.size && !batches.length) return 'empty';

		// Un projet disparu avant l'indexation peut encore être référencé par un lot.
		for (const batch of batches)
			for (const { projectId } of batch.projects) projectIds.add(projectId);

		const projects: Project[] = [];
		for (const id of projectIds) projects.push(await ProjectService.load(id));
		const path = await ExportFileService.saveTextFile(
			`qurancaption_backup_${Date.now()}.json`,
			JSON.stringify({
				version: 2,
				projects: projects.map(encodeProject),
				batches: batches.map((batch) => batch.toJSON())
			}),
			get(LL).settings.projectBackup()
		);
		return path ? 'saved' : 'cancelled';
	}

	/**
	 * Exporte un batch et tous ses projets dans le format de backup versionné.
	 * @param {number} batchId Identifiant du batch à exporter.
	 * @returns {Promise<void>} Promesse résolue après l'écriture du backup.
	 */
	static async backupBatch(batchId: number): Promise<void> {
		const batch = await BatchService.load(batchId);
		const projects = await Promise.all(
			batch.projects.map((item) => ProjectService.load(item.projectId))
		);
		await ExportFileService.saveTextFile(
			`qurancaption_batch_${batch.id}_${Date.now()}.json`,
			JSON.stringify({
				version: 2,
				projects: projects.map(encodeProject),
				batches: [batch.toJSON()]
			}),
			get(LL).settings.projectBackup()
		);
	}

	/**
	 * Exporte les chapitres YouTube du projet courant.
	 * @returns {Promise<void>} Promesse résolue après l'écriture du fichier.
	 */
	static async exportYtbChapters(source: Project, edited?: string): Promise<void> {
		const project = source.clone();
		const state = project.projectEditorState.export;
		const choice = state.ytbChaptersChoice;
		if (project.kind === 'speech') return;
		const preferences = globalState.settings?.exportSettings;
		const result = await generateYouTubeChapters(
			project,
			choice,
			state.exportOnlyRecitation,
			null,
			preferences?.includeQuranCaptionPromotion &&
				preferences.quranCaptionPromotionPosition === 'start'
		);
		if (result.chapterCount === 0) {
			console.error('No subtitle clips available for export.');
			return;
		}

		const projectName = ExportFileService.getProjectNameForFile(project);
		const customFileName = state.customFileName
			.trim()
			.replace(/\.txt$/i, '')
			.replace(/[/\\:*?"<>|]/g, '_');
		const fileName = customFileName
			? `${customFileName}.txt`
			: `qurancaption_chapters_${projectName}.txt`;
		if (
			!(await ExportFileService.saveTextFile(
				fileName,
				edited ?? result.content,
				'YouTube chapters'
			))
		)
			return;
		AnalyticsService.trackYtbChaptersExport(
			choice,
			result.chapterCount,
			result.exportStart,
			result.exportEnd
		);
	}

	/**
	 * Lance un export PNG des sous-titres sur une copie isolée du projet.
	 * @param {Project} sourceProject Projet à exporter.
	 * @param {TimeRange} [range] Plage de sous-titres entiers.
	 * @returns {Promise<void>} Promesse résolue après l'inscription de l'export dans la file.
	 */
	static async exportImages(sourceProject: Project, range?: TimeRange): Promise<void> {
		const project = sourceProject.clone();
		if (range) {
			project.projectEditorState.export.videoStartTime = range.start;
			project.projectEditorState.export.videoEndTime = range.end;
		}
		project.projectEditorState.export.exportOnlyRecitation = false;
		project.projectEditorState.export.skipRanges = [];
		project.projectEditorState.export.exportWithoutBackground = false;
		const preferences = capturePreferences();
		const exportId = Utilities.randomId().toString();
		project.detail.id = Number(exportId);
		const folderName = `${ExportFileService.getProjectNameForFile(project)}_images_${exportId}`;
		const folderPath = await join(await ExportService.getExportFolder(), folderName);
		await ExportQueue.enqueue(project, {
			finalFilePath: folderPath,
			exportKind: ExportKind.Image,
			exportLabel: (
				get(LL).export as unknown as { imageExportOption: () => string }
			).imageExportOption(),
			preferences,
			sourceProjectId: sourceProject.detail.id
		});
	}

	/**
	 * Exporte le projet sous forme de vidéo.
	 * @param {Project} sourceProject Projet à exporter.
	 * @param {TimeRange} [range] Plage résolue depuis la bibliothèque.
	 * @returns {Promise<void>} Fin de la mise en file ou de l'annulation.
	 */
	static async exportVideo(sourceProject: Project, range?: TimeRange) {
		const project = sourceProject.clone();
		if (range) {
			project.projectEditorState.export.videoStartTime = range.start;
			project.projectEditorState.export.videoEndTime = range.end;
		}
		const options = captureVideoOptions();
		const videoExtension = videoFileExtension(project.projectEditorState.export);
		const exportFileName =
			project.detail.generateExportFileName(
				project.projectEditorState.export,
				getProjectSubtitleClips(project),
				options.fileNameFormats[project.kind]
			) +
			'.' +
			videoExtension;
		let exportFilePath = await ExportService.constrainFilePathLength(
			await join(await ExportService.getExportFolder(), exportFileName)
		);
		const root = exportFilePath.slice(0, -videoExtension.length - 1);
		let suffix = 1;
		while (
			globalState.exportations.some(
				(job) => job.isOnGoing() && job.finalFilePath.toLowerCase() === exportFilePath.toLowerCase()
			) ||
			(suffix > 1 && !isAndroid && (await exists(exportFilePath)))
		)
			exportFilePath = await ExportService.constrainFilePathLength(
				root + '-' + suffix++ + '.' + videoExtension
			);
		const destination = isAndroid
			? { path: exportFilePath, overwrite: false }
			: await ExportFileService.destination(exportFilePath, true);
		if (!destination) return;
		exportFilePath = destination.path;
		const allowOverwrite = destination.overwrite;

		// Génère un ID d'export unique.
		const exportId = Utilities.randomId().toString();
		if (isAndroid) await Exporter.requestExportNotificationPermission();

		if (
			project.projectEditorState.export.addRandomBackground &&
			!project.projectEditorState.export.exportWithoutBackground &&
			!(await prepareRandomBackgroundProject(project, options.randomBackgroundFolder))
		)
			throw new Error(get(LL).export.desk.pool());
		project.detail.id = Number(exportId); // L'ID du projet est l'ID d'export

		await ExportQueue.enqueue(project, {
			finalFilePath: exportFilePath,
			allowOverwrite,
			preferences:
				options.preferences && project.projectEditorState.export.videoCodec
					? { ...options.preferences, videoCodec: project.projectEditorState.export.videoCodec }
					: options.preferences,
			sourceProjectId: sourceProject.detail.id
		});
	}

	/**
	 * Ajoute plusieurs plages vidéo du même projet à la file d'export.
	 * @param {Project} sourceProject Projet source à cloner pour chaque plage.
	 * @param {ReadonlyArray<{ startTime: number; endTime: number }>} ranges Plages à exporter dans l'ordre.
	 * @param {boolean} [numbered] Numérote les vidéos découpées, même avec un nom personnalisé.
	 * @returns {Promise<void>} Promesse résolue après l'ajout de toutes les plages.
	 */
	static async queueVideoRanges(
		sourceProject: Project,
		ranges: ReadonlyArray<{ startTime: number; endTime: number }>,
		numbered = false
	): Promise<void> {
		const revision = sourceProject.clone();
		const options = captureVideoOptions();
		const requestedRanges = ranges.map(({ startTime, endTime }) => ({ startTime, endTime }));
		const videoExtension = videoFileExtension(revision.projectEditorState.export);
		const exportFolder = await ExportService.getExportFolder();
		const reservedPaths = new Set(
			globalState.exportations
				.filter((job) => job.isOnGoing())
				.map((job) => job.finalFilePath.toLowerCase())
		);

		beginQueue(globalState.exportations.some((job) => job.isOnGoing()));
		promptSession.groups++;
		try {
			const subtitleClips = getProjectSubtitleClips(revision);
			const digits = Math.max(3, String(requestedRanges.length).length);
			for (const [index, range] of requestedRanges.entries()) {
				// queueProjectVideo fige déjà une copie propre à chaque fichier.
				revision.projectEditorState.export.videoStartTime = range.startTime;
				revision.projectEditorState.export.videoEndTime = range.endTime;
				const baseFileName = revision.detail.generateExportFileName(
					revision.projectEditorState.export,
					subtitleClips,
					options.fileNameFormats[revision.kind]
				);

				const number = numbered ? '-' + String(index + 1).padStart(digits, '0') : '';
				let collisionSuffix = 0;
				let fileName = '';
				let filePath = '';
				do {
					const suffix = collisionSuffix === 0 ? '' : `-${collisionSuffix}`;
					fileName = `${baseFileName}${number}${suffix}.${videoExtension}`;
					filePath = await ExportService.constrainFilePathLength(
						await join(exportFolder, fileName)
					);
					collisionSuffix += 1;
				} while (reservedPaths.has(filePath.toLowerCase()) || (await exists(filePath)));
				reservedPaths.add(filePath.toLowerCase());

				await Exporter.queueProjectVideo(revision, filePath, options, 'ranges');
			}
		} catch (error) {
			promptSession.failed = true;
			throw error;
		} finally {
			promptSession.groups--;
		}
	}

	/**
	 * Ajoute un projet explicite à la queue vidéo existante sans modifier le projet courant.
	 * @param {Project} sourceProject Projet sauvegardé contenant ses propres réglages d'export.
	 * @param {string} finalFilePath Chemin final réservé sans écrasement.
	 * @param {ReturnType<typeof captureVideoOptions>} options Paramètres fixés lors de la demande.
	 * @param {'batch'|'ranges'} origin Origine de la demande.
	 * @param {Exportation['batch']} [batch] Sortie planifiée.
	 * @returns {Promise<number>} Identifiant runtime visible dans l'Export Monitor.
	 */
	static async queueProjectVideo(
		sourceProject: Project,
		finalFilePath: string,
		options = captureVideoOptions(),
		origin: 'batch' | 'ranges' = 'batch',
		batch?: Exportation['batch']
	): Promise<number> {
		const project = sourceProject.clone();
		const exportLabel = project.detail.name;
		const exportId = Utilities.randomId();
		if (isAndroid) await Exporter.requestExportNotificationPermission();
		if (
			project.projectEditorState.export.addRandomBackground &&
			!project.projectEditorState.export.exportWithoutBackground &&
			!(await prepareRandomBackgroundProject(project, options.randomBackgroundFolder))
		)
			throw new Error(get(LL).export.desk.pool());
		const exportSettings = project.projectEditorState.export;
		const [videoStartTime, videoEndTime] = resolveProjectVideoExportRange(
			exportSettings.videoStartTime,
			exportSettings.videoEndTime,
			project.content.timeline.getLongestTrackDuration().ms
		);
		exportSettings.videoStartTime = videoStartTime;
		exportSettings.videoEndTime = videoEndTime;
		project.detail.id = exportId;
		await ExportQueue.enqueue(project, {
			finalFilePath,
			exportLabel,
			origin,
			batch,
			preferences:
				options.preferences && project.projectEditorState.export.videoCodec
					? { ...options.preferences, videoCodec: project.projectEditorState.export.videoCodec }
					: options.preferences,
			sourceProjectId: sourceProject.detail.id
		});
		return exportId;
	}
}
