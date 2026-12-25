import { wordIndexInVerse } from './quran';
import { canSplit, type Interval } from './tracks';
import {
	durationBetween,
	relativeSeconds,
	relativeTo,
	shiftWord,
	timelineMs,
	timelineSeconds,
	toSeconds,
	wordTimeMs
} from './time';

type WordRange = {
	surah: number;
	verse: number;
	startWordIndex: number;
	endWordIndex: number;
	alignmentMetadata: {
		timeFrom: number;
		words: { location: string; start: number; end: number }[];
	} | null;
};

export type WordBoundarySplitCandidate = {
	leftEndWordIndex: number;
	splitTimeMs: number;
};

/** Règles des coupes du texte aligné, temps audio exprimés en secondes. */
export class WordTiming {
	/**
	 * @param {Interval} clip Sous-titre à découper.
	 * @param {number} cursor Position du curseur en millisecondes.
	 * @param {number} origin Origine des mots en secondes.
	 * @param {number} end Fin du mot précédent en secondes.
	 * @param {number} start Début du mot suivant en secondes.
	 * @returns {Interval | null} Pause à exclure si les deux moitiés restent assez longues.
	 */
	static splitGap(
		clip: Interval,
		cursor: number,
		origin: number,
		end: number,
		start: number
	): Interval | null {
		const startTime = wordTimeMs(origin, end);
		const endTime = wordTimeMs(origin, start);
		if (cursor < startTime || cursor >= endTime || endTime - startTime < 200) return null;
		return canSplit(clip, startTime) && canSplit(clip, endTime) ? { startTime, endTime } : null;
	}

	/**
	 * Cherche la limite de mot la plus proche du curseur.
	 * @param {WordRange} clip Clip Quran à couper.
	 * @param {number} splitTimeMs Position actuelle du curseur.
	 * @returns {WordBoundarySplitCandidate | null} Limite retenue, ou `null` sans timestamps WBW.
	 */
	static getNearestWordBoundarySplitCandidate(
		clip: WordRange,
		splitTimeMs: number
	): WordBoundarySplitCandidate | null {
		const metadata = clip.alignmentMetadata;
		if (!metadata?.words.length) return null;

		let bestCandidate: WordBoundarySplitCandidate | null = null;
		let bestDistance = Number.POSITIVE_INFINITY;
		for (const word of metadata.words) {
			const wordIndex = wordIndexInVerse(word.location, clip.surah, clip.verse);
			if (wordIndex === null) continue;
			const candidates = [
				{
					leftEndWordIndex: wordIndex - 1,
					splitTimeMs: wordTimeMs(metadata.timeFrom, word.start)
				},
				{
					leftEndWordIndex: wordIndex,
					splitTimeMs: wordTimeMs(metadata.timeFrom, word.end)
				}
			];
			for (const candidate of candidates) {
				if (
					candidate.leftEndWordIndex < clip.startWordIndex ||
					candidate.leftEndWordIndex >= clip.endWordIndex
				) {
					continue;
				}
				const distance = Math.abs(candidate.splitTimeMs - splitTimeMs);
				if (distance >= bestDistance) continue;
				bestDistance = distance;
				bestCandidate = candidate;
			}
		}
		return bestCandidate;
	}

	/**
	 * Choisit la répartition des mots pour une coupe exacte au curseur.
	 * @param {WordRange} clip Clip Quran à couper.
	 * @param {number} splitTimeMs Position actuelle du curseur.
	 * @returns {number | null} Dernier mot de la partie gauche, ou `null`.
	 */
	static getExactCursorSplitWordIndex(clip: WordRange, splitTimeMs: number): number | null {
		const metadata = clip.alignmentMetadata;
		if (!metadata?.words.length) return null;

		const split = relativeTo(timelineMs(splitTimeMs), timelineSeconds(metadata.timeFrom));
		let leftEndWordIndex: number | null = null;
		for (const word of metadata.words) {
			const wordIndex = wordIndexInVerse(word.location, clip.surah, clip.verse);
			if (wordIndex === null) continue;
			const start = relativeSeconds(word.start);
			const end = relativeSeconds(word.end);
			if (split <= start) {
				leftEndWordIndex = wordIndex - 1;
				break;
			}
			if (split >= end) {
				leftEndWordIndex = wordIndex;
				continue;
			}
			const leftDuration = split - start;
			const rightDuration = end - split;
			leftEndWordIndex = leftDuration >= rightDuration ? wordIndex : wordIndex - 1;
			break;
		}
		return leftEndWordIndex === null
			? null
			: Math.max(clip.startWordIndex, Math.min(clip.endWordIndex - 1, leftEndWordIndex));
	}

	/**
	 * Reconstruit les timestamps WBW d'une moitié de split.
	 * @param {M} metadata Métadonnées source.
	 * @param {object} verse Verset source.
	 * @param {number} surah Sourate du clip.
	 * @param {number} verseNumber Numéro du verset.
	 * @param {number} startWordIndex Premier mot inclus.
	 * @param {number} endWordIndex Dernier mot inclus.
	 * @param {number} offsetS Décalage à soustraire aux timings.
	 * @param {number} timeFromS Début absolu du clip en secondes.
	 * @param {number} timeToS Fin absolue du clip en secondes.
	 * @param {boolean} [manual] Préserve les silences du calage manuel.
	 * @returns {M} Métadonnées de la nouvelle moitié.
	 */
	static buildAlignmentMetadata<M extends NonNullable<WordRange['alignmentMetadata']>>(
		metadata: M,
		verse: { getArabicTextBetweenTwoIndexes(start: number, end: number): string },
		surah: number,
		verseNumber: number,
		startWordIndex: number,
		endWordIndex: number,
		offsetS: number,
		timeFromS: number,
		timeToS: number,
		manual = false
	): M {
		const clipDurationS = toSeconds(
			durationBetween(timelineSeconds(timeFromS), timelineSeconds(timeToS))
		);
		const offset = relativeSeconds(-offsetS);
		let previousEnd = 0;
		const words = metadata.words
			.filter((word) => {
				const index = wordIndexInVerse(word.location, surah, verseNumber);
				return index !== null && index >= startWordIndex && index <= endWordIndex;
			})
			.map((word) => {
				const start = Math.max(previousEnd, Math.min(clipDurationS, shiftWord(word.start, offset)));
				const end = Math.max(start, Math.min(clipDurationS, shiftWord(word.end, offset)));
				previousEnd = end;
				return { ...word, start, end };
			});
		if (words.length && !manual) {
			words[0] = { ...words[0], start: 0 };
			words[words.length - 1] = { ...words[words.length - 1], end: clipDurationS };
		}
		return {
			...metadata,
			refFrom: `${surah}:${verseNumber}:${startWordIndex + 1}`,
			refTo: `${surah}:${verseNumber}:${endWordIndex + 1}`,
			matchedText: verse.getArabicTextBetweenTwoIndexes(startWordIndex, endWordIndex),
			timeFrom: timeFromS,
			timeTo: timeToS,
			words
		};
	}
}
