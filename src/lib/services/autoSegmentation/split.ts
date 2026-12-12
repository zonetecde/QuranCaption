import { Quran } from '$lib/classes/Quran';
import { globalState } from '$lib/runes/main.svelte';
import { SubtitleClip, TrackType, type Project } from '$lib/classes';
import { SubtitleSplitService } from '$lib/classes/tracks/subtitles/SubtitleSplitService';
import { SUBDIVIDE_MAX_WORDS_DISABLED, SUBDIVIDE_MAX_DURATION_DISABLED } from './types';
import { refreshSegmentationContextFromTrack } from './context';
import { getSubtitleClipWordCount } from './review';
import { getProjectSession } from '$lib/editor/projectSession';

/**
 * Applique silencieusement une nouvelle plage de mots à un clip Quran existant.
 *
 * @param {SubtitleClip} clip Clip à mettre à jour.
 * @param {Awaited<ReturnType<typeof Quran.getVerse>>} verse Verset source.
 * @param {number} startWordIndex Index du premier mot.
 * @param {number} endWordIndex Index du dernier mot.
 * @param {Project} [project] Projet explicite à modifier hors éditeur.
 */
export async function hydrateSubtitleClipRange(
	clip: SubtitleClip,
	verse: Awaited<ReturnType<typeof Quran.getVerse>>,
	startWordIndex: number,
	endWordIndex: number,
	project?: Project
): Promise<void> {
	if (!verse) return;
	const subtitleTrack = (
		project
			? project.content.timeline.getFirstTrack(TrackType.Subtitle)
			: globalState.getSubtitleTrack
	) as typeof globalState.getSubtitleTrack;

	clip.startWordIndex = startWordIndex;
	clip.endWordIndex = endWordIndex;
	clip.text = verse.getArabicTextBetweenTwoIndexes(startWordIndex, endWordIndex);
	clip.wbwTranslation = verse.getWordByWordTranslationBetweenTwoIndexes(
		startWordIndex,
		endWordIndex
	);
	const subtitlesProperties = await subtitleTrack.getSubtitlesProperties(
		verse,
		startWordIndex,
		endWordIndex,
		clip.surah,
		project?.content.projectTranslation
	);
	clip.isFullVerse = subtitlesProperties.isFullVerse;
	clip.isLastWordsOfVerse = subtitlesProperties.isLastWordsOfVerse;
	clip.translations = subtitlesProperties.translations;
	clip.clearArabicInlineStyles();
}

/**
 * Découpe localement les métadonnées d'alignement d'un clip Quran autour d'un mot.
 *
 * @param {SubtitleClip} clip Clip source.
 * @param {number} splitWordIndex Index du dernier mot de la partie gauche.
 * @param {Project} [project] Projet explicite à modifier hors éditeur.
 * @returns {Promise<SubtitleClip | null>} Nouveau clip droit créé, ou null si impossible.
 */
export async function splitSubtitleClipLocally(
	clip: SubtitleClip,
	splitWordIndex: number,
	project?: Project
): Promise<SubtitleClip | null> {
	const metadata = clip.alignmentMetadata;
	if (!metadata) return null;
	if (splitWordIndex < clip.startWordIndex || splitWordIndex >= clip.endWordIndex) return null;

	const splitLocation = `${clip.surah}:${clip.verse}:${splitWordIndex + 1}`;
	const splitWord = metadata.words.find((word) => word.location === splitLocation);
	if (!splitWord) return null;

	const splitAbsoluteMs = Math.round((metadata.timeFrom + splitWord.end) * 1000);
	if (splitAbsoluteMs - clip.startTime < 100 || clip.endTime - splitAbsoluteMs < 100) {
		return null;
	}

	const verse = await Quran.getVerse(clip.surah, clip.verse);
	if (!verse) return null;

	const originalEndTime = clip.endTime;
	const originalStartWordIndex = clip.startWordIndex;
	const originalEndWordIndex = clip.endWordIndex;
	const originalTranslations = clip.translations;
	const originalMetadata = metadata;
	const originalNeedsReview = clip.needsReview;
	const originalNeedsCoverageReview = clip.needsCoverageReview;
	const originalNeedsLongReview = clip.needsLongReview;
	const originalHasBeenVerified = clip.hasBeenVerified;
	const originalComeFromIA = clip.comeFromIA;
	const originalConfidence = clip.confidence;

	clip.setEndTimeSilently(splitAbsoluteMs);
	await hydrateSubtitleClipRange(clip, verse, originalStartWordIndex, splitWordIndex, project);

	const rightClip = clip.cloneWithTimes(splitAbsoluteMs, originalEndTime);
	rightClip.comeFromIA = originalComeFromIA;
	rightClip.confidence = originalConfidence;
	rightClip.needsReview = originalNeedsReview;
	rightClip.needsCoverageReview = originalNeedsCoverageReview;
	rightClip.needsLongReview = originalNeedsLongReview;
	rightClip.hasBeenVerified = originalHasBeenVerified;
	await hydrateSubtitleClipRange(
		rightClip,
		verse,
		splitWordIndex + 1,
		originalEndWordIndex,
		project
	);
	SubtitleSplitService.inheritTranslations(originalTranslations, [clip, rightClip]);

	const splitOffsetS = splitWord.end;
	const leftWords = originalMetadata.words
		.filter((word) => {
			const wordIndex = Number(word.location.split(':')[2]);
			return Number.isFinite(wordIndex) && wordIndex <= splitWordIndex + 1;
		})
		.map((word) => ({ ...word }));
	const rightWords = originalMetadata.words
		.filter((word) => {
			const wordIndex = Number(word.location.split(':')[2]);
			return Number.isFinite(wordIndex) && wordIndex > splitWordIndex + 1;
		})
		.map((word) => ({
			...word,
			start: Math.max(0, word.start - splitOffsetS),
			end: Math.max(0, word.end - splitOffsetS)
		}));

	clip.alignmentMetadata = {
		...originalMetadata,
		refFrom: `${clip.surah}:${clip.verse}:${originalStartWordIndex + 1}`,
		refTo: `${clip.surah}:${clip.verse}:${splitWordIndex + 1}`,
		matchedText: verse.getArabicTextBetweenTwoIndexes(originalStartWordIndex, splitWordIndex),
		timeTo: splitAbsoluteMs / 1000,
		words: leftWords
	};
	rightClip.alignmentMetadata = {
		...originalMetadata,
		refFrom: `${rightClip.surah}:${rightClip.verse}:${rightClip.startWordIndex + 1}`,
		refTo: `${rightClip.surah}:${rightClip.verse}:${rightClip.endWordIndex + 1}`,
		matchedText: verse.getArabicTextBetweenTwoIndexes(
			rightClip.startWordIndex,
			rightClip.endWordIndex
		),
		timeFrom: splitAbsoluteMs / 1000,
		words: rightWords
	};

	const clips = project
		? project.content.timeline.getFirstTrack(TrackType.Subtitle).clips
		: globalState.getSubtitleTrack.clips;
	const clipIndex = clips.findIndex((candidate) => candidate.id === clip.id);
	if (clipIndex === -1) return null;
	clips.splice(clipIndex + 1, 0, rightClip);
	return rightClip;
}

/**
 * Extrait l'index de mot Quran (0-based) à partir d'une location MFA.
 *
 * @param {string} location Clé de mot au format `surah:verse:word`.
 * @returns {number | null} Index 0-based, ou null si invalide.
 */
function _getWordIndexFromLocation(location: string): number | null {
	const wordIndex = Number(location.split(':')[2]);
	if (!Number.isFinite(wordIndex) || wordIndex <= 0) return null;
	return wordIndex - 1;
}

/**
 * Vérifie si un nombre de mots peut être réparti en segments respectant les bornes min/max.
 *
 * @param {number} wordCount Nombre de mots restant à répartir.
 * @param {number} minWords Nombre minimum de mots par segment.
 * @param {number} maxWords Nombre maximum de mots par segment.
 * @returns {boolean} True si une répartition valide existe.
 */
function canPartitionWordCount(wordCount: number, minWords: number, maxWords: number): boolean {
	if (wordCount < minWords) return false;
	return Math.ceil(wordCount / maxWords) <= Math.floor(wordCount / minWords);
}

/**
 * Calcule la taille de la partie gauche en privilégiant le maximum tout en évitant un reliquat
 * impossible à subdiviser ensuite.
 *
 * @param {number} wordCount Nombre total de mots du clip.
 * @param {number} minWords Nombre minimum de mots par segment.
 * @param {number} maxWords Nombre maximum de mots par segment.
 * @returns {number | null} Nombre de mots à conserver à gauche, ou null si aucune coupe valide.
 */
function getPreferredLeftWordCount(
	wordCount: number,
	minWords: number,
	maxWords: number
): number | null {
	const maxLeftWords = Math.min(maxWords, wordCount - minWords);
	for (let leftWordCount = maxLeftWords; leftWordCount >= minWords; leftWordCount -= 1) {
		if (canPartitionWordCount(wordCount - leftWordCount, minWords, maxWords)) {
			return leftWordCount;
		}
	}
	return null;
}

/**
 * Cherche le meilleur point de coupe sur un waqf proche d'une cible.
 *
 * @param {SubtitleClip} clip Clip Quran à inspecter.
 * @param {Awaited<ReturnType<typeof Quran.getVerse>>} verse Verset source.
 * @param {number} targetIndex Index cible autour duquel couper.
 * @param {(index: number) => boolean} isValidSplitIndex Filtre garantissant les bornes min/max.
 * @returns {number | null} Index du dernier mot de la partie gauche.
 */
function findPreferredStopSplitIndex(
	clip: SubtitleClip,
	verse: Awaited<ReturnType<typeof Quran.getVerse>>,
	targetIndex: number,
	isValidSplitIndex: (index: number) => boolean
): number | null {
	if (!verse) return null;

	const waqfPriority = ['ۗ', 'ۚ', 'ۖ'];
	for (const waqf of waqfPriority) {
		const candidates: number[] = [];
		for (let index = clip.startWordIndex; index < clip.endWordIndex; index += 1) {
			if (verse.words[index]?.arabic.includes(waqf) && isValidSplitIndex(index)) {
				candidates.push(index);
			}
		}

		if (candidates.length > 0) {
			return [...candidates].sort(
				(left, right) => Math.abs(left - targetIndex) - Math.abs(right - targetIndex)
			)[0];
		}
	}

	return null;
}

/**
 * Calcule le meilleur mot de coupe pour la subdivision locale d'un clip.
 *
 * @param {SubtitleClip} clip Clip Quran à subdiviser.
 * @param {number | null} maxWords Limite de mots active, ou null.
 * @param {number} minWords Nombre minimum de mots par segment généré.
 * @param {number | null} maxDurationSeconds Limite de durée active, ou null.
 * @param {boolean} onlyStopSigns Si true, interdit le fallback hors waqf.
 * @returns {Promise<number | null>} Index du dernier mot de gauche, ou null.
 */
async function getAutomaticSplitWordIndex(
	clip: SubtitleClip,
	maxWords: number | null,
	minWords: number,
	maxDurationSeconds: number | null,
	onlyStopSigns: boolean
): Promise<number | null> {
	const wordCount = getSubtitleClipWordCount(clip);
	const exceedsWords = maxWords !== null && wordCount > maxWords;
	const exceedsDuration = maxDurationSeconds !== null && clip.duration / 1000 > maxDurationSeconds;
	if (!exceedsWords && !exceedsDuration) return null;

	const effectiveMinWords = maxWords === null ? minWords : Math.min(minWords, maxWords);
	if (!clip.alignmentMetadata || wordCount < effectiveMinWords * 2) return null;

	const verse = await Quran.getVerse(clip.surah, clip.verse);
	if (!verse) return null;

	let targetLeftWordCount: number | null;
	if (exceedsWords && maxWords !== null) {
		targetLeftWordCount = getPreferredLeftWordCount(wordCount, effectiveMinWords, maxWords);
	} else {
		targetLeftWordCount = Math.min(
			wordCount - effectiveMinWords,
			Math.max(effectiveMinWords, Math.floor(wordCount / 2))
		);
	}
	if (targetLeftWordCount === null) return null;

	const targetIndex = clip.startWordIndex + targetLeftWordCount - 1;
	const isValidSplitIndex = (index: number): boolean => {
		const leftWordCount = index - clip.startWordIndex + 1;
		const rightWordCount = clip.endWordIndex - index;
		if (leftWordCount < effectiveMinWords || rightWordCount < effectiveMinWords) return false;
		if (maxWords === null) return true;
		if (leftWordCount > maxWords) return false;
		return (
			rightWordCount <= maxWords ||
			canPartitionWordCount(rightWordCount, effectiveMinWords, maxWords)
		);
	};

	const waqfIndex = findPreferredStopSplitIndex(clip, verse, targetIndex, isValidSplitIndex);
	if (waqfIndex !== null) return waqfIndex;
	return onlyStopSigns || !isValidSplitIndex(targetIndex) ? null : targetIndex;
}

/**
 * Coupe automatiquement un sous-titre Quran au mot fourni.
 *
 * @param {SubtitleClip} clip Clip Quran actuellement édité.
 * @param {number} splitWordIndex Index du dernier mot de la partie gauche.
 * @returns {Promise<boolean>} True si la coupe a été appliquée.
 */
export async function automaticSplitSubtitleAtWord(
	clip: SubtitleClip,
	splitWordIndex: number
): Promise<boolean> {
	const project = globalState.currentProject;
	if (!project) return false;
	return getProjectSession(project).history.trackAsync('automatic split subtitle', async () => {
		const metadata = clip.alignmentMetadata;
		if (!metadata) {
			console.warn('[AutoSegmentation] Automatic split aborted: missing alignment metadata.', {
				clipId: clip.id,
				surah: clip.surah,
				verse: clip.verse,
				splitWordIndex
			});
			return false;
		}

		if (metadata.words.length === 0) {
			console.warn(
				'[AutoSegmentation] Automatic split aborted: no MFA word timestamps are available for this clip.',
				{
					clipId: clip.id,
					surah: clip.surah,
					verse: clip.verse,
					splitWordIndex,
					segment: metadata.segment
				}
			);
			return false;
		}

		const splitLocation = `${clip.surah}:${clip.verse}:${splitWordIndex + 1}`;
		const splitWord = metadata.words.find((word) => word.location === splitLocation);
		if (!splitWord) {
			console.warn(
				'[AutoSegmentation] Automatic split aborted: selected word timestamp was not found in alignment metadata.',
				{
					clipId: clip.id,
					splitWordIndex,
					splitLocation,
					availableLocations: metadata.words.map((word) => word.location)
				}
			);
			return false;
		}

		const splitTimeMs = Math.round((metadata.timeFrom + splitWord.end) * 1000);
		if (splitTimeMs - clip.startTime < 100 || clip.endTime - splitTimeMs < 100) {
			console.warn(
				'[AutoSegmentation] Automatic split aborted: computed split point would create a segment shorter than 100ms.',
				{
					clipId: clip.id,
					splitWordIndex,
					splitTimeMs,
					clipStartTime: clip.startTime,
					clipEndTime: clip.endTime
				}
			);
			return false;
		}

		const rightClip = await splitSubtitleClipLocally(clip, splitWordIndex, project);
		if (!rightClip) {
			console.warn('[AutoSegmentation] Local split failed.', {
				clipId: clip.id,
				splitWordIndex,
				splitLocation
			});
			return false;
		}

		refreshSegmentationContextFromTrack(false, project);
		if (globalState.currentProject !== project) return true;
		project.detail.updateVideoDetailAttributes();
		globalState.updateVideoPreviewUI();
		globalState.getSubtitlesEditorState.editSubtitle = rightClip;
		return true;
	});
}

/**
 * Subdivise localement tous les sous-titres Quran dépassant les critères actifs.
 *
 * @param {object} options Options de subdivision.
 * @param {(clip: SubtitleClip) => boolean} options.shouldSplitClip Filtre optionnel des clips a subdiviser.
 * @param {(leftClip: SubtitleClip, rightClip: SubtitleClip) => void} options.onSplit Callback optionnel apres chaque coupe.
 * @param {number} options.minWordsPerSegment Nombre minimum de mots à conserver dans chaque segment généré.
 * @returns {Promise<number>} Nombre de coupes appliquées.
 */
export async function subdivideLongSubtitleSegments(
	options: {
		shouldSplitClip?: (clip: SubtitleClip) => boolean;
		onSplit?: (leftClip: SubtitleClip, rightClip: SubtitleClip) => void;
		minWordsPerSegment?: number;
	} = {}
): Promise<number> {
	const project = globalState.currentProject;
	if (!project) return 0;
	return getProjectSession(project).history.trackAsync('subdivide subtitles', async () => {
		const state = globalState.getSubtitlesEditorState;
		const maxWords =
			state.subdivideMaxWordsPerSegment > SUBDIVIDE_MAX_WORDS_DISABLED
				? null
				: state.subdivideMaxWordsPerSegment;
		const minWords = Math.max(1, Math.floor(options.minWordsPerSegment ?? 1));
		const maxDurationSeconds =
			state.subdivideMaxDurationPerSegment > SUBDIVIDE_MAX_DURATION_DISABLED
				? null
				: state.subdivideMaxDurationPerSegment;

		let splitCount = 0;
		let madeProgress = true;
		while (madeProgress && globalState.currentProject === project) {
			madeProgress = false;
			const clips = [...globalState.getSubtitleClips].sort(
				(left, right) => left.startTime - right.startTime
			);
			for (const clip of clips) {
				if (options.shouldSplitClip && !options.shouldSplitClip(clip)) continue;

				const splitWordIndex = await getAutomaticSplitWordIndex(
					clip,
					maxWords,
					minWords,
					maxDurationSeconds,
					state.subdivideOnlySplitAtStopSigns
				);
				if (globalState.currentProject !== project) break;
				if (splitWordIndex === null) continue;

				const rightClip = await splitSubtitleClipLocally(clip, splitWordIndex, project);
				if (!rightClip) continue;
				if (globalState.currentProject === project) options.onSplit?.(clip, rightClip);

				splitCount += 1;
				madeProgress = true;
				break;
			}
		}

		if (splitCount > 0) {
			refreshSegmentationContextFromTrack(false, project);
			if (globalState.currentProject !== project) return splitCount;
			project.detail.updateVideoDetailAttributes();
			globalState.updateVideoPreviewUI();
		}

		return splitCount;
	});
}
