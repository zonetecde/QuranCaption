import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { Duration } from '$lib/classes/timeline/Duration';
import {
	PredefinedSubtitleClip,
	SubtitleClip,
	AssetClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { TrackType } from '$lib/classes/enums';
import { Translation, VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { Quran } from '$lib/classes/quran/Quran';
import type { AssetTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';
import type { ProjectType } from '$lib/classes/project/projectType';
import { join, localDataDir } from '@tauri-apps/api/path';
import { exists, readDir, readTextFile } from '@tauri-apps/plugin-fs';
import toast from 'svelte-5-french-toast';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';

type V2TrackClip = {
	start: number;
	end: number;
	assetId: string;
	isMuted?: boolean;
	isSilence?: boolean;
	isCustomText?: boolean;
	surah: number;
	verse: number;
	firstWordIndexInVerse: number;
	lastWordIndexInVerse: number;
	text: string;
	translations: Record<string, string>;
};
type V2ProjectData = {
	name: string;
	createdAt: string;
	updatedAt: string;
	reciter: string;
	assets: Array<{ id: string; filePath: string }>;
	projectSettings: { addedTranslations: string[] };
	timeline: {
		audiosTracks: Array<{ clips: V2TrackClip[] }>;
		videosTracks: Array<{ clips: V2TrackClip[] }>;
		subtitlesTracks: Array<{ clips: V2TrackClip[] }>;
	};
};

const PROJECT_TYPE_MIGRATION_RULES: Array<{ projectType: ProjectType; keywords: string[] }> = [
	{
		projectType: 'Taraweeh',
		keywords: [
			'taraweeh',
			'tarawih',
			'taraweh',
			'taraweh',
			'taraouih',
			'tarawihh',
			'traweeh',
			'تراويح',
			'التراويح'
		]
	},
	{
		projectType: 'Prayer',
		keywords: [
			'prayer',
			'salat',
			'salah',
			'salatul',
			'qiyam',
			'qiyam al layl',
			'qiyamul layl',
			'qiyaam',
			'tahajjud',
			'maghreb',
			'isha',
			'fajr',
			'sobh',
			'witr',
			'قيام',
			'قيام الليل',
			'صلاة',
			'صلات',
			'تهجد',
			'وتر'
		]
	},
	{
		projectType: 'Studio',
		keywords: [
			'studio',
			'recording',
			'recorded',
			'record',
			'recitation',
			'juzz',
			'juz',
			'hizb',
			'surah',
			'sura',
			'studio session',
			'تسجيل',
			'استوديو',
			'تلاوة'
		]
	},
	{
		projectType: 'Rare recitation',
		keywords: ['rare', 'unknown', 'rare recitation', 'unknown recitation', 'نادر', 'مجهول']
	},
	{
		projectType: 'Old recordings',
		keywords: [
			'old',
			'young',
			'90s',
			'90 s',
			'mythic',
			'archive',
			'archival',
			'vintage',
			'ancien',
			'old recording',
			'old rec',
			'shabb',
			'شاب',
			'صغير',
			'قديم',
			'تسعينات'
		]
	}
];

function normalizeProjectTitleForMigration(value: string): string {
	return value
		.normalize('NFKD')
		.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[_-]+/g, ' ')
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function inferProjectTypeFromTitle(title: string): ProjectType {
	const normalizedTitle = normalizeProjectTitleForMigration(title);

	for (const rule of PROJECT_TYPE_MIGRATION_RULES) {
		if (
			rule.keywords.some((keyword) =>
				normalizedTitle.includes(normalizeProjectTitleForMigration(keyword))
			)
		) {
			return rule.projectType;
		}
	}

	return 'Others';
}

export default class MigrationService {
	/**
	 * Applies a first-pass classification to existing projects from their title only.
	 * Priority order:
	 * Taraweeh > Prayer > Studio > Rare recitation > Old recordings > Others
	 */
	static async organizeExistingProjectsIntoSubCategories() {
		const projectsToUpdate = globalState.userProjectsDetails.filter((project) => {
			const inferredProjectType = inferProjectTypeFromTitle(project.name);
			return project.projectType !== inferredProjectType;
		});

		for (const project of projectsToUpdate) {
			project.projectType = inferProjectTypeFromTitle(project.name);
			await ProjectService.saveDetail(project, false); // On ne met pas à jour le updatedAt pour pas remonter tous les projets dans "Recently Updated"
		}

		toast.success(get(LL).settings.projectsOrganized());
	}

	/**
	 * Vérifie si des données de Quran Caption 2 sont présentes
	 * @returns true si des données sont trouvées, sinon false
	 */
	static async hasQCV2Data(): Promise<boolean> {
		// Obtenir le chemin vers le dossier AppData\Local de l'utilisateur
		return (await this.getQCV2NumberOfFiles()) > 1; // Au moins 2 fichiers sont nécessaires (1 = juste le fichier projects.json)
	}

	static async getQCV2NumberOfFiles(): Promise<number> {
		const qc2LocalStoragePath = await MigrationService.getQCV2Dir();
		if (!qc2LocalStoragePath) return 0;

		const qc2FolderExists = await exists(qc2LocalStoragePath);

		if (qc2FolderExists) {
			const files = await readDir(qc2LocalStoragePath);
			return files.length;
		}

		return 0;
	}

	static async getQCV2Dir(): Promise<string | null> {
		const userLocalDataDir = await localDataDir();
		return await join(userLocalDataDir, 'Quran Caption', 'localStorage');
	}

	/**
	 * Import a single project from V2 with error handling
	 * @param qc2Dir The V2 data directory path
	 * @param fileName The project file name to import
	 */
	static async importSingleProjectFromV2(qc2Dir: string, fileName: string): Promise<void> {
		const fileContent = await readTextFile(await join(qc2Dir, fileName));
		const project = JSON.parse(JSON.parse(fileContent)) as V2ProjectData; // Double parse as V2 projects are stringified twice

		// Project Detail
		const projectName = project.name;
		const projectCreatedAt: Date = new Date(project.createdAt);
		const projectUpdatedAt: Date = new Date(project.updatedAt);
		const projectReciter = project.reciter;

		const projectDetail = new ProjectDetail(
			projectName,
			projectReciter,
			projectCreatedAt,
			projectUpdatedAt
		);

		const newIds: { [oldId: string]: number } = {};

		const projectContent = await ProjectContent.getDefaultProjectContent();

		// Assets
		const projectAssets: Asset[] = [];

		for (const asset of project.assets) {
			const newAsset = new Asset(asset.filePath);
			newIds[asset.id] = newAsset.id;
			projectAssets.push(newAsset);
		}

		projectContent.assets = projectAssets;

		// Timeline

		// Audio Track
		if (project.timeline.audiosTracks[0].clips.length > 0) {
			for (const clip of project.timeline.audiosTracks[0].clips) {
				if (clip.isMuted) continue; // Skip muted clips

				const assetClip = new AssetClip(clip.start, clip.end, newIds[clip.assetId]);

				(projectContent.timeline.getFirstTrack(TrackType.Audio) as AssetTrack)!.clips.push(
					assetClip
				);
			}
		}

		// Video Track
		if (project.timeline.videosTracks[0].clips.length > 0) {
			for (const clip of project.timeline.videosTracks[0].clips) {
				const asset = projectAssets.find((asset) => asset.id === newIds[clip.assetId]);

				if (!asset) continue;

				if (asset && asset.duration === undefined) {
					asset!.duration = new Duration(clip.end - clip.start);
				}

				const assetClip = new AssetClip(clip.start, clip.end, newIds[clip.assetId]);

				if (!clip.isMuted) {
					// Video track but not muted, add to audio track instead
					(projectContent.timeline.getFirstTrack(TrackType.Audio) as AssetTrack)!.clips.push(
						assetClip
					);
				} else {
					(projectContent.timeline.getFirstTrack(TrackType.Video) as AssetTrack)!.clips.push(
						assetClip
					);
				}
			}
		}

		// Translations
		const migratedEditions = await Promise.all(
			project.projectSettings.addedTranslations.map(async (s: string) => {
				for (const [_key, value] of Object.entries(translationCatalog.availableTranslations)) {
					for (const tr of value.translations) {
						if (
							tr.name ===
							s
								.replace('-la', '')
								.replace('fra-muhammadhamidul', 'fra-muhammadhameedu')
								.replace('deu-asfbubenheimand', 'deu-frankbubenheima')
						) {
							// Add styles for translations
							await projectContent.videoStyle.addStylesForEdition(tr);
							tr.showInTranslationsEditor = true;
							return tr;
						}
					}
				}

				return null;
			})
		);
		projectContent.projectTranslation.addedTranslationEditions = migratedEditions.filter(
			(edition): edition is NonNullable<typeof edition> => edition !== null
		);

		// Subtitles
		if (project.timeline.subtitlesTracks[0].clips.length > 0) {
			for (const clip of project.timeline.subtitlesTracks[0].clips) {
				if ((clip.surah === -1 || clip.verse === -1) && !clip.isSilence && !clip.isCustomText) {
					const translations: { [key: string]: Translation } = {};

					// predefined subtitle clip
					const sub = new PredefinedSubtitleClip(
						clip.start,
						clip.end,
						clip.text.includes('بِسْمِ') ? 'Basmala' : "Isti'adha"
					);

					for (const [key, value] of Object.entries(clip.translations)) {
						translations[
							key
								.replace('-la', '')
								.replace('fra-muhammadhamidul', 'fra-muhammadhameedu')
								.replace('deu-asfbubenheimand', 'deu-frankbubenheima')
						] = new Translation(value as string, 'reviewed');
					}

					sub.translations = translations;

					projectContent.timeline.getFirstTrack(TrackType.Subtitle)!.clips.push(sub);
				} else if (!clip.isSilence && !clip.isCustomText) {
					const verse = (await Quran.getSurah(clip.surah)).verses[clip.verse - 1];

					const subtitlesProperties = await (
						projectContent.timeline.getFirstTrack(TrackType.Subtitle) as SubtitleTrack
					).getSubtitlesProperties(
						verse,
						clip.firstWordIndexInVerse,
						clip.lastWordIndexInVerse,
						clip.surah
					);

					// subtitle clip
					const sub = new SubtitleClip(
						clip.start,
						clip.end,
						clip.surah,
						clip.verse,
						clip.firstWordIndexInVerse,
						clip.lastWordIndexInVerse,
						verse.getArabicTextBetweenTwoIndexes(
							clip.firstWordIndexInVerse,
							clip.lastWordIndexInVerse
						),
						verse.getWordByWordTranslationBetweenTwoIndexes(
							clip.firstWordIndexInVerse,
							clip.lastWordIndexInVerse
						),
						subtitlesProperties.isFullVerse,
						subtitlesProperties.isLastWordsOfVerse,
						subtitlesProperties.translations
					);

					const translations: { [key: string]: Translation } = {};

					for (const [key, value] of Object.entries(clip.translations)) {
						const tr = new VerseTranslation(value as string, 'reviewed');
						translations[formatTranslationName(key)] = tr;
						(translations[formatTranslationName(key)] as VerseTranslation).isBruteForce = true;

						// Télécharge la traduction en ligne
						const edition = projectContent.projectTranslation.addedTranslationEditions.find(
							(edition) => edition.name === formatTranslationName(key)
						);

						// si !edition, c'est que c'est une traduction ajouté par l'utilisateur, puis supprimer
						if (edition) {
							const translation = await projectContent.projectTranslation.downloadVerseTranslation(
								edition,
								clip.surah,
								clip.verse
							);

							// Ajoute la traduction a l'objet translations
							if (
								!projectContent.projectTranslation.versesTranslations[formatTranslationName(key)]
							) {
								projectContent.projectTranslation.versesTranslations[formatTranslationName(key)] =
									{};
							}

							projectContent.projectTranslation.versesTranslations[formatTranslationName(key)][
								clip.surah + ':' + clip.verse
							] = translation;
						}
					}

					sub.translations = translations;

					projectContent.timeline.getFirstTrack(TrackType.Subtitle)!.clips.push(sub);
				}
			}
		}

		const newProject = new Project(projectDetail, projectContent);

		projectDetail.updateVideoDetailAttributes(projectContent.timeline);
		for (const edition of projectContent.projectTranslation.addedTranslationEditions) {
			projectContent.projectTranslation.updateProjectPercentage(newProject, edition);
		}

		await ProjectService.saveAndIndex(newProject, false);
	}
}
function formatTranslationName(key: string) {
	return key
		.replace('-la', '')
		.replace('fra-muhammadhamidul', 'fra-muhammadhameedu')
		.replace('deu-asfbubenheimand', 'deu-frankbubenheima');
}
