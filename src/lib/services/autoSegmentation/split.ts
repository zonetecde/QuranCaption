import { canSplit } from '$lib/core/tracks';
import { Quran } from '$lib/classes/Quran';
import { globalState } from '$lib/runes/main.svelte';
import { SubtitleClip, TrackType, type Project } from '$lib/classes';
import { SubtitleSplitService } from '$lib/classes/tracks/subtitles/SubtitleSplitService';
import { SUBDIVIDE_MAX_WORDS_DISABLED, SUBDIVIDE_MAX_DURATION_DISABLED } from './types';
import { refreshSegmentationContextFromTrack } from './context';
import { getSubtitleClipWordCount } from './review';
import { getProjectSession } from '$lib/editor/projectSession';

/**
 * Applique la même coupe WBW que l'éditeur tout en conservant les indicateurs de revue.
 * @param {SubtitleClip} clip Clip source.
 * @param {number} splitWordIndex Dernier mot de la partie gauche.
 * @param {Project} [project] Projet explicite, y compris en traitement par lot.
 * @param {() => void} [onSplit] Effets à enregistrer dans la même commande.
 * @returns {Promise<SubtitleClip | null>} Partie droite ou absence de modification.
 */
export async function splitSubtitleClipLocally(
	clip: SubtitleClip,
	splitWordIndex: number,
	project?: Project,
	onSplit?: () => void
): Promise<SubtitleClip | null> {
	const metadata = clip.alignmentMetadata;
	if (!metadata || splitWordIndex < clip.startWordIndex || splitWordIndex >= clip.endWordIndex)
		return null;
	const location = `${clip.surah}:${clip.verse}:${splitWordIndex + 1}`;
	const word = metadata.words.find((candidate) => candidate.location === location);
	if (!word) return null;
	const splitTimeMs = Math.round((metadata.timeFrom + word.end) * 1000);
	if (!canSplit(clip, splitTimeMs)) return null;
	const track = (
		project
			? project.content.timeline.getFirstTrack(TrackType.Subtitle)
			: globalState.getSubtitleTrack
	) as typeof globalState.getSubtitleTrack;
	const clips = track.clips;
	const clipIndex = clips.indexOf(clip);
	if (clipIndex === -1) return null;
	const edit = track.prepareEdit('automatic split subtitle', project);
	const applied = await SubtitleSplitService.splitAtWordBoundary({
		clips,
		clipIndex,
		clip,
		splitTimeMs,
		leftEndWordIndex: splitWordIndex,
		preserveReview: true,
		resolveProperties: edit.resolveProperties,
		apply: (commit) =>
			track.clips === clips &&
			clips[clipIndex] === clip &&
			edit.apply(() => {
				if (clip.visualMergeGroupId) track.unmergeVisualGroup(clip.visualMergeGroupId, false);
				commit();
				onSplit?.();
			})
	});
	return applied ? (clips[clipIndex + 1] as SubtitleClip) : null;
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
	const rightClip = await splitSubtitleClipLocally(clip, splitWordIndex, project, () => {
		refreshSegmentationContextFromTrack(false, project);
		project.detail.updateVideoDetailAttributes();
	});
	if (!rightClip) return false;
	if (globalState.currentProject === project) {
		globalState.updateVideoPreviewUI();
		globalState.getSubtitlesEditorState.editSubtitle = rightClip;
	}
	return true;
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
