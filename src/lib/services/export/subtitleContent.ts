import QPCFontProvider from '$lib/services/styles/FontProvider';
import type { SubtitleExportSettings } from '$lib/classes/settings/Settings.svelte';
import { wordIndexInVerse } from '$lib/core/quran';
import {
	relativeSeconds,
	timelineMsToSeconds,
	timelineSecondsToMs,
	toMs,
	wordTimeMs
} from '$lib/core/time';
import { SpeechClip, isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import {
	validateTranscriptQuranReferences,
	formatTranscriptReferencesForExport
} from '$lib/services/speech/TranscriptReferenceService';
import {
	getTranscriptReferenceRenderParts,
	translatedParts
} from '$lib/render/transcriptReferences';
import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import SubtitleFileContentGenerator from '$lib/classes/export/SubtitleFileContentGenerator';
import RiwayahProvider, { isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
import MinimalQuranProvider from '$lib/services/quran/MinimalQuranProvider';
import IndopakQuranProvider from '$lib/services/quran/IndopakQuranProvider';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { SubtitleTrack } from '$lib/classes/timeline/tracks';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { SpeechTranslation, VerseTranslation } from '$lib/classes/translations/Translation.svelte';

/**
 * Prépare une révision SRT ou VTT sans ouvrir de dialogue ni enregistrer un export.
 * @param {Project} source Projet à exporter.
 * @param {SubtitleExportSettings} options Format et langues demandées.
 * @param {{start:number, size:number}} [page] Limite la génération à une page de prévisualisation.
 * @returns {Promise<object>} Contenu avec les paramètres effectivement utilisés.
 */
export async function generateSubtitles(
	source: Project,
	options: SubtitleExportSettings,
	page?: { start: number; size: number }
) {
	let project: Project;
	if (page) {
		// Isoler la page avant la sérialisation des clips et des traductions.
		const track = source.kind === 'speech' ? new SpeechTrack() : new SubtitleTrack();
		const { timeline, projectTranslation, videoStyle } = source.content;
		track.clips = timeline
			.getSubtitleTrack()
			.clips.filter((c) => isTimedSubtitle(c) || c instanceof PredefinedSubtitleClip)
			.slice(page.start, page.start + page.size)
			.map((c) => c.clone());
		project = new Project(
			source.detail.clone(),
			new ProjectContent(new Timeline([track]), [], projectTranslation.clone(), videoStyle.clone())
		);
	} else project = source.clone();
	const { videoStyle, timeline, projectTranslation } = project.content;
	const clips = timeline.getSubtitleTrack().clips;
	const es = { ...options };
	if (project.kind === 'speech') {
		let references = false;
		for (const clip of clips)
			if (clip instanceof SpeechClip && clip.parts.some((p) => p.type === 'quran')) {
				references = true;
				const issue = await validateTranscriptQuranReferences(clip.parts);
				if (issue) throw new Error(issue);
			}
		if (!references) es.arabicTextFormat = 'Plain';
	}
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
		if (
			mushafStyle === 'Minimal Quran' ||
			Object.values(arabicStyles.overrides).some((o) => o['font-family'] === 'Lifta Black')
		)
			await MinimalQuranProvider.prefetch();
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
			es.arabicTextFormat === 'Plain' && (fontStyle.value === 'QPC1' || fontStyle.value === 'QPC2')
				? 'Hafs'
				: es.arabicTextFormat === 'Plain'
					? (fontStyle.value as string)
					: `QPC${es.arabicTextFormat[1]}`;
		fontStyle.value = exportFontFamily;
		const showVerseStyle = arabicStyles.findStyle('show-verse-number');
		if (showVerseStyle) showVerseStyle.value = Boolean(settings.exportVerseNumbers.arabic);
	}

	for (const subtitle of clips) {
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
						: subtitle.getText(startTime, arabicStyles, es.arabicTextFormat === 'Plain');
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
			// Une ligne vide terminerait le cue SRT/VTT et ferait perdre les textes suivants.
			text: text.trim().replace(/\n\s*\n/g, '\n')
		});
	}

	const fileContent = SubtitleFileContentGenerator.generateSubtitleFile(subtitles, settings.format);

	return { fileContent, settings, count: subtitles.length, subtitles };
}

/**
 * Génère le JSON des sous-titres édités d'un projet, avec les identités des portions de parole.
 * @param {Project} projectData Projet dont les sous-titres doivent être sérialisés.
 * @returns {{ content: string; segmentCount: number }} JSON généré et nombre de segments.
 */
export function generateSubtitlesJson(projectData: Project): {
	content: string;
	segmentCount: number;
} {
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
							projectData.content.videoStyle?.getStylesOfTarget('arabic')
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
					clip.alignmentMetadata?.words.map((word, wordIndex) => {
						const index = verse
							? wordIndexInVerse(word.location ?? '', verse.surah, verse.verse)
							: wordIndex;
						const fallback =
							index === null ? undefined : fallbackWords[index - (verse?.startWordIndex ?? 0)];
						return {
							location: word.location,
							word: word.word ?? fallback?.word ?? null,
							translation: fallback?.translation ?? null,
							relativeStartMs: toMs(relativeSeconds(word.start)),
							relativeEndMs: toMs(relativeSeconds(word.end)),
							startTimeMs: wordTimeMs(alignmentBaseTimeS, word.start),
							endTimeMs: wordTimeMs(alignmentBaseTimeS, word.end)
						};
					}) ?? fallbackWords,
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
