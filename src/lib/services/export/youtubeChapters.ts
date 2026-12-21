import { timelineMsToSeconds } from '$lib/core/time';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Quran } from '$lib/classes/quran/Quran';
import type { Project } from '$lib/classes/project/Project';
import type { Edition } from '$lib/classes/translations/Edition';
import {
	type TimeRange,
	retainedRanges,
	promotionDuration,
	mapTimeToExportRanges
} from './exportRanges';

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
 * Génère le contenu des chapitres YouTube d'un projet explicite.
 * @param {Project} project Projet source.
 * @param {YouTubeChaptersChoice} choice Regroupement par sourate, verset, hizb, juz ou rubʿ.
 * @param {boolean} exportOnlyRecitation Force le retrait des silences et passages hors récitation.
 * @param {string | null} formatOverride Format imposé à la place du réglage du projet.
 * @param {boolean} intro Insère la carte d'introduction avant la première récitation.
 * @param {TimeRange[]} [intervals] Plages figées par le moniteur lors de l'export.
 * @returns {Promise<{ content: string; chapterCount: number; exportStart: number; exportEnd: number; durationMs:number }>} Contenu et métadonnées de l'export.
 */
export async function generateYouTubeChapters(
	project: Project,
	choice: YouTubeChaptersChoice,
	exportOnlyRecitation: boolean = false,
	formatOverride: string | null = null,
	intro = false,
	intervals?: TimeRange[]
): Promise<{
	content: string;
	chapterCount: number;
	exportStart: number;
	exportEnd: number;
	durationMs: number;
}> {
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

	const recitationRangeEnd = hasEndBound
		? exportEnd
		: subtitleTrack.clips.reduce((maxEnd, clip) => Math.max(maxEnd, clip.endTime), exportStart);
	const retained = intervals?.length
		? intervals
		: retainedRanges(
				project,
				exportStart,
				recitationRangeEnd,
				exportOnlyRecitation || exportSettings.exportOnlyRecitation
			);
	const offset =
		intro && (intervals?.length || !exportSettings.exportWithoutBackground)
			? promotionDuration(retained.reduce((sum, r) => sum + r.end - r.start, 0))
			: 0;
	const chapters: string[] = [];
	let lastChapterGroupKey: string | null = null;
	for (const clip of subtitlesClips) {
		if (!(clip instanceof SubtitleClip)) continue;
		if (!retained.some(({ start, end }) => clip.endTime > start && clip.startTime < end)) continue;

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
		const timeFormatted =
			chapters.length === 0
				? '0:00'
				: formatTimeForYouTube(offset + mapTimeToExportRanges(clip.startTime, retained));
		const values = await getYouTubeChapterFormatValues(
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
	return {
		content: fileContent,
		chapterCount: chapters.length,
		exportStart,
		exportEnd,
		durationMs: offset + retained.reduce((sum, r) => sum + r.end - r.start, 0)
	};
}

/**
 * Construit les valeurs disponibles pour une ligne de chapitres YouTube.
 *
 * @param {SubtitleClip} clip Clip source du chapitre.
 * @param {string} timestamp Timestamp YouTube deja normalise.
 * @param {Edition | null} translationEdition Edition de traduction selectionnee.
 * @param {Project} project Projet contenant les traductions.
 * @param {number} hizbNumber Numéro de hizb.
 * @param {number} juzNumber Numéro de juz.
 * @param {number} rubNumber Numéro de rubʿ.
 * @returns {Promise<YouTubeChapterFormatValues>} Valeurs de remplacement des placeholders.
 */
async function getYouTubeChapterFormatValues(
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
		? project.content.projectTranslation.getVerseTranslation(translationEdition, clip.getVerseKey())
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
 * Convertit le temps en millisecondes au format YouTube (MM:SS ou HH:MM:SS).
 * @param {number} timeMs Temps source.
 * @returns {string} Horodatage du chapitre.
 */
function formatTimeForYouTube(timeMs: number): string {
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

/** @param {string} text Chapitres éditables. @param {number} durationMs Durée de la sortie.
 * @returns {boolean} Repères absents, trop proches ou dans le désordre.
 */
export function chapterWarning(text: string, durationMs: number): boolean {
	const times = Array.from(text.matchAll(/(?:^|\s)(\d+(?::[0-5]\d){1,2})(?=\s|$)/gm), (match) =>
		match[1].split(':').reduce((n, value) => n * 60 + Number(value), 0)
	);
	return (
		times.length < 3 ||
		times[0] !== 0 ||
		times.some((t, i) => (times[i + 1] ?? durationMs / 1000) - t < 10)
	);
}
