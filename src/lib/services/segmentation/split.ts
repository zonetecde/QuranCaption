import { applyTask } from '$lib/editor/session/taskLocks';
import { durationMs, toSeconds, wordTimeMs } from '$lib/core/time';
import { canSplit } from '$lib/core/tracks';
import { Quran } from '$lib/classes/quran/Quran';
import { projectChanged, projectOf } from '$lib/editor/session/projectSession';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { type Project } from '$lib/classes/project/Project';
import type { SubtitlePropertiesResolver } from '$lib/classes/timeline/tracks/subtitles/SubtitleContentFactory';
import {
	SubtitleSplitService,
	type PreparedSplit
} from '$lib/classes/timeline/tracks/subtitles/SubtitleSplitService';
import {
	SUBDIVIDE_MAX_WORDS_DISABLED,
	SUBDIVIDE_MAX_DURATION_DISABLED,
	type SegmentationClipTemplate
} from './types';
import { refreshSegmentationContextFromTrack } from './context';
import { getSubtitleClipWordCount } from './review';

/**
 * Prépare la coupe WBW d'un clip après validation des durées.
 * @param {SubtitleClip} clip Source ou moitié intermédiaire détachée.
 * @param {number} splitWordIndex Dernier mot de la partie gauche.
 * @param {SubtitlePropertiesResolver} resolveProperties Traductions isolées du projet.
 * @returns {Promise<PreparedSplit | null>} Deux moitiés prêtes à insérer.
 */
async function prepareSplit(
	clip: SubtitleClip,
	splitWordIndex: number,
	resolveProperties: SubtitlePropertiesResolver
): Promise<PreparedSplit | null> {
	const metadata = clip.alignmentMetadata;
	if (
		!metadata ||
		!Number.isSafeInteger(splitWordIndex) ||
		splitWordIndex < clip.startWordIndex ||
		splitWordIndex >= clip.endWordIndex
	)
		return null;
	const location = `${clip.surah}:${clip.verse}:${splitWordIndex + 1}`;
	const word = metadata.words.find((candidate) => candidate.location === location);
	if (!word) return null;
	const splitTimeMs = wordTimeMs(metadata.timeFrom, word.end);
	if (!canSplit(clip, splitTimeMs)) return null;
	return SubtitleSplitService.prepareWordBoundary({
		clip,
		splitTimeMs,
		leftEndWordIndex: splitWordIndex,
		resolveProperties
	});
}

/**
 * Applique la même coupe WBW que l'éditeur tout en conservant les indicateurs de revue.
 * @param {SubtitleClip} clip Clip source.
 * @param {number} splitWordIndex Dernier mot de la partie gauche.
 * @param {Project | null} project Projet destinataire de la coupe.
 * @param {() => void} [onSplit] Effets à enregistrer dans la même commande.
 * @returns {Promise<SubtitleClip | null>} Partie droite ou absence de modification.
 */
export async function splitSubtitleClipLocally(
	clip: SubtitleClip,
	splitWordIndex: number,
	project: Project | null,
	onSplit?: () => void
): Promise<SubtitleClip | null> {
	if (!project) return null;
	const track = project.content.timeline.getRecitationTrack();
	const edit = track.prepareEdit('automatic split subtitle', project);
	const index = track.clips.indexOf(clip);
	if (index < 0 || !edit.isCurrent()) return null;
	const parts = await prepareSplit(clip, splitWordIndex, edit.resolveProperties);
	if (!parts || track.clips[index] !== clip) return null;
	const applied = edit.apply(() => {
		for (const key of Object.values(clip.visualMerges)) track.clearVisualGroup(key);
		SubtitleSplitService.applyWordBoundary(track.clips, clip, parts);
		onSplit?.();
	});
	return applied ? parts.right : null;
}

type Subdivision = { clip: SubtitleClip } & (
	| { boundaries: number[] }
	| { select: (clip: SubtitleClip) => Promise<number | null> }
);

/**
 * Prépare les coupes hors piste puis rejoue les seuls segments complets en une commande.
 * @param {Project} project Projet destinataire.
 * @param {string} label Libellé de la commande.
 * @param {Subdivision[]} requests Limites IA ou sélecteurs locaux.
 * @param {(left: SubtitleClip, right: SubtitleClip) => void} [onSplit] Action synchrone après chaque coupe.
 * @param {() => boolean} [isActive] Validité de la tâche parente.
 * @returns {Promise<Map<SubtitleClip, number>>} Nombre de coupes effectivement appliquées par segment.
 */
export async function subdivideSubtitleClips(
	project: Project,
	label: string,
	requests: Subdivision[],
	onSplit?: (left: SubtitleClip, right: SubtitleClip) => void,
	isActive?: () => boolean
): Promise<Map<SubtitleClip, number>> {
	const track = project.content.timeline.getRecitationTrack();
	const edit = track.prepareEdit(label, project, false, !!isActive);
	const cuts: { target: SubtitleClip; parts: PreparedSplit }[] = [];
	const counts = new Map<SubtitleClip, number>();
	const sources = new Map<number, SubtitleClip>();
	const verses = new Set<string>();
	for (const request of requests) {
		const { clip } = request;
		if (counts.has(clip)) continue;
		const first = cuts.length;
		// Les futures coupes à gauche conservent l'instance du parent dans la piste.
		const pending = [{ draft: clip, target: clip }];
		while (pending.length) {
			if (!edit.isCurrent() || isActive?.() === false) return new Map();
			const { draft, target } = pending.pop()!;
			const index =
				'boundaries' in request
					? request.boundaries.findLast((i) => i >= draft.startWordIndex && i < draft.endWordIndex)
					: await request.select(draft);
			if (index == null) continue;
			if (!edit.isCurrent()) return new Map();
			const parts = await prepareSplit(draft, index, edit.resolveProperties);
			if (!parts) continue;
			cuts.push({ target, parts });
			if ('select' in request) pending.push({ draft: parts.right, target: parts.right });
			pending.push({ draft: parts.left, target });
		}
		const count = cuts.length - first;
		if (!count) continue;
		const position = track.clips.indexOf(clip);
		if (position < 0 || ('boundaries' in request && count !== request.boundaries.length)) {
			cuts.length = first;
			continue;
		}
		counts.set(clip, count);
		sources.set(position, clip);
		verses.add(clip.getVerseKey());
	}

	if (isActive?.() === false) return new Map();
	if (!cuts.length) return counts;
	for (const [position, source] of sources) {
		if (track.clips[position] !== source) return new Map();
	}
	/** @returns {boolean} Applique les coupes en une seule commande. */
	const commit = () =>
		edit.apply(() => {
			for (const { target, parts } of cuts) {
				for (const key of Object.values(target.visualMerges)) track.clearVisualGroup(key);
				SubtitleSplitService.applyWordBoundary(track.clips, target, parts);
				onSplit?.(target, parts.right);
			}
			refreshSegmentationContextFromTrack(true, project);
			project.detail.updateVideoDetailAttributes(project.content.timeline);
		}, verses);
	const applied = isActive ? applyTask(project, commit) : commit();
	if (!applied) return new Map();
	projectChanged(project, 'clips');
	return counts;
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
 * @param {Pick<SubtitleClip, 'startWordIndex' | 'endWordIndex'>} clip Plage de mots à inspecter.
 * @param {Awaited<ReturnType<typeof Quran.getVerse>>} verse Verset source.
 * @param {number} targetIndex Index cible autour duquel couper.
 * @param {(index: number) => boolean} isValidSplitIndex Filtre garantissant les bornes min/max.
 * @returns {number | null} Index du dernier mot de la partie gauche.
 */
function findPreferredStopSplitIndex(
	clip: Pick<SubtitleClip, 'startWordIndex' | 'endWordIndex'>,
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
 * Découpe le brouillon local aux fins de mots avant de préparer les traductions.
 * @param {SegmentationClipTemplate} template Segment d'un seul verset.
 * @param {number} maxWords Nombre maximal de mots par sous-titre.
 * @param {boolean} onlyStopSigns Interdit les coupes hors waqf.
 * @returns {SegmentationClipTemplate[]} Plages successives, ou segment intact sans repères fiables.
 */
export function splitLocalTemplate(
	template: SegmentationClipTemplate,
	maxWords: number,
	onlyStopSigns: boolean
): SegmentationClipTemplate[] {
	if (template.kind !== 'subtitle' || !Number.isInteger(maxWords) || maxWords < 1)
		return [template];
	const { segmentWords, segment, startIndex, endIndex, verse } = template;
	if (
		segmentWords.length <= maxWords ||
		segmentWords.length !== endIndex - startIndex + 1 ||
		segmentWords.some(
			(word, i) =>
				word.location !== `${template.surah}:${template.verseNumber}:${startIndex + i + 1}`
		)
	)
		return [template];

	const parts: SegmentationClipTemplate[] = [];
	let first = startIndex;
	let startMs = template.originalStartMs;
	while (first <= endIndex) {
		let last = endIndex;
		if (endIndex - first + 1 > maxWords) {
			const target = first + maxWords - 1;
			const stop = findPreferredStopSplitIndex(
				{ startWordIndex: first, endWordIndex: endIndex },
				verse,
				target,
				(index) => index <= target
			);
			last = stop ?? (onlyStopSigns ? endIndex : target);
		}
		const words = segmentWords.slice(first - startIndex, last - startIndex + 1);
		const endMs =
			last === endIndex
				? template.originalEndMs
				: wordTimeMs(segment.time_from!, words.at(-1)!.end);
		if (endMs <= startMs || endMs > template.originalEndMs) return [template];
		parts.push({
			...template,
			startIndex: first,
			endIndex: last,
			originalStartMs: startMs,
			originalEndMs: endMs,
			segmentWords: words
		});
		first = last + 1;
		startMs = endMs;
	}
	return parts;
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
	const exceedsDuration =
		maxDurationSeconds !== null && toSeconds(durationMs(clip.duration)) > maxDurationSeconds;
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
	const project = projectOf(clip);
	if (!project) return false;
	const rightClip = await splitSubtitleClipLocally(clip, splitWordIndex, project, () => {
		refreshSegmentationContextFromTrack(true, project);
		project.detail.updateVideoDetailAttributes(project.content.timeline);
	});
	if (!rightClip) return false;
	projectChanged(project, 'clips');
	return true;
}

/**
 * Subdivise localement tous les sous-titres Quran dépassant les critères actifs.
 *
 * @param {Project} project Document cible.
 * @param {object} state Limites de découpage choisies.
 * @param {object} options Options de subdivision.
 * @param {(clip: SubtitleClip) => boolean} options.shouldSplitClip Filtre optionnel des clips a subdiviser.
 * @param {(leftClip: SubtitleClip, rightClip: SubtitleClip) => void} options.onSplit Callback optionnel apres chaque coupe.
 * @param {number} options.minWordsPerSegment Nombre minimum de mots à conserver dans chaque segment généré.
 * @returns {Promise<number>} Nombre de coupes appliquées.
 */
export async function subdivideLongSubtitleSegments(
	project: Project,
	state: {
		subdivideMaxWordsPerSegment: number;
		subdivideMaxDurationPerSegment: number;
		subdivideOnlySplitAtStopSigns: boolean;
	},
	options: {
		shouldSplitClip?: (clip: SubtitleClip) => boolean;
		onSplit?: (leftClip: SubtitleClip, rightClip: SubtitleClip) => void;
		minWordsPerSegment?: number;
	} = {}
): Promise<number> {
	const maxWords =
		state.subdivideMaxWordsPerSegment > SUBDIVIDE_MAX_WORDS_DISABLED
			? null
			: state.subdivideMaxWordsPerSegment;
	const minWords = Math.max(1, Math.floor(options.minWordsPerSegment ?? 1));
	const maxDurationSeconds =
		state.subdivideMaxDurationPerSegment > SUBDIVIDE_MAX_DURATION_DISABLED
			? null
			: state.subdivideMaxDurationPerSegment;
	const onlyStopSigns = state.subdivideOnlySplitAtStopSigns;
	/** @param {SubtitleClip} clip Segment préparé. @returns {Promise<number | null>} Prochaine limite admissible. */
	const select = async (clip: SubtitleClip) => {
		if (options.shouldSplitClip && !options.shouldSplitClip(clip)) return null;
		return getAutomaticSplitWordIndex(clip, maxWords, minWords, maxDurationSeconds, onlyStopSigns);
	};
	const requests = project.content.timeline
		.getRecitationTrack()
		.clips.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip)
		.sort((left, right) => left.startTime - right.startTime)
		.map((clip) => ({ clip, select }));
	const counts = await subdivideSubtitleClips(
		project,
		'subdivide subtitles',
		requests,
		options.onSplit
	);
	return [...counts.values()].reduce((sum, count) => sum + count, 0);
}
