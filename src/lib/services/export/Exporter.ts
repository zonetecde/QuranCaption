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
import { AssetClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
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
import ModalManager from '$lib/components/modals/ModalManager';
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
	clip.loopUntilAudioEnd = true;
	return clip;
}

/**
 * Ajoute un arrière-plan aléatoire au clone destiné à l'export, sans modifier le projet source.
 * @param {Project} project Clone du projet à préparer.
 * @param {string} folder Dossier global contenant la pool de médias.
 * @param {RandomBackgroundPreparationOptions} options Piste cible et accès au dossier.
 * @returns {Promise<void>} Promesse résolue même si la pool ne peut pas être utilisée.
 */
export async function prepareRandomBackgroundProject(
	project: Project,
	folder: string,
	options: RandomBackgroundPreparationOptions = {}
): Promise<void> {
	const exportState = project.projectEditorState.export;
	if (!exportState.addRandomBackground || exportState.exportWithoutBackground) return;

	const folderPath = folder.trim();
	if (!folderPath) return;

	const { timeline } = project.content;
	if (timeline.tracks.some((t) => t.type === TrackType.Video && t.clips.length)) return;
	const videoTrack = timeline.getMediaTrack(TrackType.Video, options.videoTrackId);
	const audioDurationMs = timeline.getLongestTrackDurationIgnoringLoopedVideo().ms;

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

		videoTrack.clips = [createRandomBackgroundClip(asset.id, asset.type, audioDurationMs)];
	} catch {
		// Une pool indisponible ou un média illisible ne doit pas bloquer l'export.
		return;
	}
}

/**
 * Conserve la plage d'export d'un projet si elle dure au moins une seconde.
 * @param {number} videoStartTime Début d'export enregistré en millisecondes.
 * @param {number} videoEndTime Fin d'export enregistrée en millisecondes.
 * @param {number} audioDuration Durée audio totale en millisecondes.
 * @returns {[number, number]} Plage enregistrée ou plage audio complète si elle est invalide.
 */
export function resolveProjectVideoExportRange(
	videoStartTime: number,
	videoEndTime: number,
	audioDuration: number
): [number, number] {
	if (!Number.isFinite(audioDuration) || audioDuration <= 0)
		throw new Error('INVALID_EXPORT_DURATION');
	if (
		Number.isFinite(videoStartTime) &&
		Number.isFinite(videoEndTime) &&
		videoStartTime >= 0 &&
		videoEndTime <= audioDuration &&
		videoEndTime - videoStartTime >= 1000
	)
		return [videoStartTime, videoEndTime];
	return [0, audioDuration];
}

/**
 * Capture uniquement les préférences utilisées par l'encodeur.
 * @returns {Exportation['preferences']} Options indépendantes des réglages futurs.
 */
function capturePreferences(): Exportation['preferences'] {
	const settings = globalState.settings?.exportSettings;
	if (!settings) return;
	const {
		videoCodec,
		performanceProfile,
		includeQuranCaptionPromotion,
		quranCaptionPromotionPosition
	} = settings;
	return {
		videoCodec,
		performanceProfile,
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
		fileNameFormat: globalState.settings?.defaultValuesSettings.exportFileNameFormat ?? ''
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
		const customFileName = options.customFileName.trim().replace(/[/\\:*?"<>|]/g, '_');
		const { fileContent, settings, count } = await generateSubtitles(source, options);
		const extension = settings.format.toLowerCase();
		const fileName = customFileName
			? `${customFileName}.${extension}`
			: `qurancaption_subtitles_${projectName}.${extension}`;
		await ExportFileService.saveTextFile(fileName, fileContent, 'Subtitles');
		AnalyticsService.trackSubtitlesExport(
			settings.format,
			settings.includedTargets,
			settings.exportVerseNumbers,
			count
		);
	}

	/** @param {Project} projectData Document à encoder. @returns {Promise<void>} Fin de l'export JSON. */
	static async exportProjectData(projectData: Project) {
		if (!projectData) {
			console.error('No project data available for export.');
			return;
		}

		const json = JSON.stringify(encodeProject(projectData), null, 2);
		const projectName = ExportFileService.getProjectNameForFile(projectData);
		const fileName = `qurancaption_project_${projectName}.json`;
		await ExportFileService.saveTextFile(fileName, json, 'Project data');
	}

	/**
	 * Exporte un projet avec ses assets dans un paquet `.qc`.
	 * @param {Project | null | undefined} project Projet à exporter.
	 * @returns {Promise<void>} Promesse résolue lorsque le paquet est enregistré.
	 */
	static async exportProjectPackage(project: Project): Promise<void> {
		const projectData = project.clone();

		if (!projectData) {
			console.error('No project data available for package export.');
			return;
		}

		const projectName = ExportFileService.getProjectNameForFile(projectData);
		const fileName = `qurancaption_project_${projectName}.qc`;
		if (isAndroid) {
			const temporary = await join(
				await ProjectService.ensureFolder(ExportService.exportFolder),
				'project-package-' + Utilities.randomId() + '.qc'
			);
			try {
				await ProjectService.exportProjectPackage(projectData, temporary);
				const uri = await invoke<string>('publish_android_export', {
					sourcePath: temporary,
					destinationUri: fileName
				});
				await ExportFileService.trackExportedFile(uri, get(LL).home.exportProject(), fileName);
			} finally {
				if (await exists(temporary)) await remove(temporary);
			}
			return;
		}
		const exportFolder = await ExportService.getExportFolder();
		const filePath = await ExportService.constrainFilePathLength(
			await join(exportFolder, fileName)
		);

		await ProjectService.exportProjectPackage(projectData, filePath);
		await ExportFileService.trackExportedFile(filePath, get(LL).home.exportProject());
	}

	/**
	 * Exporte les sous-titres édités et les données de chaque mot.
	 * @returns {Promise<void>}
	 */
	static async exportSubtitlesJson(project: Project): Promise<void> {
		if (!project) {
			console.error('No project data available for subtitle JSON export.');
			return;
		}

		try {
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
			const fileName = `qurancaption_subtitles_data_${projectName}.json`;
			await ExportFileService.saveTextFile(fileName, content, 'Subtitle JSON');
		} catch (error) {
			console.error('Unable to export subtitle JSON:', error);
		}
	}

	static async backupAllProjects() {
		const projectsDetails = globalState.userProjectsDetails;
		if (!projectsDetails || projectsDetails.length === 0) {
			console.error('No projects available for backup.');
			return;
		}

		const projects: Project[] = [];
		for (const project of projectsDetails) {
			const json = await ProjectService.load(project.id);
			projects.push(json);
		}
		const batches = await BatchService.loadAll();

		await ExportFileService.saveTextFile(
			`qurancaption_backup_${Date.now()}.json`,
			JSON.stringify({
				version: 2,
				projects: projects.map(encodeProject),
				batches: batches.map((batch) => batch.toJSON())
			}),
			get(LL).settings.projectBackup()
		);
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
	static async exportYtbChapters(source: Project): Promise<void> {
		const project = source.clone();
		const state = project.projectEditorState.export;
		const choice = state.ytbChaptersChoice;
		const result = await generateYouTubeChapters(project, choice, state.exportOnlyRecitation);
		if (result.chapterCount === 0) {
			console.error('No subtitle clips available for export.');
			return;
		}

		const projectName = ExportFileService.getProjectNameForFile(project);
		const customFileName = state.customFileName.trim().replace(/[/\\:*?"<>|]/g, '_');
		const fileName = customFileName
			? `${customFileName}.txt`
			: `qurancaption_chapters_${projectName}.txt`;
		await ExportFileService.saveTextFile(fileName, result.content, 'YouTube chapters');
		AnalyticsService.trackYtbChaptersExport(
			choice,
			result.chapterCount,
			result.exportStart,
			result.exportEnd
		);
	}

	/**
	 * Lance un export PNG des sous-titres sur une copie isolée du projet.
	 * @returns {Promise<void>} Promesse résolue après l'ouverture de la fenêtre d'export.
	 */
	static async exportImages(sourceProject: Project): Promise<void> {
		const project = sourceProject.clone();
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
	 */
	static async exportVideo(sourceProject: Project) {
		const project = sourceProject.clone();
		const options = captureVideoOptions();
		const videoExtension = project.projectEditorState.export.exportWithoutBackground
			? project.projectEditorState.export.transparentExportFormat === 'webm_vp9_alpha'
				? 'webm'
				: 'mov'
			: 'mp4';
		const exportFileName =
			project.detail.generateExportFileName(
				project.projectEditorState.export,
				getProjectSubtitleClips(project),
				options.fileNameFormat
			) +
			'.' +
			videoExtension;
		const exportFilePath = await ExportService.constrainFilePathLength(
			await join(await ExportService.getExportFolder(), exportFileName)
		);
		const allowOverwrite = !isAndroid && (await exists(exportFilePath));
		if (allowOverwrite) {
			const confirmOverwrite = await ModalManager.confirmModal(
				get(LL).export.overwriteExistingVideo(),
				true
			);
			if (!confirmOverwrite) {
				return;
			}
		}

		// Génère un ID d'export unique.
		const exportId = Utilities.randomId().toString();
		if (isAndroid) await Exporter.requestExportNotificationPermission();

		await prepareRandomBackgroundProject(project, options.randomBackgroundFolder);
		project.detail.id = Number(exportId); // L'ID du projet est l'ID d'export

		await ExportQueue.enqueue(project, {
			finalFilePath: exportFilePath,
			allowOverwrite,
			preferences: options.preferences,
			sourceProjectId: sourceProject.detail.id
		});
	}

	/**
	 * Ajoute plusieurs plages vidéo du même projet à la file d'export séquentielle.
	 * @param {Project} sourceProject Projet source à cloner pour chaque plage.
	 * @param {ReadonlyArray<{ startTime: number; endTime: number }>} ranges Plages à exporter dans l'ordre.
	 * @returns {Promise<void>} Promesse résolue après l'ajout de toutes les plages.
	 */
	static async queueVideoRanges(
		sourceProject: Project,
		ranges: ReadonlyArray<{ startTime: number; endTime: number }>
	): Promise<void> {
		const revision = sourceProject.clone();
		const options = captureVideoOptions();
		const requestedRanges = ranges.map(({ startTime, endTime }) => ({ startTime, endTime }));
		const videoExtension = revision.projectEditorState.export.exportWithoutBackground
			? revision.projectEditorState.export.transparentExportFormat === 'webm_vp9_alpha'
				? 'webm'
				: 'mov'
			: 'mp4';
		const exportFolder = await ExportService.getExportFolder();
		const reservedPaths = new Set<string>();

		for (const range of requestedRanges) {
			const project = revision.clone();
			project.projectEditorState.export.videoStartTime = range.startTime;
			project.projectEditorState.export.videoEndTime = range.endTime;
			const subtitleClips = project.content.timeline
				.getSubtitleTrack()
				.clips.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip);
			const baseFileName = project.detail.generateExportFileName(
				project.projectEditorState.export,
				subtitleClips,
				options.fileNameFormat
			);

			let collisionSuffix = 0;
			let fileName = '';
			let filePath = '';
			do {
				const suffix = collisionSuffix === 0 ? '' : `-${collisionSuffix}`;
				fileName = `${baseFileName}${suffix}.${videoExtension}`;
				filePath = await ExportService.constrainFilePathLength(await join(exportFolder, fileName));
				collisionSuffix += 1;
			} while (reservedPaths.has(filePath) || (await exists(filePath)));
			reservedPaths.add(filePath);

			await Exporter.queueProjectVideo(project, filePath, options);
		}
	}

	/**
	 * Ajoute un projet explicite à la queue vidéo existante sans modifier le projet courant.
	 * @param {Project} sourceProject Projet sauvegardé contenant ses propres réglages d'export.
	 * @param {string} finalFilePath Chemin final réservé sans écrasement.
	 * @param {ReturnType<typeof captureVideoOptions>} options Paramètres fixés lors de la demande.
	 * @returns {Promise<number>} Identifiant runtime visible dans l'Export Monitor.
	 */
	static async queueProjectVideo(
		sourceProject: Project,
		finalFilePath: string,
		options = captureVideoOptions()
	): Promise<number> {
		const project = sourceProject.clone();
		const exportLabel = project.detail.name;
		const exportId = Utilities.randomId();
		if (isAndroid) await Exporter.requestExportNotificationPermission();
		await prepareRandomBackgroundProject(project, options.randomBackgroundFolder);
		const exportSettings = project.projectEditorState.export;
		const [videoStartTime, videoEndTime] = resolveProjectVideoExportRange(
			exportSettings.videoStartTime,
			exportSettings.videoEndTime,
			project.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms
		);
		exportSettings.videoStartTime = videoStartTime;
		exportSettings.videoEndTime = videoEndTime;
		project.detail.id = exportId;
		await ExportQueue.enqueue(project, {
			finalFilePath,
			exportLabel,
			preferences: options.preferences,
			sourceProjectId: sourceProject.detail.id
		});
		return exportId;
	}
}
