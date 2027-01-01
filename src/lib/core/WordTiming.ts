import { wordIndexInVerse } from './quran';
import { canSplit, type Interval } from './tracks';
import {
	type RelativeTime,
	durationBetween,
	relativeSeconds,
	relativeTo,
	shiftWord,
	timelineMs,
	timelineSeconds,
	toSeconds,
	wordTimeMs
} from './time';

type TimedWord = { location: string; start: number; end: number; word?: string };

type WordRange = {
	surah: number;
	verse: number;
	startWordIndex: number;
	endWordIndex: number;
	sharesWordTiming?(left: TimedWord, right: TimedWord): boolean;
	alignmentMetadata: {
		timeFrom: number;
		words: TimedWord[];
	} | null;
};

export type WordBoundarySplitCandidate = {
	leftEndWordIndex: number;
	splitTimeMs: number;
};

/** Règles des coupes du texte aligné, temps audio exprimés en secondes. */
export class WordTiming {
	/**
	 * @param {TimedWord[]} words Mots déjà alignés en coordonnées Hafs.
	 * @param {number} index Position de la référence de gauche.
	 * @param {WordRange} [source] Sous-titre qui connaît la lecture sélectionnée.
	 * @returns {boolean} Deux références du même mot prononcé, sans frontière acoustique.
	 */
	static shared(words: TimedWord[], index: number, source?: WordRange): boolean {
		const left = words[index],
			right = words[index + 1];
		return (
			!!left?.word &&
			left.word === right?.word &&
			left.start === right.start &&
			left.end === right.end &&
			left.end > left.start &&
			!!source?.sharesWordTiming?.(left, right)
		);
	}

	/**
	 * Recale chaque mot prononcé une seule fois, même s'il recouvre plusieurs références Hafs.
	 * @param {TimedWord[]} words Repères d'origine.
	 * @param {number} duration Durée du clip en secondes.
	 * @param {RelativeTime} offset Décalage des repères.
	 * @param {boolean} pinStart Étendre le premier mot au début du clip.
	 * @param {boolean} pinEnd Étendre le dernier mot à la fin.
	 * @param {WordRange} [source] Sous-titre avant recalage.
	 * @returns {TimedWord[]} Repères bornés au clip.
	 */
	static retime(
		words: TimedWord[],
		duration: number,
		offset: RelativeTime,
		pinStart: boolean,
		pinEnd: boolean,
		source?: WordRange
	): TimedWord[] {
		const result: TimedWord[] = [];
		let previousEnd = 0;
		for (let i = 0; i < words.length; i++) {
			const first = i;
			while (this.shared(words, i, source)) i++;
			const word = words[first];
			const start =
				pinStart && first === 0
					? 0
					: Math.max(previousEnd, Math.min(duration, shiftWord(word.start, offset)));
			const end =
				pinEnd && i === words.length - 1
					? duration
					: Math.max(start, Math.min(duration, shiftWord(word.end, offset)));
			for (let j = first; j <= i; j++) result.push({ ...words[j], start, end });
			previousEnd = end;
		}
		return result;
	}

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
		for (const [i, word] of metadata.words.entries()) {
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
					candidate.leftEndWordIndex >= clip.endWordIndex ||
					this.shared(metadata.words, candidate.leftEndWordIndex === wordIndex ? i : i - 1, clip)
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
		if (leftEndWordIndex === null) return null;
		const index = Math.max(clip.startWordIndex, Math.min(clip.endWordIndex - 1, leftEndWordIndex));
		return this.shared(metadata.words, index - clip.startWordIndex, clip)
			? (this.getNearestWordBoundarySplitCandidate(clip, splitTimeMs)?.leftEndWordIndex ?? null)
			: index;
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
	 * @param {WordRange} [source] Sous-titre avant découpage.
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
		manual = false,
		source?: WordRange
	): M {
		const clipDurationS = toSeconds(
			durationBetween(timelineSeconds(timeFromS), timelineSeconds(timeToS))
		);
		const offset = relativeSeconds(-offsetS);
		const words = metadata.words.filter((word) => {
			const index = wordIndexInVerse(word.location, surah, verseNumber);
			return index !== null && index >= startWordIndex && index <= endWordIndex;
		});
		return {
			...metadata,
			refFrom: `${surah}:${verseNumber}:${startWordIndex + 1}`,
			refTo: `${surah}:${verseNumber}:${endWordIndex + 1}`,
			matchedText: verse.getArabicTextBetweenTwoIndexes(startWordIndex, endWordIndex),
			timeFrom: timeFromS,
			timeTo: timeToS,
			words: this.retime(words, clipDurationS, offset, !manual, !manual, source)
		};
	}
}
