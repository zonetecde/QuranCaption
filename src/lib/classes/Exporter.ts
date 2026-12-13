import QPCFontProvider from '$lib/services/FontProvider';
import type { SubtitleExportSettings } from './Settings.svelte';
import { getProjectSubtitleClips } from '$lib/editor/translationEdits';
import {
	relativeSeconds,
	timelineMsToSeconds,
	timelineSecondsToMs,
	toMs,
	wordTimeMs
} from '$lib/core/time';
import { SpeechClip, isTimedSubtitle } from './SpeechClip.svelte';
import {
	formatTranscriptReferencesForExport,
	validateTranscriptQuranReferences
} from '$lib/services/TranscriptReferenceService';
import {
	getTranscriptReferenceRenderParts,
	translatedParts
} from '$lib/render/transcriptReferences';
import { renderTrack } from '$lib/core/tracks';
import { isPermissionGranted, requestPermission } from '@tauri-apps/plugin-notification';
import { isAndroid } from '$lib/platform/capabilities';
import { invoke } from '@tauri-apps/api/core';
import { globalState } from '$lib/runes/main.svelte';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { getCurrentWindow, type BackgroundThrottlingPolicy } from '@tauri-apps/api/window';
import { AssetClip, PredefinedSubtitleClip, SubtitleClip } from './Clip.svelte';
import SubtitleFileContentGenerator from './misc/SubtitleFileContentGenerator';
import { Quran } from './Quran';
import { Utilities } from './misc/Utilities';
import ExportService from '$lib/services/ExportService';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { join } from '@tauri-apps/api/path';
import { exists, remove, readDir, type DirEntry } from '@tauri-apps/plugin-fs';
import { AnalyticsService } from '$lib/services/AnalyticsService';
import ExportFileService from '$lib/services/ExportFileService';
import RiwayahProvider, { isNonHafsRiwayah } from '$lib/services/RiwayahProvider';
import MinimalQuranProvider from '$lib/services/MinimalQuranProvider';
import IndopakQuranProvider from '$lib/services/IndopakQuranProvider';
import Exportation, { ExportKind, ExportState } from './Exportation.svelte';
import type { Project } from './Project';
import { encodeProject } from '$lib/editor/projectFile';
import { SpeechTranslation, VerseTranslation } from './Translation.svelte';
import { ProjectService } from '$lib/services/ProjectService';
import ModalManager from '$lib/components/modals/ModalManager';
import { BatchService } from '$lib/services/batch/BatchService';
import {
	getRecitationRangesForExport,
	mapTimeToExportRanges
} from '$lib/services/OverlayBlurSegmentation';

import type { Edition } from './Edition';
import { AssetType, SourceType, TrackType } from './enums';

export const DEFAULT_YTB_CHAPTERS_FORMAT = '<timestamp> Surah <surah-number>, Verse <verse-number>';

export type YouTubeChaptersChoice =
	| 'Each Surah'
	| 'Each Verse'
	| 'Each Hizb'
	| 'Each Juz'
	| 'Each Rub';

type QuranDivisionChoice = 'Each Hizb' | 'Each Juz' | 'Each Rub';
type QuranDivisionMetadata = Record<
	string,
	{
		verse_mapping: Record<string, string>;
	}
>;

const quranDivisionMapPromises: Partial<Record<QuranDivisionChoice, Promise<Map<string, number>>>> =
	{};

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
	if (renderTrack(timeline.tracks, TrackType.Video).clips.length) return;
	const videoTrack = timeline.getTrack(TrackType.Video, options.videoTrackId);
	const audioDurationMs = renderTrack(timeline.tracks, TrackType.Audio).getDuration().ms;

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
 * Charge les plages de versets d'une division coranique et les indexe par référence de verset.
 * @param {QuranDivisionChoice} choice Type de division à charger.
 * @returns {Promise<Map<string, number>>} Correspondance `surah:verse` vers numéro de division.
 */
async function getQuranDivisionMap(choice: QuranDivisionChoice): Promise<Map<string, number>> {
	const cached = quranDivisionMapPromises[choice];
	if (cached) return cached;

	const path =
		choice === 'Each Hizb'
			? '/quran-metadata/quran-metadata-hizb.json'
			: choice === 'Each Juz'
				? '/quran-metadata/quran-metadata-juz.json'
				: '/quran-metadata/quran-metadata-rub.json';
	const promise = fetch(path)
		.then(async (response) => {
			if (!response.ok)
				throw new Error(`Unable to load Quran division metadata: ${response.status}`);
			return (await response.json()) as QuranDivisionMetadata;
		})
		.then((metadata) => {
			const map = new Map<string, number>();
			for (const [divisionKey, division] of Object.entries(metadata)) {
				const divisionNumber = Number(divisionKey);
				for (const [surahKey, range] of Object.entries(division.verse_mapping)) {
					const [start, end = start] = range.split('-').map(Number);
					for (let verse = start; verse <= end; verse++) {
						map.set(`${surahKey}:${verse}`, divisionNumber);
					}
				}
			}
			return map;
		});
	quranDivisionMapPromises[choice] = promise;
	return promise;
}

export type YouTubeChapterFormatValues = {
	timestamp: string;
	surahNumber: number;
	surahTranslation: string;
	surahTransliteration: string;
	verseArabic: string;
	verseNumber: number;
	verseTranslation: string;
	hizbNumber?: number;
	juzNumber?: number;
	rubNumber?: number;
};

/**
 * Remplace les placeholders connus dans une ligne de chapitres YouTube.
 *
 * @param {string} format Format personnalise saisi par l'utilisateur.
 * @param {YouTubeChapterFormatValues} values Valeurs disponibles pour le chapitre.
 * @returns {string} Ligne formatee avec les placeholders remplaces.
 */
export function formatYouTubeChapterLine(
	format: string,
	values: YouTubeChapterFormatValues
): string {
	return format
		.replaceAll('<timestamp>', values.timestamp)
		.replaceAll('<surah-number>', values.surahNumber.toString())
		.replaceAll('<surah-translation>', values.surahTranslation)
		.replaceAll('<surah-transliteration>', values.surahTransliteration)
		.replaceAll('<verse-arabic>', values.verseArabic)
		.replaceAll('<verse-number>', values.verseNumber.toString())
		.replaceAll('<verse-translation>', values.verseTranslation)
		.replaceAll('<hizb-number>', values.hizbNumber?.toString() ?? '')
		.replaceAll('<juz-number>', values.juzNumber?.toString() ?? '')
		.replaceAll('<rub-number>', values.rubNumber?.toString() ?? '');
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

	private static queueIntervalId: number | null = null;
	private static isQueueTickRunning = false;
	private static isExportListenerSetup = false;
	private static readonly QUEUE_POLL_INTERVAL_MS = 750;
	/** Lance la file de composition partagée par les exports unitaires et par lots. @returns {void} */
	private static ensureBackgroundWorkersStarted() {
		if (!Exporter.isExportListenerSetup) {
			ExportService.setupListener();
			Exporter.isExportListenerSetup = true;
		}

		if (Exporter.queueIntervalId !== null) return;
		Exporter.queueIntervalId = window.setInterval(() => {
			void Exporter.processExportQueue();
		}, Exporter.QUEUE_POLL_INTERVAL_MS);
	}

	/**
	 * Checks if there is an active video export.
	 * @returns {boolean}
	 */
	private static hasActiveVideoExport(): boolean {
		if (isAndroid && globalState.uiState.activeExportId) return true;
		return globalState.exportations.some((exp) => {
			if (exp.exportKind !== ExportKind.Video) return false;
			return (
				exp.currentState === ExportState.CapturingFrames ||
				exp.currentState === ExportState.Initializing ||
				exp.currentState === ExportState.ProcessingBackground ||
				exp.currentState === ExportState.AddingSubtitles ||
				exp.currentState === ExportState.CreatingVideo ||
				exp.currentState === ExportState.MergingFiles ||
				exp.currentState === ExportState.Recording ||
				exp.currentState === ExportState.AddingAudio
			);
		});
	}

	/**
	 * Get the next pending video export.
	 * @returns {Exportation | undefined}
	 */
	private static getNextPendingVideoExport(): Exportation | undefined {
		return globalState.exportations
			.filter(
				(exp) =>
					exp.exportKind === ExportKind.Video && exp.currentState === ExportState.WaitingForRecord
			)
			.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0];
	}

	// Queue rule: only one active video export at a time (FIFO for pending exports).
	private static async processExportQueue() {
		if (Exporter.isQueueTickRunning) return;
		Exporter.isQueueTickRunning = true;
		let nextExport: Exportation | undefined;

		try {
			if (Exporter.hasActiveVideoExport()) return;

			nextExport = Exporter.getNextPendingVideoExport();
			if (!nextExport) return;

			nextExport.currentState = ExportState.Initializing;
			nextExport.percentageProgress = 0;
			nextExport.currentTreatedTime = 0;
			nextExport.capturedFrames = 0;
			nextExport.totalCaptureFrames = null;
			await ExportService.saveExports();

			if (nextExport.currentState === ExportState.Initializing)
				await Exporter.openExportWindow(nextExport.exportId.toString());
		} catch (error) {
			console.error('Unable to start next pending export:', error);
			if (nextExport && nextExport.currentState === ExportState.Initializing) {
				nextExport.currentState = ExportState.Error;
				nextExport.percentageProgress = 100;
				nextExport.errorLog = String(error);
				nextExport.trackAnalyticsTerminal(ExportState.Error, {
					failureStage: ExportState.Initializing
				});
				await ExportService.saveExports();
			}
		} finally {
			Exporter.isQueueTickRunning = false;
		}
	}

	private static async openExportWindow(exportId: string, mode?: 'images') {
		if (isAndroid) {
			globalState.uiState.activeExportId = exportId;
			return;
		}
		const w = new WebviewWindow(exportId, {
			visible: false,
			focus: false,
			skipTaskbar: true,
			backgroundThrottling: 'disabled' as BackgroundThrottlingPolicy,
			alwaysOnTop: false,
			alwaysOnBottom: true,
			title: 'QC - ' + exportId,
			url:
				'/exporter?' +
				new URLSearchParams({
					owner: getCurrentWindow().label,
					id: exportId,
					...(mode ? { mode } : {})
				}) // Met en paramètre l'ID de l'export pour que l'exportateur puisse le récupérer
		});

		w.once('tauri://error', async (e) => {
			const item = ExportService.findExportById(Number(exportId));
			if (item) {
				item.currentState = ExportState.Error;
				item.errorLog = String(e.payload);
				await ExportService.saveExports();
			}
		});
	}

	/**
	 * Exporte le projet sous forme de sous-titres
	 */
	static async exportSubtitles(source: Project, options: SubtitleExportSettings) {
		const { fileName, fileContent, settings, count } = await Exporter.generateSubtitles(
			source,
			options
		);
		await ExportFileService.saveTextFile(fileName, fileContent, 'Subtitles');
		AnalyticsService.trackSubtitlesExport(
			settings.format,
			settings.includedTargets,
			settings.exportVerseNumbers,
			count
		);
	}

	/**
	 * Prépare une révision SRT ou VTT sans ouvrir de dialogue ni enregistrer un export.
	 * @param {Project} source Projet à exporter.
	 * @param {SubtitleExportSettings} options Format et langues demandées.
	 * @returns {Promise<object>} Contenu et nom proposé, avec les paramètres effectivement utilisés.
	 */
	static async generateSubtitles(source: Project, options: SubtitleExportSettings) {
		const project = source.clone();
		const { videoStyle, timeline, projectTranslation } = project.content;
		const clips = timeline.getSubtitleTrack().clips;
		const es = { ...options };
		const projectTargets = new Set([
			'arabic',
			...projectTranslation.addedTranslationEditions.map((edition) => edition.name)
		]);

		const settings = {
			format: es.subtitleFormat,
			includedTargets: Object.entries(es.includedTarget)
				.filter(([target, included]) => included && projectTargets.has(target))
				.map(([target]) => target),
			exportVerseNumbers: { ...es.exportVerseNumbers }
		};

		await projectTranslation.prepareSpeechReferences(
			project,
			projectTranslation.addedTranslationEditions.filter((edition) =>
				settings.includedTargets.includes(edition.name)
			)
		);
		if (settings.includedTargets.includes('arabic') && es.arabicTextFormat !== 'Plain')
			await QPCFontProvider.loadLayout(es.arabicTextFormat === 'V1' ? '1' : '2');
		const mushafStyle = videoStyle.getStylesOfTarget('arabic').findStyle('mushaf-style')?.value;
		const arabicStyles = videoStyle.getStylesOfTarget('arabic');
		const riwayat = new Set([
			arabicStyles.findStyle('riwayah')?.value,
			...Object.values(arabicStyles.overrides).map((override) => override.riwayah)
		]);
		await Promise.all(
			[...riwayat].filter(isNonHafsRiwayah).map((value) => RiwayahProvider.prefetch(value))
		);
		if (project.kind === 'recitation' && settings.includedTargets.includes('arabic')) {
			if (mushafStyle === 'Minimal Quran') await MinimalQuranProvider.prefetch();
			if (mushafStyle === 'Indopak') {
				await IndopakQuranProvider.prefetch(
					clips
						.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip)
						.map((clip) => clip.surah)
				);
			}
		}

		const subtitles: {
			startTimeMs: number;
			endTimeMs: number;
			text: string;
		}[] = [];

		// Seule la copie exportée reçoit les réglages SRT/VTT.
		if (project.kind === 'recitation' && settings.includedTargets.includes('arabic')) {
			const fontStyle = arabicStyles.findStyle('font-family')!;
			const exportFontFamily =
				es.arabicTextFormat === 'Plain' &&
				(fontStyle.value === 'QPC1' || fontStyle.value === 'QPC2')
					? 'Hafs'
					: es.arabicTextFormat === 'Plain'
						? (fontStyle.value as string)
						: `QPC${es.arabicTextFormat[1]}`;
			fontStyle.value = exportFontFamily;
			const showVerseStyle = arabicStyles.findStyle('show-verse-number');
			if (showVerseStyle) showVerseStyle.value = Boolean(settings.exportVerseNumbers.arabic);
		}

		for (const subtitle of clips) {
			// Skip les clips silencieux ou sans texte
			if (!(isTimedSubtitle(subtitle) || subtitle instanceof PredefinedSubtitleClip)) continue;

			const startTime = subtitle.startTime;
			const endTime = subtitle.endTime;

			let text = '';

			for (const target of settings.includedTargets) {
				if (target === 'arabic') {
					text +=
						subtitle instanceof SpeechClip
							? await formatTranscriptReferencesForExport(
									subtitle.parts,
									es.arabicTextFormat,
									Boolean(settings.exportVerseNumbers.arabic),
									Boolean(es.exportArabicAyahParentheses)
								)
							: subtitle.getText(startTime, arabicStyles, 0);
				} else {
					const translation = subtitle.getTranslation(target);
					if (subtitle instanceof SpeechClip && translation instanceof SpeechTranslation) {
						const language = projectTranslation.addedTranslationEditions.find(
							(entry) => entry.name === target
						)!;
						text += projectTranslation.resolveStructuredTranslationText(
							language,
							subtitle,
							translation,
							false,
							{
								numbers: Boolean(settings.exportVerseNumbers[target]),
								brackets: Boolean(es.exportArabicAyahParentheses)
							}
						);
					} else if (subtitle instanceof SubtitleClip && translation instanceof VerseTranslation) {
						const {
							prefix,
							text: translated,
							suffix
						} = translation.getFormattedTextParts(
							target,
							subtitle,
							startTime,
							videoStyle,
							0,
							Boolean(settings.exportVerseNumbers[target])
						);
						text += prefix + translated + suffix;
					} else if (translation && 'getText' in translation) text += translation.getText();
				}

				text += '\n';
			}

			subtitles.push({
				startTimeMs: startTime,
				endTimeMs: endTime,
				text: text.trim()
			});
		}

		const fileContent = SubtitleFileContentGenerator.generateSubtitleFile(
			subtitles,
			settings.format
		);

		const projectName = ExportFileService.getProjectNameForFile(project);
		const extension = settings.format.toLowerCase();
		const customFileName = es.customFileName.trim().replace(/[/\\:*?"<>|]/g, '_');
		const fileName = customFileName
			? `${customFileName}.${extension}`
			: `qurancaption_subtitles_${projectName}.${extension}`;
		return { fileName, fileContent, settings, count: subtitles.length };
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
	 * Génère le JSON des sous-titres édités d'un projet, avec les identités des portions de parole.
	 * @param {Project} projectData Projet dont les sous-titres doivent être sérialisés.
	 * @returns {{ content: string; segmentCount: number }} JSON généré et nombre de segments.
	 */
	static generateSubtitlesJson(projectData: Project): { content: string; segmentCount: number } {
		const segments = projectData.content.timeline
			.getSubtitleTrack()
			.clips.filter(isTimedSubtitle)
			.map((clip, index) => {
				const verse = clip instanceof SubtitleClip ? clip : null;
				const alignmentBaseTimeS =
					clip.alignmentMetadata?.timeFrom ?? timelineMsToSeconds(clip.startTime);
				const speech =
					clip instanceof SpeechClip
						? getTranscriptReferenceRenderParts(clip.parts, 'Uthmani', 'Hafs', false)
						: null;
				const arabicWords = speech
					? speech.flatMap((part) => part.words ?? part.text.trim().split(/\s+/).filter(Boolean))
					: clip.text.trim().split(/\s+/).filter(Boolean);
				const wordCount = verse
					? Math.max(0, verse.endWordIndex - verse.startWordIndex + 1)
					: clip.alignmentMetadata?.words.length || arabicWords.length;
				const fallbackWords = Array.from({ length: wordCount }, (_, wordIndex) => ({
					location: verse
						? `${verse.surah}:${verse.verse}:${verse.startWordIndex + wordIndex + 1}`
						: undefined,
					word: arabicWords[wordIndex] ?? null,
					translation: verse?.wbwTranslation[wordIndex] ?? null,
					relativeStartMs: null,
					relativeEndMs: null,
					startTimeMs: null,
					endTimeMs: null
				}));

				return {
					index,
					id: clip.id,
					startTimeMs: clip.startTime,
					endTimeMs: clip.endTime,
					durationMs: clip.duration,
					surah: verse?.surah,
					verse: verse?.verse,
					verseKey: verse?.getVerseKey(),
					startWordIndex: verse?.startWordIndex,
					endWordIndex: verse?.endWordIndex,
					wordCount,
					...(clip instanceof SpeechClip ? { parts: clip.parts } : {}),
					arabicText: clip.text,
					displayText: !verse
						? (speech?.map((part) => part.text).join('') ?? clip.text)
						: verse.getText(
								clip.startTime,
								projectData.content.videoStyle?.getStylesOfTarget('arabic'),
								0
							),
					isFullVerse: verse?.isFullVerse,
					isLastWordsOfVerse: verse?.isLastWordsOfVerse,
					confidence: clip.confidence,
					review: {
						hasBeenVerified: clip.hasBeenVerified,
						needsReview: clip.needsReview,
						needsCoverageReview: clip.needsCoverageReview,
						needsLongReview: clip.needsLongReview,
						needsWbwTimestampReview: clip.needsWbwTimestampReview
					},
					alignment: clip.alignmentMetadata
						? {
								source: clip.alignmentMetadata.source,
								segment: clip.alignmentMetadata.segment,
								refFrom: clip.alignmentMetadata.refFrom,
								refTo: clip.alignmentMetadata.refTo,
								matchedText: clip.alignmentMetadata.matchedText,
								specialType: clip.alignmentMetadata.specialType ?? null,
								timeFromMs: timelineSecondsToMs(clip.alignmentMetadata.timeFrom),
								timeToMs: timelineSecondsToMs(clip.alignmentMetadata.timeTo)
							}
						: null,
					words:
						clip.alignmentMetadata?.words.map((word, wordIndex) => ({
							location: word.location,
							word: word.word ?? arabicWords[wordIndex] ?? null,
							translation: verse?.wbwTranslation[wordIndex] ?? null,
							relativeStartMs: toMs(relativeSeconds(word.start)),
							relativeEndMs: toMs(relativeSeconds(word.end)),
							startTimeMs: wordTimeMs(alignmentBaseTimeS, word.start),
							endTimeMs: wordTimeMs(alignmentBaseTimeS, word.end)
						})) ?? fallbackWords,
					translations: Object.fromEntries(
						Object.entries(clip.translations).map(([editionName, translation]) => {
							if (clip instanceof SpeechClip && translation instanceof SpeechTranslation) {
								const rendered = translatedParts(
									projectData.content.projectTranslation,
									clip,
									editionName,
									translation
								);
								return [
									editionName,
									{
										text: rendered.map((part) => part.text).join(''),
										type: translation.type,
										status: translation.status,
										parts: translation.parts
									}
								];
							}
							const translationData = translation && 'text' in translation ? translation : null;

							return [
								editionName,
								{
									text: translationData ? translationData.text : String(translation ?? ''),
									status: translationData?.status ?? null,
									type: translationData?.type ?? null,
									startWordIndex:
										translationData && 'startWordIndex' in translationData
											? translationData.startWordIndex
											: null,
									endWordIndex:
										translationData && 'endWordIndex' in translationData
											? translationData.endWordIndex
											: null,
									isBruteForce:
										translationData && 'isBruteForce' in translationData
											? translationData.isBruteForce
											: null,
									inlineStyleRuns:
										translationData && 'inlineStyleRuns' in translationData
											? translationData.inlineStyleRuns
											: []
								}
							];
						})
					)
				};
			});

		return {
			content: JSON.stringify(
				{
					project: {
						id: projectData.detail.id,
						name: projectData.detail.name,
						...(projectData.kind === 'speech'
							? {
									kind: projectData.kind,
									speaker: projectData.detail.speaker,
									audioLanguage: projectData.detail.audioLanguage
								}
							: { reciter: projectData.detail.reciter })
					},
					exportedAt: new Date().toISOString(),
					segmentCount: segments.length,
					segments
				},
				null,
				2
			),
			segmentCount: segments.length
		};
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
			const { content } = this.generateSubtitlesJson(projectData);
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
	 * Génère le contenu des chapitres YouTube d'un projet explicite.
	 * @param {Project} project Projet source.
	 * @param {YouTubeChaptersChoice} choice Regroupement par sourate, verset, hizb, juz ou rubʿ.
	 * @param {boolean} exportOnlyRecitation Force le retrait des silences et passages hors récitation.
	 * @param {string | null} formatOverride Format imposé à la place du réglage du projet.
	 * @returns {Promise<{ content: string; chapterCount: number; exportStart: number; exportEnd: number }>} Contenu et métadonnées de l'export.
	 */
	static async generateYouTubeChapters(
		project: Project,
		choice: YouTubeChaptersChoice,
		exportOnlyRecitation: boolean = false,
		formatOverride: string | null = null
	): Promise<{ content: string; chapterCount: number; exportStart: number; exportEnd: number }> {
		const exportSettings = project.projectEditorState.export;
		const subtitleTrack = project.content.timeline.getSubtitleTrack();
		const subtitlesClips = subtitleTrack.clips.filter(
			(clip): clip is SubtitleClip => clip instanceof SubtitleClip
		);
		const exportStart = exportSettings.videoStartTime || 0;
		const exportEnd = exportSettings.videoEndTime || 0;
		const hasEndBound = exportEnd > exportStart;
		const format =
			formatOverride?.trim() ||
			exportSettings.ytbChaptersFormat?.trim() ||
			DEFAULT_YTB_CHAPTERS_FORMAT;
		const translationEdition =
			project.content.projectTranslation.addedTranslationEditions.find(
				(edition) => edition.name === exportSettings.ytbChaptersTranslationEditionName
			) ?? null;
		let [hizbMap, juzMap, rubMap] = [
			new Map<string, number>(),
			new Map<string, number>(),
			new Map<string, number>()
		];
		try {
			[hizbMap, juzMap, rubMap] = await Promise.all([
				getQuranDivisionMap('Each Hizb'),
				getQuranDivisionMap('Each Juz'),
				getQuranDivisionMap('Each Rub')
			]);
		} catch (error) {
			console.error('Unable to load Quran division metadata:', error);
		}

		/**
		 * Indique si un clip chevauche la plage d'export enregistrée.
		 * @param {SubtitleClip} clip Clip à vérifier.
		 * @returns {boolean} Vrai lorsque le clip appartient à la plage.
		 */
		const clipWithinExportRange = (clip: SubtitleClip): boolean => {
			if (clip.endTime <= exportStart) return false;
			if (hasEndBound && clip.startTime >= exportEnd) return false;
			return true;
		};
		const recitationRangeEnd = hasEndBound
			? exportEnd
			: subtitleTrack.clips.reduce((maxEnd, clip) => Math.max(maxEnd, clip.endTime), exportStart);
		const recitationRanges =
			exportOnlyRecitation || exportSettings.exportOnlyRecitation
				? getRecitationRangesForExport(
						subtitleTrack.clips,
						exportStart,
						recitationRangeEnd,
						exportSettings.recitationMinimumSilenceMs ?? 3000,
						exportSettings.recitationCutMarginMs ?? 350
					)
				: null;

		/**
		 * Convertit un temps source vers le temps effectif des chapitres.
		 * @param {number} timeMs Temps source en millisecondes.
		 * @returns {string} Timestamp au format YouTube.
		 */
		const getTimeFormatted = (timeMs: number): string =>
			Exporter.formatTimeForYouTube(
				recitationRanges
					? mapTimeToExportRanges(timeMs, recitationRanges)
					: Math.max(0, timeMs - exportStart)
			);

		const chapters: string[] = [];
		let lastChapterGroupKey: string | null = null;

		for (const clip of subtitlesClips) {
			if (!(clip instanceof SubtitleClip)) continue;
			if (!clipWithinExportRange(clip)) continue;

			const verseKey = `${clip.surah}:${clip.verse}`;
			const divisionNumber =
				choice === 'Each Hizb'
					? hizbMap.get(verseKey)
					: choice === 'Each Juz'
						? juzMap.get(verseKey)
						: choice === 'Each Rub'
							? rubMap.get(verseKey)
							: undefined;
			const chapterGroupKey =
				choice === 'Each Surah'
					? `surah:${clip.surah}`
					: choice === 'Each Verse'
						? `verse:${clip.surah}:${clip.verse}`
						: divisionNumber !== undefined
							? `${choice}:${divisionNumber}`
							: `verse:${clip.surah}:${clip.verse}`;

			if (chapterGroupKey === lastChapterGroupKey) continue;
			lastChapterGroupKey = chapterGroupKey;
			const timeFormatted = chapters.length === 0 ? '0:00' : getTimeFormatted(clip.startTime);
			const values = await Exporter.getYouTubeChapterFormatValues(
				clip,
				timeFormatted,
				translationEdition,
				project,
				hizbMap.get(verseKey) ?? 0,
				juzMap.get(verseKey) ?? 0,
				rubMap.get(verseKey) ?? 0
			);
			chapters.push(formatYouTubeChapterLine(format, values));
		}

		// Génère le contenu du fichier
		let fileContent = 'YouTube Chapters:\n\n';
		for (const chapter of chapters) {
			fileContent += `${chapter}\n`;
		}
		return { content: fileContent, chapterCount: chapters.length, exportStart, exportEnd };
	}

	/**
	 * Exporte les chapitres YouTube du projet courant.
	 * @returns {Promise<void>} Promesse résolue après l'écriture du fichier.
	 */
	static async exportYtbChapters(source: Project): Promise<void> {
		const project = source.clone();
		const state = project.projectEditorState.export;
		const choice = state.ytbChaptersChoice;
		const result = await Exporter.generateYouTubeChapters(
			project,
			choice,
			state.exportOnlyRecitation
		);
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
	 * Construit les valeurs disponibles pour une ligne de chapitres YouTube.
	 *
	 * @param {SubtitleClip} clip Clip source du chapitre.
	 * @param {string} timestamp Timestamp YouTube deja normalise.
	 * @param {Edition | null} translationEdition Edition de traduction selectionnee.
	 * @param {Project} project Projet contenant les traductions.
	 * @returns {Promise<YouTubeChapterFormatValues>} Valeurs de remplacement des placeholders.
	 */
	private static async getYouTubeChapterFormatValues(
		clip: SubtitleClip,
		timestamp: string,
		translationEdition: Edition | null,
		project: Project,
		hizbNumber: number,
		juzNumber: number,
		rubNumber: number
	): Promise<YouTubeChapterFormatValues> {
		const surah = Quran.surahs[clip.surah - 1];
		let verseArabic = clip.text;
		try {
			const verse = await Quran.getVerse(clip.surah, clip.verse);
			verseArabic = verse
				? verse.getArabicTextBetweenTwoIndexes(0, verse.words.length - 1)
				: clip.text;
		} catch (error) {
			console.error('Unable to load full verse text for YouTube chapters:', error);
		}
		const verseTranslation = translationEdition
			? project.content.projectTranslation.getVerseTranslation(
					translationEdition,
					clip.getVerseKey()
				)
			: '';

		return {
			timestamp,
			surahNumber: clip.surah,
			surahTranslation: surah?.translation ?? '',
			surahTransliteration: surah?.name ?? '',
			verseArabic,
			verseNumber: clip.verse,
			verseTranslation,
			hizbNumber,
			juzNumber,
			rubNumber
		};
	}

	/**
	 * Convertit le temps en millisecondes au format YouTube (MM:SS ou HH:MM:SS)
	 */
	private static formatTimeForYouTube(timeMs: number): string {
		const totalSeconds = Math.floor(timelineMsToSeconds(timeMs));
		const hours = Math.floor(totalSeconds / 3600);
		const minutes = Math.floor((totalSeconds % 3600) / 60);
		const seconds = totalSeconds % 60;

		if (hours > 0) {
			return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
		} else {
			return `${minutes}:${seconds.toString().padStart(2, '0')}`;
		}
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
		await ExportService.saveProject(project);
		await ExportService.addExport(project, {
			finalFilePath: folderPath,
			exportKind: ExportKind.Image,
			exportLabel: (
				get(LL).export as unknown as { imageExportOption: () => string }
			).imageExportOption(),
			preferences,
			sourceProjectId: sourceProject.detail.id
		});
		globalState.uiState.showExportMonitor = true;
		Exporter.ensureBackgroundWorkersStarted();
		await Exporter.openExportWindow(exportId, 'images');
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

		// Créer le fichier du projet dans le dossier Export afin que l'Exporter le récupère
		await ExportService.saveProject(project);

		// Ajoute à la liste des exports en cours
		await ExportService.addExport(project, {
			finalFilePath: exportFilePath,
			allowOverwrite,
			preferences: options.preferences,
			sourceProjectId: sourceProject.detail.id
		});

		// Ouvre le popup de monitor d'export
		globalState.uiState.showExportMonitor = true;

		// Set-up l'écouteur d'évènement pour suivre
		// le progrès des projets en cours d'exportation
		Exporter.ensureBackgroundWorkersStarted();

		await Exporter.processExportQueue();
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
			renderTrack(project.content.timeline.tracks, TrackType.Audio).getDuration().ms
		);
		exportSettings.videoStartTime = videoStartTime;
		exportSettings.videoEndTime = videoEndTime;
		project.detail.id = exportId;
		await ExportService.saveProject(project);
		await ExportService.addExport(project, {
			finalFilePath,
			exportLabel,
			preferences: options.preferences,
			sourceProjectId: sourceProject.detail.id
		});
		globalState.uiState.showExportMonitor = true;
		Exporter.ensureBackgroundWorkersStarted();
		await Exporter.processExportQueue();
		return exportId;
	}
}
