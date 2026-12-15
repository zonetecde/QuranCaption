import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import {
	VerseTranslation,
	type TranslationInlineStyleRun
} from '$lib/classes/translations/Translation.svelte';
import type { VisualMergeGroup } from '$lib/classes/timeline/tracks';

/**
 * Indique si une cible de rendu utilise le fusion visuelle active.
 * @param {VisualMergeGroup | null} mergedGroup Groupe fusion actif.
 * @param {string} target Cible (`arabic` ou édition de traduction).
 * @returns {boolean} `true` si la cible est fusionnée.
 */
export function isVisualMergeTargetMerged(
	mergedGroup: Pick<VisualMergeGroup, 'mode'> | null,
	target: string
): boolean {
	if (!mergedGroup) return false;
	if (target === 'arabic') return mergedGroup.mode === 'arabic' || mergedGroup.mode === 'both';
	return mergedGroup.mode === 'translation' || mergedGroup.mode === 'both';
}

/**
 * Tronque des exécutions inline après suppression d'un préfixe de mots.
 * @param {TranslationInlineStyleRun[] | null | undefined} runs Exécutions à ajuster.
 * @param {number} removedWords Nombre de mots retirés en tête.
 * @param {number} keptWordCount Nombre de mots conservés.
 * @returns {TranslationInlineStyleRun[]} Exécutions ajustées.
 */
function trimInlineRunsAfterWordRemoval(
	runs: TranslationInlineStyleRun[] | null | undefined,
	removedWords: number,
	keptWordCount: number
): TranslationInlineStyleRun[] {
	if (!runs || keptWordCount <= 0) return [];

	return runs
		.map((run) => {
			const start = Math.max(0, (run.startWordIndex ?? 0) - removedWords);
			const end = Math.min(keptWordCount - 1, (run.endWordIndex ?? -1) - removedWords);
			if (start > end) return null;

			return {
				...run,
				startWordIndex: start,
				endWordIndex: end
			};
		})
		.filter((run): run is TranslationInlineStyleRun => run !== null);
}

/**
 * Extrait une tranche de mots d'un texte.
 * @param {string | null | undefined} text Texte source.
 * @param {number} removedWords Nombre de mots à ignorer au début.
 * @param {number} keptWordCount Nombre de mots à conserver.
 * @returns {string} Texte tronqué.
 */
function trimTextWords(
	text: string | null | undefined,
	removedWords: number,
	keptWordCount: number
): string {
	if (!text) return '';
	const words = text
		.trim()
		.split(/\s+/)
		.filter((word) => word.length > 0);
	return words.slice(removedWords, removedWords + keptWordCount).join(' ');
}

/**
 * Supprime les répétitions de mots entre clips fusionnés d'un même verset.
 * @param {SubtitleClip[]} clips Clips fusionnés ordonnés.
 * @returns {SubtitleClip[]} Clips normalisés sans chevauchement.
 */
export function getMergedClipsWithoutWordOverlap(clips: SubtitleClip[]): SubtitleClip[] {
	const lastEndWordByVerse = new Map<string, number>();
	const lastEndTranslationByVerseEdition = new Map<string, number>();
	const normalizedClips: SubtitleClip[] = [];

	for (const clip of clips) {
		const verseKey = `${clip.surah}:${clip.verse}`;
		const previousEndWord = lastEndWordByVerse.get(verseKey) ?? -1;
		const nextStartWord = Math.max(clip.startWordIndex, previousEndWord + 1);

		if (nextStartWord > clip.endWordIndex) continue;
		lastEndWordByVerse.set(verseKey, Math.max(previousEndWord, clip.endWordIndex));

		const nextTranslationStartByEdition = new Map<string, number>();
		let shouldCloneClip = nextStartWord !== clip.startWordIndex;

		for (const [edition, translation] of Object.entries(clip.translations)) {
			if (!(translation instanceof VerseTranslation)) continue;

			const translationKey = `${verseKey}:${edition}`;
			const previousTranslationEnd = lastEndTranslationByVerseEdition.get(translationKey) ?? -1;
			const nextTranslationStart = Math.max(translation.startWordIndex, previousTranslationEnd + 1);
			nextTranslationStartByEdition.set(edition, nextTranslationStart);
			if (nextTranslationStart !== translation.startWordIndex) shouldCloneClip = true;
			if (nextTranslationStart > translation.endWordIndex) shouldCloneClip = true;
		}

		const clonedClip = shouldCloneClip ? clip.cloneWithTimes(clip.startTime, clip.endTime) : clip;
		const removedWords = nextStartWord - clip.startWordIndex;
		const keptWordCount = clip.endWordIndex - nextStartWord + 1;

		if (removedWords > 0) {
			clonedClip.startWordIndex = nextStartWord;
			clonedClip.text = trimTextWords(clonedClip.text, removedWords, keptWordCount);
			clonedClip.arabicInlineStyleRuns = trimInlineRunsAfterWordRemoval(
				clonedClip.arabicInlineStyleRuns ?? [],
				removedWords,
				keptWordCount
			);
		}

		for (const [edition, translation] of Object.entries(clonedClip.translations)) {
			if (!translation || typeof translation !== 'object') continue;
			if (!('text' in translation)) continue;

			if (translation instanceof VerseTranslation) {
				const translationKey = `${verseKey}:${edition}`;
				const nextTranslationStart =
					nextTranslationStartByEdition.get(edition) ?? translation.startWordIndex;
				const translationEnd = translation.endWordIndex;
				const removedTranslationWords = nextTranslationStart - translation.startWordIndex;
				const keptTranslationWordCount = translationEnd - nextTranslationStart + 1;

				lastEndTranslationByVerseEdition.set(
					translationKey,
					Math.max(lastEndTranslationByVerseEdition.get(translationKey) ?? -1, translationEnd)
				);

				if (keptTranslationWordCount <= 0) {
					translation.text = '';
					translation.inlineStyleRuns = [];
					translation.wbwRanges = [];
					continue;
				}

				if (removedTranslationWords > 0) {
					translation.startWordIndex = nextTranslationStart;
					translation.text = trimTextWords(
						translation.text,
						removedTranslationWords,
						keptTranslationWordCount
					);
					translation.inlineStyleRuns = trimInlineRunsAfterWordRemoval(
						translation.inlineStyleRuns ?? [],
						removedTranslationWords,
						keptTranslationWordCount
					);
				}

				if (removedWords > 0) {
					translation.wbwRanges = (translation.wbwRanges ?? [])
						.map((range) => ({
							...range,
							arabicWordIndex: range.arabicWordIndex - removedWords
						}))
						.filter((range) => range.arabicWordIndex >= 0 && range.arabicWordIndex < keptWordCount);
				}
			} else if (removedWords > 0) {
				translation.text = trimTextWords(translation.text, removedWords, keptWordCount);
			}
		}

		normalizedClips.push(clonedClip);
	}

	return normalizedClips;
}

/**
 * Indique si tous les clips fusionnes partagent la meme traduction source.
 * @param {SubtitleClip[]} clips Clips du groupe fusionne.
 * @param {string} edition Edition de traduction.
 * @returns {boolean} `true` si une seule traduction doit etre rendue.
 */
export function hasSharedMergedTranslation(clips: SubtitleClip[], edition: string): boolean {
	if (clips.length <= 1) return false;
	const translation = clips[0].translations[edition];
	return !!translation && clips.every((clip) => clip.translations[edition] === translation);
}
