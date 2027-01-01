import type { AdvancedTrimReasoningEffort } from './AIReasoning';
import { estimateTokenCost } from './tokenCost';
import { taskTargets } from '$lib/editor/session/projectSession';
import { retained, applyTask } from '$lib/editor/session/taskLocks';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { nativeAi, type AiInput } from '../providers/ai';
import { request, type Provider, type RequestOptions } from '../providers/request';

import { translationRows, rangeProblems, comparableRange } from '$lib/editor/translations/coverage';
import type { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Edition } from '$lib/classes/translations/Edition';
import type { Project } from '$lib/classes/project/Project';
import {
	getTranslationTrimUnits,
	sliceTranslationTrimUnits,
	trimComparisonKey,
	shiftTranslationAnnotations,
	VerseTranslation
} from '$lib/classes/translations/Translation.svelte';
import {
	editTranslations,
	getProjectSubtitleClips
} from '$lib/editor/translations/translationEdits';

export type AdvancedTrimModel = string;
export type { AdvancedTrimReasoningEffort } from './AIReasoning';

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
	partialRecitation: boolean;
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
		start?: number;
	}>;
};

export type AdvancedTrimValidationSuccess = {
	fromCommunity?: boolean;
	publication?: VerseTranslation['publication'][];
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
	errorStatusLabel: string | null = get(LL).common.error(),
	onIssue?: (code: string) => void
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
			onIssue?.('trim_extra_words');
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

	const comparable = verseTranslations.map((t, i) =>
		erroredIndexes.has(i) || !comparableRange(t, candidate.sourceTranslation, candidate.wordCount)
			? null
			: t
	);
	for (const issue of rangeProblems(candidate.subtitles, comparable, candidate.wordCount)) {
		const affected = issue.indices.filter((i) => checkedIndexes.has(i));
		if (!affected.length) continue;
		onIssue?.(
			issue.kind === 'gap'
				? 'trim_gap'
				: issue.kind === 'duplicate'
					? 'trim_duplicate_range'
					: 'trim_overlap'
		);
		for (const i of affected) erroredIndexes.add(i);
		if (issue.kind === 'gap') {
			for (const index of affected)
				verseErrors.push(
					get(LL).translations.aiResponseErrors.incomplete({
						verse: candidate.verseKey,
						index: String(index + 1),
						notice: markNotice
					})
				);
			continue;
		}
		const [left, right] = issue.indices;
		verseErrors.push(
			issue.kind === 'duplicate'
				? candidate.verseKey +
						' · ' +
						get(LL).editor.translationDesk.duplicate() +
						' · ' +
						(left + 1) +
						' / ' +
						(right + 1)
				: get(LL).translations.aiResponseErrors.overlap({
						verse: candidate.verseKey,
						left: String(left + 1),
						right: String(right + 1)
					})
		);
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
			hasFullVerseCoverage: !verse.partialRecitation,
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

	return estimateTokenCost(
		model,
		reasoningEffort,
		APPROX_SYSTEM_PROMPT_CHARS + serializedInput.length,
		serializedOutputCharBudget
	);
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
	if (project.kind !== 'recitation') return [];
	return translationRows(project.content.timeline.getRecitationTrack().clips)
		.filter((row) => row.part === 1 && !row.parts[0].isFullVerse)
		.map(({ index, parts: subtitles, reference: verseKey }) => {
			const sourceTranslation = projectTranslation.getVerseTranslation(edition, verseKey);
			const wordCount = splitWords(sourceTranslation).length;
			const segments = subtitles.map((subtitle, segmentIndex) => {
				const translation = subtitle.translations[edition.name] as VerseTranslation | undefined;
				// Un cache partiel ne contraint pas la nouvelle réponse de l’IA.
				const isComplete =
					translation?.status !== 'community' && (translation?.isStatusComplete() ?? false);
				const hasValidLockedRange =
					!includeReviewed &&
					isComplete &&
					comparableRange(translation, sourceTranslation, wordCount);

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
			const isAlreadyReviewed = isVerseAlreadyReviewed(subtitles, edition);
			return {
				index,
				verseKey,
				startTime: subtitles[0].startTime,
				endTime: subtitles.at(-1)!.endTime,
				subtitles,
				partialRecitation: subtitles[0].startWordIndex > 0 || !subtitles.at(-1)!.isLastWordsOfVerse,
				sourceTranslation,
				wordCount,
				segments,
				isAlreadyReviewed
			};
		})
		.filter((candidate) => (includeReviewed ? true : !candidate.isAlreadyReviewed))
		.sort((left, right) => left.index - right.index);
}

/**
 * Capture les passages proposés et vérifie chaque lot indépendamment des autres éditions et lots.
 * @param {Project} project Document propriétaire, même si l’éditeur change de projet.
 * @param {Edition} edition Traduction à découper.
 * @param {AdvancedTrimVerseCandidate[]} verses Occurrences proposées.
 * @returns {(batch: AdvancedTrimVerseCandidate[]) => boolean} Vérification des sources et cibles du lot.
 */
export function trackTrimSources(
	project: Project,
	edition: Edition,
	verses: AdvancedTrimVerseCandidate[]
) {
	/** @param {SubtitleClip} clip Segment à comparer. @returns {string} Données utilisées ou remplacées. */
	function snapshot(clip: SubtitleClip): string {
		return JSON.stringify([
			clip.getVerseKey(),
			clip.startWordIndex,
			clip.endWordIndex,
			clip.isFullVerse,
			clip.isLastWordsOfVerse,
			clip.text,
			clip.wbwTranslation,
			clip.translations[edition.name]?.toJSON()
		]);
	}
	const inputs = new Map(
		verses.flatMap((v) => v.subtitles).map((clip) => [clip.id, snapshot(clip)])
	);
	return (batch: AdvancedTrimVerseCandidate[]) => {
		const resolve = taskTargets(project, getProjectSubtitleClips(project));
		return batch.every(
			({ verseKey, sourceTranslation, subtitles }) =>
				project.content.projectTranslation.getVerseTranslation(edition, verseKey) ===
					sourceTranslation &&
				subtitles.every((clip) => {
					const current = resolve(clip);
					return current && snapshot(current) === inputs.get(clip.id);
				})
		);
	};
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

		// Le fournisseur identifie chaque réponse par sa référence dans le lot.
		if (wouldOverflow || current.some((v) => v.verseKey === candidate.verseKey)) {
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

/**
 * Vérifie chaque verset indépendamment et, en mode communautaire, simule son application.
 * @param {AdvancedTrimBatch} batch Lot demandé.
 * @param {unknown} parsed Réponse décodée.
 * @param {Edition} [edition] Édition de la simulation.
 * @param {(code: string) => void} [onIssue] Motif technique sans texte du projet.
 * @returns {AdvancedTrimValidationReport} Versets exploitables et problèmes rencontrés.
 */
export function validateAdvancedTrimBatchResult(
	batch: AdvancedTrimBatch,
	parsed: unknown,
	edition?: Edition,
	onIssue?: (code: string) => void
): AdvancedTrimValidationReport {
	const errors: string[] = [];
	const validVerses: AdvancedTrimValidationSuccess[] = [];

	if (!parsed || typeof parsed !== 'object') {
		onIssue?.('trim_not_object');
		return {
			validVerses,
			errors: [get(LL).translations.aiResponseErrors.notObject()]
		};
	}

	const versesValue = (parsed as Record<string, unknown>).verses;
	if (!Array.isArray(versesValue)) {
		onIssue?.('trim_missing_verses');
		return {
			validVerses,
			errors: [get(LL).translations.aiResponseErrors.missingArray({ field: 'verses' })]
		};
	}

	const duplicates = new Set<string>();
	const responseMap = new Map<string, AdvancedTrimVerseResult>();
	for (const verseValue of versesValue) {
		if (!verseValue || typeof verseValue !== 'object') {
			onIssue?.('trim_invalid_verse');
			errors.push(get(LL).translations.aiResponseErrors.invalidVerse());
			continue;
		}

		const verseKey = (verseValue as Record<string, unknown>).verseKey;
		const segments = (verseValue as Record<string, unknown>).segments;
		if (typeof verseKey !== 'string') {
			onIssue?.('trim_invalid_key');
			errors.push(get(LL).translations.aiResponseErrors.invalidVerseKey());
			continue;
		}
		if (responseMap.has(verseKey)) {
			duplicates.add(verseKey);
			onIssue?.('trim_duplicate_verse');
			errors.push(get(LL).translations.aiResponseErrors.duplicateVerse({ verse: verseKey }));
			continue;
		}
		if (!Array.isArray(segments)) {
			onIssue?.('trim_no_segments');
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
			onIssue?.('trim_unexpected_verse');
			errors.push(get(LL).translations.aiResponseErrors.unexpectedVerse({ verse: verseKey }));
		}
	}

	for (const candidate of batch.verses) {
		if (duplicates.has(candidate.verseKey)) continue;
		const result = responseMap.get(candidate.verseKey);
		if (!result) {
			onIssue?.('trim_missing_verse');
			errors.push(
				get(LL).translations.aiResponseErrors.missingVerse({ verse: candidate.verseKey })
			);
			continue;
		}

		if (!Array.isArray(result.segments)) {
			onIssue?.('trim_invalid_segments');
			errors.push(
				get(LL).translations.aiResponseErrors.invalidSegments({ verse: candidate.verseKey })
			);
			continue;
		}

		const aiSegments = candidate.segments.filter((segment) => segment.needsAi);
		const aiSegmentIndexes = new Set(aiSegments.map((segment) => segment.i));
		if (result.segments.length !== aiSegments.length) {
			onIssue?.('trim_segment_count');
			errors.push(
				get(LL).translations.aiResponseErrors.segmentCount({
					verse: candidate.verseKey,
					expected: String(aiSegments.length),
					actual: String(result.segments.length)
				})
			);
			continue;
		}

		if (result.segments.some((segment) => !segment || typeof segment !== 'object')) {
			onIssue?.('trim_invalid_segments');
			errors.push(
				get(LL).translations.aiResponseErrors.invalidSegments({ verse: candidate.verseKey })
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
		const decoded: AdvancedTrimVerseResult['segments'] = [];

		for (let index = 0; index < sortedSegments.length; index++) {
			const segment = sortedSegments[index] as Record<string, unknown>;
			const returnedIndex = Number(segment.i);
			const decodedSegment = getAiSegment(segment, candidate.sourceTranslation);

			if (!Number.isInteger(returnedIndex) || !aiSegmentIndexes.has(returnedIndex)) {
				onIssue?.('trim_unexpected_index');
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
				onIssue?.('trim_duplicate_index');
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

			decoded.push({ i: returnedIndex, ...decodedSegment });
			if (decodedSegment.text.length === 0) {
				onIssue?.('trim_empty_text');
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
			onIssue?.('trim_missing_segments');
			errors.push(
				get(LL).translations.aiResponseErrors.missingSegments({ verse: candidate.verseKey })
			);
			isValid = false;
		}

		if (!isValid) continue;

		const success = {
			candidate,
			result: {
				verseKey: result.verseKey,
				segments: decoded
			}
		};
		// Vérifier le verset entier sur des copies avant d’accepter la réponse communautaire.
		if (edition && onIssue) {
			const check = applyAdvancedTrimValidationSuccessInternal(
				edition,
				[success],
				undefined,
				onIssue
			);
			if (check.errors.length || check.appliedSegments !== aiSegments.length) {
				if (!check.errors.length) {
					onIssue('trim_missing_segments');
					errors.push(
						get(LL).translations.aiResponseErrors.missingSegments({ verse: candidate.verseKey })
					);
				}
				errors.push(...check.errors);
				continue;
			}
		}
		validVerses.push(success);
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
 * @param {string} source Traduction indexée dans la requête.
 * @returns {{text: string, start?: number}} Texte et position vérifiée, si fournie.
 */
function getAiSegment(
	segment: Record<string, unknown>,
	source: string
): { text: string; start?: number } {
	const value = typeof segment.text === 'string' ? segment.text : segment.trimmed;
	if (typeof value !== 'string') return { text: '' };
	const raw = value.trim();
	const indexed = raw.split(/\s+/).map((token) => /^(\d+):(.+)$/.exec(token));
	if (!indexed.some(Boolean)) return { text: raw };
	const units = splitWords(source);
	const start = Number(indexed[0]?.[1]);
	if (
		indexed.every(
			(match, i) => match && Number(match[1]) === start + i && match[2] === units[start + i]
		)
	) {
		return { text: sliceTranslationTrimUnits(source, start, start + indexed.length - 1), start };
	}
	// Un nombre suivi de deux-points peut faire partie du texte source (heure, référence).
	if (source.includes(raw)) return { text: raw };
	return { text: raw.replace(/(^|\s)\d+:/g, '$1') };
}

/**
 * Applique les trims IA valides dans une entree d'historique undo/redo.
 *
 * @param {Edition} edition Edition de traduction a modifier.
 * @param {AdvancedTrimValidationSuccess[]} validVerses Versets valides renvoyes par la validation.
 * @param {Project} project Projet destinataire.
 * @param {boolean} [overwrite] Remplacer après confirmation uniquement les cibles encore présentes.
 * @returns {AdvancedTrimApplyReport} Rapport d'application des trims.
 */
export function applyAdvancedTrimValidationSuccess(
	edition: Edition,
	validVerses: AdvancedTrimValidationSuccess[],
	project: Project,
	overwrite = false
): AdvancedTrimApplyReport {
	const live =
		overwrite || retained(project.detail.id) === project
			? taskTargets(project, getProjectSubtitleClips(project))
			: undefined;
	return applyTask(project, () =>
		editTranslations(
			project,
			'apply advanced translation trim',
			[edition.name],
			validVerses
				.flatMap((v) => v.candidate.subtitles)
				.map((c) => (live ? live(c) : c))
				.filter((c): c is SubtitleClip => !!c),
			() => {
				const report = applyAdvancedTrimValidationSuccessInternal(edition, validVerses, live);
				if (report.appliedSegments || report.erroredSegments)
					project.content.projectTranslation.updateProjectPercentage(project, edition);
				return report;
			}
		)
	);
}

/**
 * Applique les trims IA valides sans creer directement d'entree d'historique.
 *
 * @param {Edition} edition Edition de traduction a modifier.
 * @param {AdvancedTrimValidationSuccess[]} validVerses Versets valides renvoyes par la validation.
 * @param {(code: string) => void} [preview] Simuler sur des copies et signaler les incohérences.
 * @param {(clip: SubtitleClip) => SubtitleClip | undefined} [live] Cibles encore présentes.
 * @returns {AdvancedTrimApplyReport} Rapport d'application des trims.
 */
function applyAdvancedTrimValidationSuccessInternal(
	edition: Edition,
	validVerses: AdvancedTrimValidationSuccess[],
	live?: (clip: SubtitleClip) => SubtitleClip | undefined,
	preview?: (code: string) => void
): AdvancedTrimApplyReport {
	let appliedSegments = 0;
	let alignedSegments = 0;
	let erroredSegments = 0;
	let alignedVerses = 0;
	let erroredVerses = 0;
	const errors: string[] = [];

	for (const success of validVerses) {
		// Les candidats peuvent avoir été préparés bien avant le lancement du traitement.
		if (!live && !preview)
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
		let rejected = 0;
		const resultTextByIndex = new Map(
			success.result.segments.map((segment) => [segment.i, segment] as const)
		);

		for (let index = 0; index < success.candidate.subtitles.length; index++) {
			const initial = success.candidate.subtitles[index];
			const subtitle = live ? live(initial) : initial;
			if (!subtitle) {
				verseTranslations[index] = null;
				continue;
			}
			let verseTranslation = subtitle.translations[edition.name] as VerseTranslation;
			if (preview && verseTranslation) {
				const copy = new VerseTranslation(verseTranslation.text, verseTranslation.status);
				copy.copySelectionFrom(verseTranslation);
				verseTranslation = copy;
			}
			verseTranslations[index] = verseTranslation ?? null;
			if (!aiSegmentIndexes.has(index)) continue;

			const result = resultTextByIndex.get(index);
			const nextText = result?.text;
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
			// Vérifier les bornes sur une copie avant de toucher au texte ou aux annotations.
			const span = new VerseTranslation(nextText, 'to review');
			span.startWordIndex = offset;
			if (result?.start !== undefined) {
				span.startWordIndex = result.start;
				span.endWordIndex = result.start + getTranslationTrimUnits(nextText).length - 1;
			} else {
				const previous = verseTranslations[index - 1];
				const next = success.candidate.segments[index + 1];
				if (
					previous &&
					!previous.isBruteForce &&
					subtitle.startWordIndex > success.candidate.subtitles[index - 1].endWordIndex
				)
					span.startWordIndex = previous.endWordIndex + 1;
				else if (next?.lockedRange && next.subtitle.startWordIndex > subtitle.endWordIndex)
					span.startWordIndex = Math.max(
						0,
						next.lockedRange[0] - getTranslationTrimUnits(nextText).length
					);
				span.tryRecalculateTranslationIndexes(source);
			}
			const original = sliceTranslationTrimUnits(source, span.startWordIndex, span.endWordIndex);
			if (
				span.isBruteForce ||
				!original ||
				trimComparisonKey(original) !== trimComparisonKey(nextText)
			) {
				preview?.('trim_disconnected');
				verseTranslation.status = 'ai error';
				rejected++;
				verseTranslations[index] = null;
				errors.push(
					get(LL).translations.aiResponseErrors.disconnected({
						verse: success.candidate.verseKey,
						index: String(index + 1),
						notice: get(LL).translations.aiResponseErrors.review({ label: 'AI Error' })
					})
				);
				continue;
			}
			verseTranslation.setTextAndClearInlineStyles(original);
			verseTranslation.manuallyEdited = false;
			verseTranslation.isBruteForce = false;
			verseTranslation.startWordIndex = span.startWordIndex;
			verseTranslation.endWordIndex = span.endWordIndex;
			if (exact) {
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

		const ruleReport = collectAdvancedTrimRuleErrors(
			success.candidate,
			verseTranslations,
			aiSegmentIndexes,
			'AI Error',
			preview
		);
		const { erroredIndexes, remapFailedIndexes } = ruleReport;

		for (let index = 0; index < success.candidate.subtitles.length; index++) {
			const verseTranslation = verseTranslations[index];
			if (!verseTranslation || !aiSegmentIndexes.has(index)) continue;

			verseTranslation.publication = undefined;
			if (erroredIndexes.has(index)) {
				verseTranslation.isBruteForce = remapFailedIndexes.has(index);
				verseTranslation.status = 'ai error';
				erroredSegments++;
			} else {
				const ref = success.publication?.[index];
				if (
					ref &&
					ref.start === verseTranslation.startWordIndex &&
					ref.end === verseTranslation.endWordIndex
				)
					verseTranslation.publication = ref;
				verseTranslation.status = success.fromCommunity ? 'community' : 'ai trimmed';
				verseTranslation.reviewReason = '';
				alignedSegments++;
			}
		}

		erroredSegments += rejected;
		if (erroredIndexes.size > 0 || rejected > 0) {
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
	return editTranslations(project, 'mark invalid translation trims', [edition.name], [], () => {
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

			if (verseTranslation.isBruteForce) continue;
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
