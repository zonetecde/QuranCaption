import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { nativeAi, type AiInput } from '../providers/ai';
import { request, type Provider, type RequestOptions } from '../providers/request';

import type { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Edition } from '$lib/classes/translations/Edition';
import type { Project } from '$lib/classes/project/Project';
import {
	getTranslationTrimUnits,
	sliceTranslationTrimUnits,
	shiftTranslationAnnotations,
	type VerseTranslation
} from '$lib/classes/translations/Translation.svelte';
import {
	getProjectSubtitleClips,
	editTranslations
} from '$lib/editor/translations/translationEdits';

export type AdvancedTrimModel = string;
export type AdvancedTrimReasoningEffort = 'none' | 'low' | 'medium' | 'high';

export type AdvancedTrimSegment = {
	i: number;
	arabic: string;
	wordByWordEnglish: string[];
	needsAi: boolean;
	lockedRange: [number, number] | null;
	existingText: string;
	subtitle: SubtitleClip;
};

export type AdvancedTrimVerseCandidate = {
	index: number;
	verseKey: string;
	startTime: number;
	endTime: number;
	subtitles: SubtitleClip[];
	coverageOnlyTexts: string[];
	hasFullVerseCoverage: boolean;
	sourceTranslation: string;
	wordCount: number;
	segments: AdvancedTrimSegment[];
	isAlreadyReviewed: boolean;
};

export type AdvancedTrimBatchVersePayload = {
	verseKey: string;
	hasFullVerseCoverage: boolean;
	translation: string;
	segments: Array<{
		i: number;
		arabicStart: number;
		arabicEnd: number;
		arabic: string;
		wordByWordEnglish: string[];
		needsAi: boolean;
		lockedRange: [number, number] | null;
	}>;
};

export type AdvancedTrimBatch = {
	batchId: string;
	startIndex: number;
	endIndex: number;
	wordCount: number;
	verses: AdvancedTrimVerseCandidate[];
	request: {
		verses: AdvancedTrimBatchVersePayload[];
	};
	estimatedInputTokens: number;
	estimatedOutputTokens: number;
	estimatedCostUsd: number;
};

export type AdvancedTrimUsage = {
	inputTokens?: number;
	outputTokens?: number;
	totalTokens?: number;
	reasoningTokens?: number;
};

export type AdvancedTrimBatchResponse = {
	batchId: string;
	rawText: string;
	parsed: unknown;
	usage?: AdvancedTrimUsage;
};

export type AdvancedTrimVerseResult = {
	verseKey: string;
	segments: Array<{
		i: number;
		text: string;
	}>;
};

export type AdvancedTrimValidationSuccess = {
	candidate: AdvancedTrimVerseCandidate;
	result: AdvancedTrimVerseResult;
};

export type AdvancedTrimValidationReport = {
	validVerses: AdvancedTrimValidationSuccess[];
	errors: string[];
};

export type AdvancedTrimApplyReport = {
	appliedSegments: number;
	alignedSegments: number;
	erroredSegments: number;
	alignedVerses: number;
	erroredVerses: number;
	errors: string[];
};

export type AdvancedTrimErrorMarkReport = {
	checkedSegments: number;
	markedSegments: number;
	checkedVerses: number;
	erroredVerses: number;
	errors: string[];
};

export type AdvancedTrimErrorMarkOptions = {
	shouldCheckTranslation?: (translation: VerseTranslation, subtitle: SubtitleClip) => boolean;
	project: Project;
};

export type AdvancedTrimCostEstimate = {
	batches: AdvancedTrimBatch[];
	totalVerses: number;
	totalWords: number;
	totalEstimatedInputTokens: number;
	totalEstimatedOutputTokens: number;
	totalEstimatedCostUsd: number;
	reasoningNote: 'unknownModelCost' | 'promptEstimate' | 'reasoningCost';
};

const MAX_BATCH_WORDS = 500;
const APPROX_SYSTEM_PROMPT_CHARS = 4000;

const MODEL_PRICING: Record<
	string,
	{
		inputPerMillionUsd: number;
		outputPerMillionUsd: number;
	}
> = {
	'gpt-5.4': {
		inputPerMillionUsd: 2.5,
		outputPerMillionUsd: 15
	},
	'gpt-5.4-mini': {
		inputPerMillionUsd: 0.75,
		outputPerMillionUsd: 4.5
	},
	'gpt-5.4-nano': {
		inputPerMillionUsd: 0.2,
		outputPerMillionUsd: 1.25
	}
};

function splitWords(text: string): string[] {
	return getTranslationTrimUnits(text).map((unit) => unit.text);
}

function normalizeCoverageToken(token: string): string {
	return token
		.replace(/\u00A0/g, ' ')
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[\u2018\u2019\u02BC\uFF07]/g, "'")
		.replace(/[\u2013\u2014]/g, '-')
		.replace(/^([^\p{L}\p{N}]+)|([^\p{L}\p{N}]+)$/gu, '')
		.trim();
}

function tokenizeForCoverage(text: string): string[] {
	return splitWords(text)
		.map((token) => normalizeCoverageToken(token))
		.filter(Boolean);
}

function charsToTokens(charCount: number): number {
	return Math.max(1, Math.ceil(charCount / 4));
}

function rangesOverlap(
	leftStart: number,
	leftEnd: number,
	rightStart: number,
	rightEnd: number
): boolean {
	return leftStart <= rightEnd && rightStart <= leftEnd;
}

function mergeWordRanges(
	ranges: Array<{ start: number; end: number }>
): Array<{ start: number; end: number }> {
	if (ranges.length === 0) return [];

	const sorted = [...ranges].sort((left, right) => left.start - right.start);
	const merged: Array<{ start: number; end: number }> = [{ ...sorted[0] }];

	for (let i = 1; i < sorted.length; i++) {
		const current = sorted[i];
		const previous = merged[merged.length - 1];
		if (current.start <= previous.end + 1) {
			previous.end = Math.max(previous.end, current.end);
		} else {
			merged.push({ ...current });
		}
	}

	return merged;
}

/**
 * Vérifie les règles de cohérence des traductions trimmées pour un verset.
 *
 * @param {AdvancedTrimVerseCandidate} candidate Verset et segments à vérifier.
 * @param {Array<VerseTranslation | null>} verseTranslations Traductions associées aux segments.
 * @param {Set<number>} checkedIndexes Index des segments qui peuvent être marqués en erreur.
 * @returns Les indexes invalides et les messages d'erreur détectés.
 */
function collectAdvancedTrimRuleErrors(
	candidate: AdvancedTrimVerseCandidate,
	verseTranslations: Array<VerseTranslation | null>,
	checkedIndexes: Set<number>,
	errorStatusLabel: string | null = get(LL).common.error()
): {
	erroredIndexes: Set<number>;
	remapFailedIndexes: Set<number>;
	errors: string[];
} {
	const erroredIndexes = new Set<number>();
	const remapFailedIndexes = new Set<number>();
	const verseErrors: string[] = [];
	const sourceTokens = tokenizeForCoverage(candidate.sourceTranslation);
	const sourceTokenSet = new Set(sourceTokens);
	const markNotice = errorStatusLabel
		? ' ' + get(LL).translations.aiResponseErrors.review({ label: errorStatusLabel })
		: '';

	for (let index = 0; index < candidate.subtitles.length; index++) {
		if (!checkedIndexes.has(index)) continue;

		const verseTranslation = verseTranslations[index];
		if (!verseTranslation) continue;

		const segmentTokens = tokenizeForCoverage(verseTranslation.text);
		const inventedTokens = Array.from(
			new Set(segmentTokens.filter((token) => !sourceTokenSet.has(token)))
		);
		if (inventedTokens.length > 0) {
			erroredIndexes.add(index);
			verseErrors.push(
				get(LL).translations.aiResponseErrors.extraWords({
					verse: candidate.verseKey,
					index: String(index + 1),
					words: inventedTokens.join(', '),
					notice: markNotice
				})
			);
		}

		if (verseTranslation.isBruteForce) {
			erroredIndexes.add(index);
			remapFailedIndexes.add(index);
			verseErrors.push(
				get(LL).translations.aiResponseErrors.disconnected({
					verse: candidate.verseKey,
					index: String(index + 1),
					notice: markNotice
				})
			);
		}
	}

	for (let leftIndex = 0; leftIndex < candidate.subtitles.length; leftIndex++) {
		if (erroredIndexes.has(leftIndex)) continue;
		const leftSubtitle = candidate.subtitles[leftIndex];
		const leftTranslation = verseTranslations[leftIndex];
		if (!leftTranslation) continue;

		for (let rightIndex = leftIndex + 1; rightIndex < candidate.subtitles.length; rightIndex++) {
			if (erroredIndexes.has(rightIndex)) continue;
			const rightSubtitle = candidate.subtitles[rightIndex];
			const rightTranslation = verseTranslations[rightIndex];
			if (!rightTranslation) continue;

			const hasArabicOverlap = rangesOverlap(
				leftSubtitle.startWordIndex,
				leftSubtitle.endWordIndex,
				rightSubtitle.startWordIndex,
				rightSubtitle.endWordIndex
			);
			if (!hasArabicOverlap) continue;

			const hasTranslationOverlap = rangesOverlap(
				leftTranslation.startWordIndex,
				leftTranslation.endWordIndex,
				rightTranslation.startWordIndex,
				rightTranslation.endWordIndex
			);

			if (!hasTranslationOverlap) {
				erroredIndexes.add(leftIndex);
				erroredIndexes.add(rightIndex);
				verseErrors.push(
					get(LL).translations.aiResponseErrors.overlap({
						verse: candidate.verseKey,
						left: String(leftIndex + 1),
						right: String(rightIndex + 1)
					})
				);
			}
		}
	}

	if (!candidate.hasFullVerseCoverage) {
		const coveredRanges: Array<{ start: number; end: number; checkedIndex?: number }> = [];

		for (let index = 0; index < candidate.subtitles.length; index++) {
			const verseTranslation = verseTranslations[index];
			const candidateSegment = candidate.segments[index];
			if (!verseTranslation) continue;

			if (!checkedIndexes.has(index)) {
				if (!verseTranslation.isBruteForce) {
					coveredRanges.push({
						start: verseTranslation.startWordIndex,
						end: verseTranslation.endWordIndex
					});
				}
				continue;
			}

			if (erroredIndexes.has(index) || verseTranslation.isBruteForce) continue;
			coveredRanges.push({
				start: verseTranslation.startWordIndex,
				end: verseTranslation.endWordIndex,
				checkedIndex: candidateSegment.i
			});
		}

		const mergedRanges = mergeWordRanges(
			coveredRanges.map((range) => ({ start: range.start, end: range.end }))
		);
		const totalSourceWords = splitWords(candidate.sourceTranslation).length;
		const uncoveredRanges: Array<{ start: number; end: number }> = [];
		let cursor = 0;

		for (const range of mergedRanges) {
			if (range.start > cursor) {
				uncoveredRanges.push({ start: cursor, end: range.start - 1 });
			}
			cursor = Math.max(cursor, range.end + 1);
		}
		if (cursor < totalSourceWords) {
			uncoveredRanges.push({ start: cursor, end: totalSourceWords - 1 });
		}

		if (uncoveredRanges.length > 0) {
			const mappedCheckedRanges = coveredRanges
				.filter(
					(range): range is { start: number; end: number; checkedIndex: number } =>
						typeof range.checkedIndex === 'number'
				)
				.sort((left, right) => left.start - right.start);

			for (const uncoveredRange of uncoveredRanges) {
				const nearbyIndexes = new Set<number>();
				let previousCheckedRange: { start: number; end: number; checkedIndex: number } | null =
					null;
				let nextCheckedRange: { start: number; end: number; checkedIndex: number } | null = null;

				for (const range of mappedCheckedRanges) {
					if (range.end < uncoveredRange.start) {
						previousCheckedRange = range;
						continue;
					}
					if (range.start > uncoveredRange.end) {
						nextCheckedRange = range;
						break;
					}
				}

				if (previousCheckedRange) nearbyIndexes.add(previousCheckedRange.checkedIndex);
				if (nextCheckedRange) nearbyIndexes.add(nextCheckedRange.checkedIndex);
				if (nearbyIndexes.size === 0) {
					for (const index of checkedIndexes) {
						if (!erroredIndexes.has(index)) nearbyIndexes.add(index);
					}
				}

				for (const index of nearbyIndexes) {
					if (erroredIndexes.has(index)) continue;
					erroredIndexes.add(index);
					verseErrors.push(
						get(LL).translations.aiResponseErrors.incomplete({
							verse: candidate.verseKey,
							index: String(index + 1),
							notice: markNotice
						})
					);
				}
			}
		}
	}

	return {
		erroredIndexes,
		remapFailedIndexes,
		errors: verseErrors
	};
}

function buildRequestPayload(verses: AdvancedTrimVerseCandidate[]): {
	verses: AdvancedTrimBatchVersePayload[];
} {
	return {
		verses: verses.map((verse) => ({
			verseKey: verse.verseKey,
			hasFullVerseCoverage: verse.hasFullVerseCoverage,
			translation: splitWords(verse.sourceTranslation)
				.map((word, index) => `${index}:${word}`)
				.join(' '),
			segments: verse.segments.map((segment) => ({
				i: segment.i,
				arabicStart: segment.subtitle.startWordIndex,
				arabicEnd: segment.subtitle.endWordIndex,
				arabic: segment.arabic,
				wordByWordEnglish: segment.wordByWordEnglish,
				needsAi: segment.needsAi,
				lockedRange: segment.lockedRange
			}))
		}))
	};
}

function estimateBatchCost(
	model: AdvancedTrimModel,
	reasoningEffort: AdvancedTrimReasoningEffort,
	requestPayload: { verses: AdvancedTrimBatchVersePayload[] }
): Pick<AdvancedTrimBatch, 'estimatedInputTokens' | 'estimatedOutputTokens' | 'estimatedCostUsd'> {
	const serializedInput = JSON.stringify(requestPayload);
	const serializedOutputCharBudget =
		requestPayload.verses.reduce((total, verse) => {
			const sourceChars = verse.translation.length;
			const jsonOverhead = verse.segments.length * 28 + verse.verseKey.length + 32;
			return total + Math.ceil(sourceChars * 1.25) + jsonOverhead;
		}, 24) + 32;

	const estimatedInputTokens = charsToTokens(APPROX_SYSTEM_PROMPT_CHARS + serializedInput.length);
	const estimatedOutputTokens = charsToTokens(serializedOutputCharBudget);
	const pricing = MODEL_PRICING[model];
	const reasoningMultiplier =
		reasoningEffort === 'high'
			? 1.5
			: reasoningEffort === 'medium'
				? 1.25
				: reasoningEffort === 'low'
					? 1.1
					: 1;
	const estimatedCostUsd = pricing
		? ((estimatedInputTokens / 1_000_000) * pricing.inputPerMillionUsd +
				(estimatedOutputTokens / 1_000_000) * pricing.outputPerMillionUsd) *
			reasoningMultiplier
		: 0;

	return {
		estimatedInputTokens,
		estimatedOutputTokens,
		estimatedCostUsd
	};
}

function isVerseAlreadyReviewed(subtitles: SubtitleClip[], edition: Edition): boolean {
	return subtitles.every((subtitle) => {
		const translation = subtitle.translations[edition.name] as VerseTranslation | undefined;
		return translation?.isStatusComplete() ?? false;
	});
}

export function buildAdvancedTrimVerseCandidates(
	edition: Edition,
	includeReviewed: boolean,
	project: Project
): AdvancedTrimVerseCandidate[] {
	const projectTranslation = project.content.projectTranslation;
	const subtitleClips = getProjectSubtitleClips(project);
	const allSubtitlesByVerse = new Map<string, SubtitleClip[]>();
	const grouped = new Map<
		string,
		{
			index: number;
			subtitles: SubtitleClip[];
		}
	>();

	for (let i = 0; i < subtitleClips.length; i++) {
		const subtitle = subtitleClips[i];
		const verseKey = subtitle.getVerseKey();
		const allSubtitles = allSubtitlesByVerse.get(verseKey);
		if (allSubtitles) {
			allSubtitles.push(subtitle);
		} else {
			allSubtitlesByVerse.set(verseKey, [subtitle]);
		}

		if (subtitle.isFullVerse) continue;

		const bucket = grouped.get(verseKey);
		if (bucket) {
			bucket.subtitles.push(subtitle);
		} else {
			grouped.set(verseKey, {
				index: i,
				subtitles: [subtitle]
			});
		}
	}

	return Array.from(grouped.entries())
		.map(([verseKey, entry]) => {
			const allVerseSubtitles = allSubtitlesByVerse.get(verseKey) ?? entry.subtitles;
			const sourceTranslation = projectTranslation.getVerseTranslation(edition, verseKey);
			const wordCount = splitWords(sourceTranslation).length;
			const segments = entry.subtitles.map((subtitle, segmentIndex) => {
				const translation = subtitle.translations[edition.name] as VerseTranslation | undefined;
				const isComplete = translation?.isStatusComplete() ?? false;
				const hasValidLockedRange =
					!includeReviewed &&
					isComplete &&
					!translation?.isBruteForce &&
					Number.isInteger(translation?.startWordIndex) &&
					Number.isInteger(translation?.endWordIndex) &&
					translation!.startWordIndex >= 0 &&
					translation!.startWordIndex <= translation!.endWordIndex &&
					translation!.endWordIndex < wordCount;

				return {
					i: segmentIndex,
					arabic: subtitle.text,
					wordByWordEnglish: subtitle.wbwTranslation ?? [],
					needsAi: includeReviewed ? true : !isComplete,
					lockedRange: hasValidLockedRange
						? ([translation!.startWordIndex, translation!.endWordIndex] as [number, number])
						: null,
					existingText: translation?.text ?? '',
					subtitle
				};
			});
			const isAlreadyReviewed = isVerseAlreadyReviewed(entry.subtitles, edition);
			const coverageOnlyTexts = allVerseSubtitles
				.filter((subtitle) => subtitle.isFullVerse)
				.map((subtitle) => {
					const translation = subtitle.translations[edition.name] as VerseTranslation | undefined;
					return translation?.text ?? '';
				})
				.filter((text) => text.trim().length > 0);
			const hasFullVerseCoverage = allVerseSubtitles.some((subtitle) => subtitle.isFullVerse);

			return {
				index: entry.index,
				verseKey,
				startTime: Math.min(...allVerseSubtitles.map((subtitle) => subtitle.startTime)),
				endTime: Math.max(...allVerseSubtitles.map((subtitle) => subtitle.endTime)),
				subtitles: entry.subtitles,
				coverageOnlyTexts,
				hasFullVerseCoverage,
				sourceTranslation,
				wordCount,
				segments,
				isAlreadyReviewed
			};
		})
		.filter((candidate) => (includeReviewed ? true : !candidate.isAlreadyReviewed))
		.sort((left, right) => left.index - right.index);
}

export function buildAdvancedTrimBatches(
	candidates: AdvancedTrimVerseCandidate[],
	model: AdvancedTrimModel,
	reasoningEffort: AdvancedTrimReasoningEffort,
	startTimeMs: number,
	endTimeMs: number,
	maxBatchWords: number = MAX_BATCH_WORDS
): AdvancedTrimBatch[] {
	if (candidates.length === 0) return [];
	const batchWordLimit = Number.isFinite(maxBatchWords)
		? Math.max(1, Math.floor(maxBatchWords))
		: MAX_BATCH_WORDS;

	const selected = candidates.filter(
		(candidate) => candidate.startTime <= endTimeMs && candidate.endTime >= startTimeMs
	);

	const batches: AdvancedTrimBatch[] = [];
	let current: AdvancedTrimVerseCandidate[] = [];
	let currentWordCount = 0;

	function pushCurrentBatch(): void {
		if (current.length === 0) return;
		const request = buildRequestPayload(current);
		const estimated = estimateBatchCost(model, reasoningEffort, request);
		const batchNumber = batches.length + 1;
		batches.push({
			batchId: `advanced-trim-batch-${batchNumber}-${current[0].index}`,
			startIndex: current[0].index,
			endIndex: current[current.length - 1].index,
			wordCount: currentWordCount,
			verses: current,
			request,
			...estimated
		});
		current = [];
		currentWordCount = 0;
	}

	for (const candidate of selected) {
		const verseWordCount = Math.max(candidate.wordCount, 1);
		const wouldOverflow = current.length > 0 && currentWordCount + verseWordCount > batchWordLimit;

		if (wouldOverflow) {
			pushCurrentBatch();
		}

		current.push(candidate);
		currentWordCount += verseWordCount;

		if (verseWordCount > batchWordLimit) {
			pushCurrentBatch();
		}
	}

	pushCurrentBatch();

	return batches;
}

export function estimateAdvancedTrimCost(
	batches: AdvancedTrimBatch[],
	reasoningEffort: AdvancedTrimReasoningEffort
): AdvancedTrimCostEstimate {
	const totalVerses = batches.reduce((count, batch) => count + batch.verses.length, 0);
	const totalWords = batches.reduce((count, batch) => count + batch.wordCount, 0);
	const totalEstimatedInputTokens = batches.reduce(
		(total, batch) => total + batch.estimatedInputTokens,
		0
	);
	const totalEstimatedOutputTokens = batches.reduce(
		(total, batch) => total + batch.estimatedOutputTokens,
		0
	);
	const totalEstimatedCostUsd = batches.reduce((cost, batch) => cost + batch.estimatedCostUsd, 0);

	return {
		batches,
		totalVerses,
		totalWords,
		totalEstimatedInputTokens,
		totalEstimatedOutputTokens,
		totalEstimatedCostUsd,
		reasoningNote: batches.some((batch) => batch.estimatedCostUsd === 0)
			? 'unknownModelCost'
			: reasoningEffort === 'none'
				? 'promptEstimate'
				: 'reasoningCost'
	};
}

export function validateAdvancedTrimBatchResult(
	batch: AdvancedTrimBatch,
	parsed: unknown
): AdvancedTrimValidationReport {
	const errors: string[] = [];
	const validVerses: AdvancedTrimValidationSuccess[] = [];

	if (!parsed || typeof parsed !== 'object') {
		return {
			validVerses,
			errors: [get(LL).translations.aiResponseErrors.notObject()]
		};
	}

	const versesValue = (parsed as Record<string, unknown>).verses;
	if (!Array.isArray(versesValue)) {
		return {
			validVerses,
			errors: [get(LL).translations.aiResponseErrors.missingArray({ field: 'verses' })]
		};
	}

	const responseMap = new Map<string, AdvancedTrimVerseResult>();
	for (const verseValue of versesValue) {
		if (!verseValue || typeof verseValue !== 'object') {
			errors.push(get(LL).translations.aiResponseErrors.invalidVerse());
			continue;
		}

		const verseKey = (verseValue as Record<string, unknown>).verseKey;
		const segments = (verseValue as Record<string, unknown>).segments;
		if (typeof verseKey !== 'string') {
			errors.push(get(LL).translations.aiResponseErrors.invalidVerseKey());
			continue;
		}
		if (responseMap.has(verseKey)) {
			errors.push(get(LL).translations.aiResponseErrors.duplicateVerse({ verse: verseKey }));
			continue;
		}
		if (!Array.isArray(segments)) {
			errors.push(get(LL).translations.aiResponseErrors.noSegments({ verse: verseKey }));
			continue;
		}

		responseMap.set(verseKey, {
			verseKey,
			segments: segments as AdvancedTrimVerseResult['segments']
		});
	}

	for (const verseKey of responseMap.keys()) {
		if (!batch.verses.some((candidate) => candidate.verseKey === verseKey)) {
			errors.push(get(LL).translations.aiResponseErrors.unexpectedVerse({ verse: verseKey }));
		}
	}

	for (const candidate of batch.verses) {
		const result = responseMap.get(candidate.verseKey);
		if (!result) {
			errors.push(
				get(LL).translations.aiResponseErrors.missingVerse({ verse: candidate.verseKey })
			);
			continue;
		}

		if (!Array.isArray(result.segments)) {
			errors.push(
				get(LL).translations.aiResponseErrors.invalidSegments({ verse: candidate.verseKey })
			);
			continue;
		}

		const aiSegments = candidate.segments.filter((segment) => segment.needsAi);
		const aiSegmentIndexes = new Set(aiSegments.map((segment) => segment.i));
		if (result.segments.length !== aiSegments.length) {
			errors.push(
				get(LL).translations.aiResponseErrors.segmentCount({
					verse: candidate.verseKey,
					expected: String(aiSegments.length),
					actual: String(result.segments.length)
				})
			);
			continue;
		}

		const sortedSegments = [...result.segments].sort((left, right) => {
			const leftIndex = Number((left as Record<string, unknown>).i);
			const rightIndex = Number((right as Record<string, unknown>).i);
			return leftIndex - rightIndex;
		});
		let isValid = true;
		const seenIndexes = new Set<number>();

		for (let index = 0; index < sortedSegments.length; index++) {
			const segment = sortedSegments[index] as Record<string, unknown>;
			const returnedIndex = Number(segment.i);
			const returnedText = getAiSegmentText(segment);

			if (!Number.isInteger(returnedIndex) || !aiSegmentIndexes.has(returnedIndex)) {
				errors.push(
					get(LL).translations.aiResponseErrors.unexpectedIndex({
						verse: candidate.verseKey,
						index: String(segment.i)
					})
				);
				isValid = false;
				break;
			}

			if (seenIndexes.has(returnedIndex)) {
				errors.push(
					get(LL).translations.aiResponseErrors.duplicateIndex({
						verse: candidate.verseKey,
						index: String(returnedIndex)
					})
				);
				isValid = false;
				break;
			}
			seenIndexes.add(returnedIndex);

			if (returnedText.length === 0) {
				errors.push(
					get(LL).translations.aiResponseErrors.emptyText({
						verse: candidate.verseKey,
						index: String(returnedIndex + 1)
					})
				);
				isValid = false;
				break;
			}
		}

		if (isValid && seenIndexes.size !== aiSegmentIndexes.size) {
			errors.push(
				get(LL).translations.aiResponseErrors.missingSegments({ verse: candidate.verseKey })
			);
			isValid = false;
		}

		if (!isValid) continue;

		validVerses.push({
			candidate,
			result: {
				verseKey: result.verseKey,
				segments: sortedSegments.map((segment) => ({
					i: Number((segment as Record<string, unknown>).i),
					text: getAiSegmentText(segment as Record<string, unknown>)
				}))
			}
		});
	}

	return {
		validVerses,
		errors
	};
}

/**
 * Lit le texte d'un segment IA, avec compatibilité pour certains fournisseurs.
 *
 * @param {Record<string, unknown>} segment Segment renvoyé par le fournisseur IA.
 * @returns {string} Texte extrait du segment.
 */
function getAiSegmentText(segment: Record<string, unknown>): string {
	const value = typeof segment.text === 'string' ? segment.text : segment.trimmed;
	return typeof value === 'string' ? value.trim().replace(/(^|\s)\d+:/g, '$1') : '';
}

/**
 * Applique les trims IA valides dans une entree d'historique undo/redo.
 *
 * @param {Edition} edition Edition de traduction a modifier.
 * @param {AdvancedTrimValidationSuccess[]} validVerses Versets valides renvoyes par la validation.
 * @param {Project} project Projet destinataire.
 * @returns {AdvancedTrimApplyReport} Rapport d'application des trims.
 */
export function applyAdvancedTrimValidationSuccess(
	edition: Edition,
	validVerses: AdvancedTrimValidationSuccess[],
	project: Project
): AdvancedTrimApplyReport {
	return editTranslations(
		project,
		'apply advanced translation trim',
		[edition.name],
		validVerses.flatMap((v) => v.candidate.subtitles),
		() => {
			const report = applyAdvancedTrimValidationSuccessInternal(edition, validVerses);
			if (report.appliedSegments)
				project.content.projectTranslation.updateProjectPercentage(project, edition);
			return report;
		}
	);
}

/**
 * Applique les trims IA valides sans creer directement d'entree d'historique.
 *
 * @param {Edition} edition Edition de traduction a modifier.
 * @param {AdvancedTrimValidationSuccess[]} validVerses Versets valides renvoyes par la validation.
 * @returns {AdvancedTrimApplyReport} Rapport d'application des trims.
 */
function applyAdvancedTrimValidationSuccessInternal(
	edition: Edition,
	validVerses: AdvancedTrimValidationSuccess[]
): AdvancedTrimApplyReport {
	let appliedSegments = 0;
	let alignedSegments = 0;
	let erroredSegments = 0;
	let alignedVerses = 0;
	let erroredVerses = 0;
	const errors: string[] = [];

	for (const success of validVerses) {
		// Les candidats peuvent avoir été préparés bien avant le lancement du traitement.
		for (const segment of success.candidate.segments) {
			const subtitle = success.candidate.subtitles[segment.i];
			if (
				subtitle !== segment.subtitle ||
				(subtitle.translations[edition.name]?.text ?? '') !== segment.existingText
			)
				throw new Error('Stale translation');
		}
		const verseTranslations: Array<VerseTranslation | null> = [];
		const aiSegmentIndexes = new Set(
			success.candidate.segments.filter((segment) => segment.needsAi).map((segment) => segment.i)
		);
		const resultTextByIndex = new Map(
			success.result.segments.map((segment) => [segment.i, segment.text] as const)
		);

		for (let index = 0; index < success.candidate.subtitles.length; index++) {
			const subtitle = success.candidate.subtitles[index];
			const verseTranslation = subtitle.translations[edition.name] as VerseTranslation;
			verseTranslations[index] = verseTranslation ?? null;
			if (!aiSegmentIndexes.has(index)) continue;

			const nextText = resultTextByIndex.get(index);
			if (!verseTranslation || typeof nextText !== 'string') continue;

			const source = success.candidate.sourceTranslation;
			const offset = verseTranslation.startWordIndex;
			const exact =
				!verseTranslation.isBruteForce &&
				verseTranslation.text ===
					sliceTranslationTrimUnits(source, offset, verseTranslation.endWordIndex);
			const annotations = {
				inlineStyleRuns: verseTranslation.inlineStyleRuns,
				wbwRanges: verseTranslation.wbwRanges
			};
			verseTranslation.setTextAndClearInlineStyles(nextText);
			verseTranslation.manuallyEdited = false;
			verseTranslation.isBruteForce = false;
			verseTranslation.tryRecalculateTranslationIndexes(source);
			if (
				exact &&
				!verseTranslation.isBruteForce &&
				nextText ===
					sliceTranslationTrimUnits(
						source,
						verseTranslation.startWordIndex,
						verseTranslation.endWordIndex
					)
			) {
				Object.assign(
					verseTranslation,
					shiftTranslationAnnotations(
						annotations,
						verseTranslation.startWordIndex - offset,
						verseTranslation.endWordIndex - verseTranslation.startWordIndex + 1
					)
				);
			}
			appliedSegments++;
		}

		for (const [index, verseTranslation] of verseTranslations.entries()) {
			if (!aiSegmentIndexes.has(index))
				verseTranslation?.tryRecalculateTranslationIndexes(success.candidate.sourceTranslation);
		}

		const ruleReport = collectAdvancedTrimRuleErrors(
			success.candidate,
			verseTranslations,
			aiSegmentIndexes,
			'AI Error'
		);
		const { erroredIndexes, remapFailedIndexes } = ruleReport;

		for (let index = 0; index < success.candidate.subtitles.length; index++) {
			const verseTranslation = verseTranslations[index];
			if (!verseTranslation || !aiSegmentIndexes.has(index)) continue;

			if (erroredIndexes.has(index)) {
				verseTranslation.isBruteForce = remapFailedIndexes.has(index);
				verseTranslation.status = 'ai error';
				erroredSegments++;
			} else {
				verseTranslation.status = 'ai trimmed';
				alignedSegments++;
			}
		}

		if (erroredIndexes.size > 0) {
			erroredVerses++;
		} else {
			alignedVerses++;
		}

		errors.push(...ruleReport.errors);
	}

	return {
		appliedSegments,
		alignedSegments,
		erroredSegments,
		alignedVerses,
		erroredVerses,
		errors
	};
}

/**
 * Marque en erreur les traductions qui ne respectent pas les règles de trim avancé.
 *
 * @param {Edition} edition Edition de traduction à vérifier.
 * @param {AdvancedTrimErrorMarkOptions} options Options de filtrage des segments à vérifier.
 * @returns Rapport des segments vérifiés et marqués.
 */
export function markInvalidAdvancedTrimTranslations(
	edition: Edition,
	options: AdvancedTrimErrorMarkOptions
): AdvancedTrimErrorMarkReport {
	const { project } = options;
	return getProjectSession(project).history.track('mark invalid translation trims', () => {
		const report = markInvalidAdvancedTrimTranslationsInternal(edition, options);
		if (report.markedSegments)
			project.content.projectTranslation.updateProjectPercentage(project, edition);
		return report;
	});
}

/**
 * Marque les trims invalides sans creer directement d'entree d'historique.
 *
 * @param {Edition} edition Edition de traduction a verifier.
 * @param {AdvancedTrimErrorMarkOptions} options Options de filtrage des segments a verifier.
 * @returns {AdvancedTrimErrorMarkReport} Rapport des segments verifies et marques.
 */
function markInvalidAdvancedTrimTranslationsInternal(
	edition: Edition,
	options: AdvancedTrimErrorMarkOptions
): AdvancedTrimErrorMarkReport {
	const candidates = buildAdvancedTrimVerseCandidates(edition, true, options.project);
	let checkedSegments = 0;
	let markedSegments = 0;
	let erroredVerses = 0;
	const errors: string[] = [];

	for (const candidate of candidates) {
		const verseTranslations: Array<VerseTranslation | null> = [];
		const checkedIndexes = new Set<number>();

		for (let index = 0; index < candidate.subtitles.length; index++) {
			const subtitle = candidate.subtitles[index];
			const verseTranslation = subtitle.translations[edition.name] as VerseTranslation | undefined;
			verseTranslations[index] = verseTranslation ?? null;

			if (!verseTranslation) continue;
			if (
				options.shouldCheckTranslation &&
				!options.shouldCheckTranslation(verseTranslation, subtitle)
			)
				continue;

			verseTranslation.tryRecalculateTranslationIndexes(candidate.sourceTranslation);
			checkedIndexes.add(index);
			checkedSegments++;
		}

		const ruleReport = collectAdvancedTrimRuleErrors(
			candidate,
			verseTranslations,
			checkedIndexes,
			get(LL).common.error()
		);

		for (const index of ruleReport.erroredIndexes) {
			const verseTranslation = verseTranslations[index];
			if (!verseTranslation || !checkedIndexes.has(index)) continue;

			verseTranslation.isBruteForce = ruleReport.remapFailedIndexes.has(index);
			verseTranslation.status = 'error';
			markedSegments++;
		}

		if (ruleReport.erroredIndexes.size > 0) {
			erroredVerses++;
		}
		errors.push(...ruleReport.errors);
	}

	return {
		checkedSegments,
		markedSegments,
		checkedVerses: candidates.length,
		erroredVerses,
		errors
	};
}

export function formatUsd(value: number): string {
	return `$${value.toFixed(value < 0.01 ? 4 : 2)}`;
}

export function maskApiKey(value: string): string {
	if (!value) return 'Not configured';
	if (value.length <= 10) return value;
	return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

/**
 * Traite un lot IA au moyen du fournisseur choisi.
 * @param {AiInput} params Configuration et contenu du lot.
 * @param {Provider} provider Moteur de traitement du lot.
 * @param {RequestOptions} options Progression et annulation.
 * @returns {Promise<AdvancedTrimBatchResponse>} Résultat structuré.
 */
export async function runAdvancedTrimBatchStreaming(
	params: AiInput<AdvancedTrimBatch['request']>,
	provider: Provider<AiInput<AdvancedTrimBatch['request']>, AdvancedTrimBatchResponse> = nativeAi(
		'trim'
	),
	options: RequestOptions = {}
): Promise<AdvancedTrimBatchResponse> {
	return request(provider, params, options);
}
