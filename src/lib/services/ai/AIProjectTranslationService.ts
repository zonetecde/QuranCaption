import { retained, applyTask } from '$lib/editor/session/taskLocks';
import { assertTranslationsUnlocked } from '$lib/editor/translations/translationEdits';
import { requestSpeech } from '../providers/speech';
import type { RequestOptions } from '../providers/request';
import type { Project } from '$lib/classes/project/Project';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { getProjectSession, projectChanged, taskTargets } from '$lib/editor/session/projectSession';
import type {
	AITranslationSettings,
	IslamicTermTranslationMode
} from '$lib/classes/settings/Settings.svelte';
import { get } from 'svelte/store';
import LL, { locale } from '$lib/i18n/i18n-svelte';

import type { Edition } from '$lib/classes/translations/Edition';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import {
	getTranslationTrimUnits,
	sliceTranslationTrimUnits,
	type QuranTranslationSegment,
	type SpeechTranslation
} from '$lib/classes/translations/Translation.svelte';
import MinimalQuranProvider from '$lib/services/quran/MinimalQuranProvider';
import {
	isCompleteQuranOnlySubtitle,
	referenceKey,
	type QuranPart,
	type CitationPart
} from '$lib/core/speechParts';
import { WbwTranslationService } from '$lib/services/translations/WbwTranslationService';
import type { AIReasoningEffort } from '$lib/services/ai/AIReasoning';

import { getAiBatchLimits } from './AiBatchSettings';
const CONTEXT_CLIP_COUNT = 10;
const MAX_CONTEXT_CHARACTERS = 12000;

export type AIProjectTranslationOptions = {
	retryErrors: boolean;
	overwriteAiTranslated: boolean;
	overwriteReviewed: boolean;
	overwriteManualQuran: boolean;
};

export type AIProjectTranslationInputItem = {
	i: number;
	editable: boolean;
	durationMs: number;
	pauseBeforeMs: number;
	contextGapBefore?: boolean;
	parts: (AIProjectTranslationAnchorPayload | { k: 't'; i: number; s: string })[];
	t?: string;
};

export type AIProjectTranslationAnchorPayload = {
	i: string;
	k: 'c' | 'q';
	s: string;
	r?: string;
	f?: boolean;
	l?: boolean;
	a?: string;
	u?: string[];
	w?: string[];
	t?: string;
};

export type AIProjectTranslationBatch = {
	batchId: string;
	candidates: AIProjectTranslationCandidate[];
	beforeSubtitleIds: number[];
	afterSubtitleIds: number[];
	request: {
		language?: string;
		timeline: AIProjectTranslationInputItem[];
	};
	wordCount: number;
};

export type AIProjectTranslationBatchResponse = {
	batchId: string;
	rawText: string;
	parsed: unknown;
	usage?: {
		inputTokens?: number;
		outputTokens?: number;
		totalTokens?: number;
		reasoningTokens?: number;
	};
};

type AIProjectTranslationQuranExpectation = {
	anchor: QuranPart;
	unitCount: number;
	locked: boolean;
	fullVerse: boolean;
	resetToFullVerse: boolean;
};

export type AIProjectTranslationCandidate = {
	subtitle: SpeechClip;
	translation: SpeechTranslation;
	anchors: AIProjectTranslationAnchorPayload[];
	textIds: string[];
	quranExpectations: AIProjectTranslationQuranExpectation[];
	wordCount: number;
	snapshot: string;
};

export type AIProjectTranslationSuccess = {
	candidate: AIProjectTranslationCandidate;
	partTexts: Record<string, string>;
	quranRanges: Record<string, { startUnitIndex: number; endUnitIndex: number }>;
	reviewReason?: string;
};

export type AIProjectTranslationValidationReport = {
	validItems: AIProjectTranslationSuccess[];
	errors: string[];
};

export type AIProjectTranslationApplyReport = {
	appliedSubtitles: number;
	reviewSubtitles: number;
};

/**
 * @param {Project} project Projet de discours.
 * @returns {SpeechClip[]} Segments traduisibles sans silences.
 */
function speechClips(project: Project): SpeechClip[] {
	return getSpeechTrack(project).clips.filter(
		(clip): clip is SpeechClip => clip instanceof SpeechClip
	);
}

/**
 * Compte grossièrement les mots d'un texte pour limiter la taille des batches.
 * @param {string} text Texte source.
 * @returns {number} Nombre minimal de mots comptabilisés.
 */
function countWords(text: string): number {
	return Math.max(1, text.trim().split(/\s+/u).filter(Boolean).length);
}

/**
 * Compte les mots source utilisés pour découper un sous-titre de traduction IA.
 * @param {SpeechClip} subtitle Sous-titre à inclure dans un batch.
 * @returns {number} Nombre de mots pris en compte pour le découpage.
 */
function getTranslationBatchWordCount(subtitle: SpeechClip): number {
	return countWords(
		subtitle.parts
			.map((part) => (part.type === 'quran' ? referenceKey(part.reference) : part.text))
			.join(' ')
	);
}

/**
 * Indique si une traduction doit être traitée selon les options choisies.
 * @param {SpeechTranslation} translation Traduction existante.
 * @param {AIProjectTranslationOptions} options Options du workflow.
 * @returns {boolean} `true` lorsque le sous-titre doit être envoyé à l'IA.
 */
function shouldTranslate(
	translation: SpeechTranslation,
	options: AIProjectTranslationOptions
): boolean {
	if (translation.status === 'to translate') return true;
	if (translation.status === 'to review' && translation.reviewReason) return true;
	if (translation.status === 'error' || translation.status === 'ai error')
		return options.retryErrors;
	if (translation.status === 'ai translated') return options.overwriteAiTranslated;
	if (translation.status === 'reviewed') return options.overwriteReviewed;
	return options.overwriteReviewed;
}

/**
 * Retourne les sous-titres éligibles dans l'ordre de la timeline.
 * @param {Project} project Projet de discours.
 * @param {Edition} edition Langue cible.
 * @param {AIProjectTranslationOptions} options Options du workflow.
 * @returns {SpeechClip[]} Sous-titres à traduire.
 */
export function getEligibleAIProjectTranslationSubtitles(
	project: Project,
	edition: Edition,
	options: AIProjectTranslationOptions
): SpeechClip[] {
	return speechClips(project)
		.filter((subtitle) => {
			const translation = subtitle.translations[edition.name];
			if (!translation) return false;
			const complete = project.content.projectTranslation.hasSpeechTranslation(
				edition,
				subtitle,
				translation
			);
			if (isCompleteQuranOnlySubtitle(subtitle.parts) && complete) return false;
			if (!complete && (translation.isStatusComplete() || translation.status === 'ai translated'))
				return true;
			return Boolean(translation && shouldTranslate(translation, options));
		})
		.sort((left, right) => left.startTime - right.startTime);
}

/**
 * Construit une lecture linéaire des blocs source avec leur durée et leur pause précédente.
 * @param {Project} project Projet de discours.
 * @param {SpeechClip} subtitle Sous-titre de contexte.
 * @param {Edition} edition Langue cible.
 * @param {number} index Index chronologique local au batch.
 * @param {SpeechClip | undefined} previous Sous-titre précédent dans la timeline.
 * @param {AIProjectTranslationCandidate | undefined} candidate Candidat modifiable éventuel.
 * @returns {AIProjectTranslationInputItem} Blocs ordonnés et contexte non modifiable éventuel.
 */
function buildContextItem(
	project: Project,
	subtitle: SpeechClip,
	edition: Edition,
	index: number,
	previous?: SpeechClip,
	candidate?: AIProjectTranslationCandidate
): AIProjectTranslationInputItem {
	const translation = subtitle.translations[edition.name];
	// Les indices compacts n'existent que dans la requête. Chaque réponse retrouve les identités capturées dans le candidat.
	let slot = 0;
	let anchorIndex = 0;
	const parts: AIProjectTranslationInputItem['parts'] = subtitle.parts.map((part) => {
		if (part.type === 'text') return { k: 't', i: slot++, s: part.text };
		const i = part.type + '-' + anchorIndex;
		const payload = candidate?.anchors[anchorIndex];
		anchorIndex++;
		if (payload) return { ...payload, i };
		if (part.type === 'citation') return { k: 'c', i, s: part.text };
		const { surah, verse, startWord, endWord } = part.reference;
		return {
			i,
			k: 'q',
			s:
				MinimalQuranProvider.getVerseSlice(
					surah,
					verse,
					(startWord ?? 1) - 1,
					(endWord ?? Number.MAX_SAFE_INTEGER) - 1
				) ?? referenceKey(part.reference)
		};
	});
	return {
		i: index,
		editable: Boolean(candidate),
		durationMs: subtitle.endTime - subtitle.startTime,
		pauseBeforeMs: previous
			? Math.max(0, subtitle.startTime - previous.endTime)
			: subtitle.startTime,
		parts,
		...(!candidate
			? {
					t: translation
						? project.content.projectTranslation.resolveStructuredTranslationText(
								edition,
								subtitle,
								translation
							)
						: ''
				}
			: {})
	};
}

/**
 * Retourne les réglages Quran persistants d'une ancre sans modifier l'état.
 * @param {SpeechTranslation} translation Traduction du sous-titre.
 * @param {QuranPart} anchor Ancre Quran.
 * @param {number} unitCount Nombre d'unités de la traduction Quran.
 * @returns {QuranTranslationSegment} Réglages normalisés.
 */
function getQuranSettings(
	translation: SpeechTranslation,
	anchor: QuranPart,
	unitCount: number
): QuranTranslationSegment {
	return translation.getQuranSegment(anchor.id, Math.max(0, unitCount - 1));
}

/**
 * Construit le payload d'une ancre Quran ou citation.
 * @param {Project} project Projet de discours.
 * @param {QuranPart | CitationPart} anchor Ancre source.
 * @param {SpeechTranslation} translation Traduction existante.
 * @param {Edition} edition Langue cible.
 * @param {AIProjectTranslationOptions} options Options du workflow.
 * @returns {Promise<{ payload: AIProjectTranslationAnchorPayload; expectation?: AIProjectTranslationQuranExpectation }>} Payload et attente Quran éventuelle.
 */
async function buildAnchorPayload(
	project: Project,
	anchor: QuranPart | CitationPart,
	translation: SpeechTranslation,
	edition: Edition,
	options: AIProjectTranslationOptions
): Promise<{
	payload: AIProjectTranslationAnchorPayload;
	expectation?: AIProjectTranslationQuranExpectation;
}> {
	if (anchor.type === 'citation') {
		return {
			payload: {
				i: anchor.id,
				k: 'c',
				s: anchor.text
			}
		};
	}

	const reference = anchor.reference;
	const verseKey = `${reference.surah}:${reference.verse}`;
	const original =
		project.content.projectTranslation.versesTranslations[edition.name]?.[verseKey] ?? '';
	const units = getTranslationTrimUnits(original).map((unit) => unit.text);
	const fullVerse = reference.startWord === null || reference.endWord === null;
	const settings = getQuranSettings(translation, anchor, units.length);
	const locked =
		fullVerse || (settings.isBruteForce && !options.overwriteManualQuran) || units.length === 0;
	const startWordIndex = Math.max(0, (reference.startWord ?? 1) - 1);
	const endWordIndex = Math.max(
		startWordIndex,
		(reference.endWord ?? reference.startWord ?? 1) - 1
	);
	const arabic =
		MinimalQuranProvider.getVerseSlice(
			reference.surah,
			reference.verse,
			startWordIndex,
			fullVerse ? Number.MAX_SAFE_INTEGER : endWordIndex
		) ?? '';
	const wbw =
		fullVerse || locked
			? []
			: await WbwTranslationService.getWordsForRange(
					'en',
					reference.surah,
					reference.verse,
					startWordIndex,
					endWordIndex
				).catch(() => []);

	return {
		payload: {
			i: anchor.id,
			k: 'q',
			s: referenceKey(reference),
			r: verseKey,
			f: fullVerse,
			l: locked,
			a: arabic,
			u: units,
			w: wbw,
			...(locked
				? {
						t:
							settings.isBruteForce && (!options.overwriteManualQuran || units.length === 0)
								? settings.manualText
								: sliceTranslationTrimUnits(
										original,
										fullVerse ? 0 : settings.startUnitIndex,
										fullVerse ? Math.max(0, units.length - 1) : settings.endUnitIndex
									)
					}
				: {})
		},
		expectation: {
			anchor,
			unitCount: units.length,
			locked,
			fullVerse,
			resetToFullVerse: fullVerse && options.overwriteManualQuran && units.length > 0
		}
	};
}

/**
 * Construit un candidat structuré pour un sous-titre.
 * @param {Project} project Projet de discours.
 * @param {SpeechClip} subtitle Sous-titre source.
 * @param {Edition} edition Langue cible.
 * @param {AIProjectTranslationOptions} options Options du workflow.
 * @returns {Promise<AIProjectTranslationCandidate>} Candidat prêt à être batché.
 */
async function buildCandidate(
	project: Project,
	subtitle: SpeechClip,
	edition: Edition,
	options: AIProjectTranslationOptions
): Promise<AIProjectTranslationCandidate> {
	const translation = subtitle.translations[edition.name];
	const snapshot = JSON.stringify([
		subtitle.parts,
		subtitle.startTime,
		subtitle.endTime,
		translation
	]);
	const builtAnchors = await Promise.all(
		subtitle.parts
			.filter((part) => part.type !== 'text')
			.map((anchor) => buildAnchorPayload(project, anchor, translation, edition, options))
	);
	const quranExpectations = builtAnchors.flatMap((entry) =>
		entry.expectation ? [entry.expectation] : []
	);
	return {
		subtitle,
		translation,
		snapshot,
		anchors: builtAnchors.map(({ payload }) => payload),
		textIds: subtitle.parts.filter((part) => part.type === 'text').map((part) => part.id),
		quranExpectations,
		wordCount: getTranslationBatchWordCount(subtitle)
	};
}

/**
 * Construit les batches de traduction avec un contexte local avant et après.
 * @param {Project} project Projet de discours.
 * @param {AITranslationSettings} providerSettings Paramètres IA au lancement.
 * @param {Edition} edition Langue cible.
 * @param {AIProjectTranslationOptions} options Options du workflow.
 * @param {RequestOptions} task Annulation ou révision périmée pendant la préparation des versets.
 * @returns {Promise<AIProjectTranslationBatch[]>} Batches séquentiels prêts à être envoyés.
 */
export async function buildAIProjectTranslationBatches(
	project: Project,
	providerSettings: AITranslationSettings,
	edition: Edition,
	options: AIProjectTranslationOptions,
	task: RequestOptions = {}
): Promise<AIProjectTranslationBatch[]> {
	assertTranslationsUnlocked(project, [edition.name]);
	const limits = getAiBatchLimits(providerSettings, true);
	await Promise.all([
		MinimalQuranProvider.prefetch(),
		project.content.projectTranslation.prepareSpeechReferences(
			project,
			[edition],
			task,
			options.overwriteManualQuran
		)
	]);
	const subtitles = getEligibleAIProjectTranslationSubtitles(project, edition, options);
	assertTranslationsUnlocked(project, [edition.name]);
	const candidates = await Promise.all(
		subtitles.map((subtitle) => buildCandidate(project, subtitle, edition, options))
	);
	const allSubtitles = [...speechClips(project)].sort(
		(left, right) => left.startTime - right.startTime
	);
	const batches: AIProjectTranslationBatch[] = [];
	let current: AIProjectTranslationCandidate[] = [];
	let currentWords = 0;
	let currentCharacters = 0;
	const positions = new Map(allSubtitles.map((subtitle, index) => [subtitle.id, index]));

	/** Enregistre le passage courant avec son contexte chronologique borné. @returns {void} */
	const pushCurrent = (): void => {
		if (current.length === 0) return;
		const firstIndex = positions.get(current[0].subtitle.id)!;
		const lastIndex = positions.get(current[current.length - 1].subtitle.id)!;
		const candidateBySubtitle = new Map(
			current.map((candidate) => [candidate.subtitle.id, candidate])
		);
		const included = new Set(current.map(({ subtitle }) => positions.get(subtitle.id)!));
		let contextCharacters = 0;
		const contextBudget = Math.min(
			MAX_CONTEXT_CHARACTERS,
			Math.max(0, limits.characters - currentCharacters)
		);
		// Répartit le contexte autour de chaque cible, en privilégiant les voisins immédiats.
		for (let distance = 1; distance <= CONTEXT_CLIP_COUNT; distance++) {
			for (const { subtitle } of current) {
				const position = positions.get(subtitle.id)!;
				for (const index of [position - distance, position + distance]) {
					if (!allSubtitles[index] || included.has(index)) continue;
					const length = JSON.stringify(
						buildContextItem(project, allSubtitles[index], edition, 0)
					).length;
					if (length > MAX_CONTEXT_CHARACTERS / 2 || contextCharacters + length > contextBudget)
						continue;
					included.add(index);
					contextCharacters += length;
				}
			}
		}
		const indexes = [...included].sort((a, b) => a - b);
		const timeline = indexes.map((position, index) => ({
			...buildContextItem(
				project,
				allSubtitles[position],
				edition,
				index,
				allSubtitles[position - 1],
				candidateBySubtitle.get(allSubtitles[position].id)
			),
			...(index > 0 && position > indexes[index - 1] + 1 ? { contextGapBefore: true } : {})
		}));
		batches.push({
			batchId: `project-translation-${batches.length + 1}-${current[0].subtitle.id}`,
			candidates: current,
			beforeSubtitleIds: indexes
				.filter((index) => index < firstIndex)
				.map((index) => allSubtitles[index].id),
			afterSubtitleIds: indexes
				.filter((index) => index > lastIndex)
				.map((index) => allSubtitles[index].id),
			request: { language: get(locale), timeline },
			wordCount: currentWords
		});
		current = [];
		currentWords = 0;
		currentCharacters = 0;
	};

	for (const candidate of candidates) {
		const previous = current.at(-1);
		const candidateCharacters = JSON.stringify(
			buildContextItem(project, candidate.subtitle, edition, 0, undefined, candidate)
		).length;
		const naturalBoundary =
			previous &&
			currentWords >= limits.words * 0.9 &&
			(/[.!?؟。！？」»]\s*$/u.test(previous.subtitle.text) ||
				candidate.subtitle.startTime - previous.subtitle.endTime >= 1200);
		if (
			current.length > 0 &&
			(currentWords + candidate.wordCount > limits.words ||
				naturalBoundary ||
				currentCharacters + candidateCharacters > limits.characters)
		) {
			pushCurrent();
		}
		current.push(candidate);
		currentWords += candidate.wordCount;
		currentCharacters += candidateCharacters;
	}
	pushCurrent();
	return batches;
}

/**
 * Écarte les délimiteurs réservés du protocole de génération.
 * @param {unknown} value Valeur brute.
 * @returns {value is string} `true` pour une chaîne sûre.
 */
function isSafeGeneratedText(value: unknown): value is string {
	return typeof value === 'string' && !value.includes('{{') && !value.includes('}}');
}

/**
 * Valide strictement la réponse d'un batch de traduction.
 * @param {AIProjectTranslationBatch} batch Batch source.
 * @param {unknown} parsed Réponse JSON brute.
 * @returns {AIProjectTranslationValidationReport} Éléments sûrs et erreurs.
 */
export function validateAIProjectTranslationBatch(
	batch: AIProjectTranslationBatch,
	parsed: unknown
): AIProjectTranslationValidationReport {
	const validItems: AIProjectTranslationSuccess[] = [];
	const errors: string[] = [];
	const copy = get(LL).translations.aiResponseErrors;
	if (!parsed || typeof parsed !== 'object') {
		return { validItems, errors: [copy.notObject()] };
	}
	const rawItems = (parsed as Record<string, unknown>).i;
	if (!Array.isArray(rawItems)) {
		return { validItems, errors: [copy.missingItems()] };
	}
	const editableItems = batch.request.timeline.filter((item) => item.editable);
	const candidateById = new Map(
		editableItems.map((item, index) => [item.i, batch.candidates[index]])
	);
	const promptIdByCandidate = new Map(
		batch.candidates.map((candidate, index) => [candidate, editableItems[index]?.i])
	);
	const seenIds = new Set<number>();

	for (const rawItem of rawItems) {
		if (!rawItem || typeof rawItem !== 'object') {
			errors.push(copy.invalidItem());
			continue;
		}
		const item = rawItem as Record<string, unknown>;
		const id = Number(item.i);
		const candidate = candidateById.get(id);
		if (!Number.isInteger(id) || !candidate || seenIds.has(id)) {
			errors.push(copy.unexpectedId({ id: String(item.i) }));
			continue;
		}
		seenIds.add(id);
		const issue = item.issue === undefined ? '' : item.issue;
		if (typeof issue !== 'string' || issue.length > 2000) {
			errors.push(copy.invalidItem());
			continue;
		}
		const freeTexts = item.f;
		if (
			!Array.isArray(freeTexts) ||
			freeTexts.length !== candidate.textIds.length ||
			!freeTexts.every(isSafeGeneratedText) ||
			candidate.textIds.some(
				(id, i) =>
					!freeTexts[i].trim() &&
					candidate.subtitle.parts.some(
						(part) => part.id === id && part.type === 'text' && part.text.trim()
					)
			)
		) {
			errors.push(copy.invalidFreeTexts({ id }));
			continue;
		}

		const anchorIds = new Map(
			candidate.anchors.map((anchor, index) => [
				(anchor.k === 'c' ? 'citation-' : 'quran-') + index,
				anchor.i
			])
		);
		const citationCount = candidate.anchors.filter((anchor) => anchor.k === 'c').length;
		const citationValues = item.c ?? (citationCount === 0 ? [] : null);
		if (!Array.isArray(citationValues)) {
			errors.push(copy.invalidCitation({ id }));
			continue;
		}
		const citations: Record<string, string> = {};
		let invalid = false;
		for (const value of citationValues) {
			if (!value || typeof value !== 'object') {
				invalid = true;
				break;
			}
			const record = value as Record<string, unknown>;
			const citationId =
				typeof record.i === 'string' && record.i.startsWith('citation-')
					? anchorIds.get(record.i)
					: undefined;
			const text = record.t;
			if (
				!citationId ||
				citations[citationId] !== undefined ||
				!isSafeGeneratedText(text) ||
				text.trim().length === 0
			) {
				invalid = true;
				break;
			}
			citations[citationId] = text.trim();
		}
		if (invalid || Object.keys(citations).length !== citationCount) {
			errors.push(copy.citationMismatch({ id }));
			continue;
		}
		// Les marqueurs d'incertitude usuels ne doivent jamais devenir du texte vidéo.
		if (
			[...freeTexts, ...Object.values(citations)].some((text) =>
				/\[\s*(?:unclear(?: phrase| text| passage)?|inaudible|unintelligible|phrase peu claire|passage incompréhensible|unverständlich|unklare (?:phrase|stelle)|frase poco clara|ininteligible|غير واضح|عبارة غير واضحة)\s*\]/iu.test(
					text
				)
			)
		) {
			validItems.push({
				candidate,
				partTexts: {},
				quranRanges: {},
				reviewReason: get(LL).translations.aiTranslationUnclearOutput()
			});
			continue;
		}

		const expectedRanges = candidate.quranExpectations.filter((expectation) => !expectation.locked);
		const rawRanges = item.q ?? (expectedRanges.length === 0 ? [] : null);
		if (!Array.isArray(rawRanges)) {
			errors.push(copy.invalidQuranRange({ id }));
			continue;
		}
		const quranRanges: Record<string, { startUnitIndex: number; endUnitIndex: number }> = {};
		for (const value of rawRanges) {
			if (!value || typeof value !== 'object') {
				invalid = true;
				break;
			}
			const record = value as Record<string, unknown>;
			const anchorId = typeof record.i === 'string' ? anchorIds.get(record.i) : undefined;
			const expectation = expectedRanges.find((entry) => entry.anchor.id === anchorId);
			const start = Number(record.s);
			const end = Number(record.e);
			if (
				!anchorId ||
				!expectation ||
				quranRanges[anchorId] !== undefined ||
				!Number.isInteger(start) ||
				!Number.isInteger(end) ||
				start < 0 ||
				end < start ||
				end >= expectation.unitCount
			) {
				invalid = true;
				break;
			}
			quranRanges[anchorId] = { startUnitIndex: start, endUnitIndex: end };
		}
		if (invalid || Object.keys(quranRanges).length !== expectedRanges.length) {
			errors.push(copy.quranRangeMismatch({ id }));
			continue;
		}

		validItems.push({
			candidate,
			partTexts: {
				...Object.fromEntries(candidate.textIds.map((id, i) => [id, freeTexts[i]])),
				...citations
			},
			quranRanges,
			...(issue.trim() ? { reviewReason: issue.trim() } : {})
		});
	}

	for (const candidate of batch.candidates) {
		const promptId = promptIdByCandidate.get(candidate);
		if (promptId === undefined || !seenIds.has(promptId)) {
			errors.push(copy.missingSubtitle({ id: candidate.subtitle.id }));
		}
	}
	return { validItems, errors };
}

/**
 * Résout un résultat IA en texte lisible pour servir de contexte au batch suivant.
 * @param {Project} project Projet de discours.
 * @param {Edition} edition Langue cible.
 * @param {AIProjectTranslationSuccess} success Résultat validé.
 * @returns {string} Traduction résolue sans marqueurs visibles.
 */
export function resolveAIProjectTranslationSuccessContext(
	project: Project,
	edition: Edition,
	success: AIProjectTranslationSuccess
): string {
	if (success.reviewReason) return '';
	const draft = success.candidate.translation.clone();
	updateTranslatedParts(draft, success);
	return project.content.projectTranslation.resolveStructuredTranslationText(
		edition,
		success.candidate.subtitle,
		draft
	);
}

/**
 * Applique la même projection à l'aperçu et au résultat confirmé. Seules les
 * portions dont les mots changent doivent perdre leurs indices de style ou de calage.
 * @param {SpeechTranslation} translation Copie de prévisualisation ou traduction du montage.
 * @param {AIProjectTranslationSuccess} success Réponse reliée aux identifiants d'origine.
 * @returns {void}
 */
function updateTranslatedParts(
	translation: SpeechTranslation,
	success: AIProjectTranslationSuccess
): void {
	for (const [id, text] of Object.entries(success.partTexts)) {
		const part = translation.textPart(id);
		if (part.text === text) continue;
		part.text = text;
		delete part.inlineStyleRuns;
		delete part.wbwRanges;
	}
	for (const expectation of success.candidate.quranExpectations) {
		const { id } = expectation.anchor;
		if (expectation.resetToFullVerse) {
			if (translation.quranPart(id).selection) translation.parts[id] = { type: 'quran' };
			continue;
		}
		const range = success.quranRanges[id];
		if (!range) continue;
		const settings = translation.getOrCreateQuranSegment(
			id,
			Math.max(0, expectation.unitCount - 1)
		);
		if (
			settings.startUnitIndex !== range.startUnitIndex ||
			settings.endUnitIndex !== range.endUnitIndex ||
			settings.isBruteForce
		) {
			delete translation.parts[id].inlineStyleRuns;
			delete translation.parts[id].wbwRanges;
		}
		Object.assign(settings, range, { isBruteForce: false, manualText: '' });
	}
}

/**
 * Réinitialise les réglages manuels des occurrences Quran couvrant un verset complet.
 * @param {Project} project Projet de discours.
 * @param {Edition} edition Langue cible.
 * @param {Set<SpeechClip>} excluded Sous-titres signalés dont la traduction doit rester intacte.
 * @returns {void}
 */
function resetFullVerseQuranTranslations(
	project: Project,
	edition: Edition,
	excluded: Set<SpeechClip>
): void {
	for (const subtitle of speechClips(project)) {
		if (excluded.has(subtitle)) continue;
		const translation = subtitle.translations[edition.name];
		if (!translation) continue;
		if (!isCompleteQuranOnlySubtitle(subtitle.parts)) continue;
		const part = subtitle.parts.find((part) => part.type === 'quran')!;
		if (
			!translation.quranPart(part.id).selection ||
			!project.content.projectTranslation.versesTranslations[edition.name]?.[
				referenceKey(part.reference)
			]
		)
			continue;
		translation.parts[part.id] = { type: 'quran' };
		translation.status = 'completed by default';
	}
}

/**
 * Applique tous les résultats validés dans une unique entrée undo/redo.
 * @param {Project} project Projet de discours.
 * @param {Edition} edition Langue cible.
 * @param {AIProjectTranslationSuccess[]} successes Résultats validés.
 * @param {AIProjectTranslationOptions} options Options d'écrasement du workflow.
 * @param {AIProjectTranslationCandidate[]} failures Traductions invalides à marquer en erreur.
 * @returns {AIProjectTranslationApplyReport} Rapport d'application.
 */
export function applyAIProjectTranslationResults(
	project: Project,
	edition: Edition,
	successes: AIProjectTranslationSuccess[],
	options: AIProjectTranslationOptions = {
		retryErrors: true,
		overwriteAiTranslated: false,
		overwriteReviewed: false,
		overwriteManualQuran: false
	},
	failures: AIProjectTranslationCandidate[] = []
): AIProjectTranslationApplyReport {
	const { history } = getProjectSession(project);
	const available = new Set(speechClips(project));
	const background = retained(project.detail.id) === project;
	if (background) {
		const clips = taskTargets(project, available);
		/** @param {AIProjectTranslationCandidate} candidate Passage initial. @returns {boolean} Cible toujours présente. */
		function resolve(candidate: AIProjectTranslationCandidate) {
			const subtitle = clips(candidate.subtitle);
			const translation = subtitle?.translations[edition.name];
			if (!subtitle || !translation) return false;
			candidate.subtitle = subtitle;
			candidate.translation = translation as SpeechTranslation;
			return true;
		}
		successes = successes.filter((s) => resolve(s.candidate));
		failures = failures.filter(resolve);
	}
	assertTranslationsUnlocked(project, [edition.name]);
	if (
		!background &&
		[...successes.map(({ candidate }) => candidate), ...failures].some(
			(candidate) =>
				!available.has(candidate.subtitle) ||
				candidate.subtitle.translations[edition.name] !== candidate.translation ||
				candidate.snapshot !==
					JSON.stringify([
						candidate.subtitle.parts,
						candidate.subtitle.startTime,
						candidate.subtitle.endTime,
						candidate.translation
					])
		)
	) {
		throw new Error(get(LL).translations.aiTranslationSourceChanged());
	}
	return applyTask(project, () =>
		history.track('apply AI project translation', () => {
			const reviews = successes.filter((success) => success.reviewReason);
			if (options.overwriteManualQuran)
				resetFullVerseQuranTranslations(
					project,
					edition,
					new Set([
						...reviews.map(({ candidate }) => candidate.subtitle),
						...failures.map((candidate) => candidate.subtitle)
					])
				);
			for (const candidate of failures) candidate.translation.status = 'ai error';
			for (const success of successes) {
				const { candidate } = success;
				if (success.reviewReason && !Object.keys(success.partTexts).length) {
					candidate.translation.status = 'to review';
					candidate.translation.reviewReason = success.reviewReason;
					continue;
				}
				updateTranslatedParts(candidate.translation, success);
				candidate.translation.manuallyEdited = false;
				candidate.translation.status = success.reviewReason
					? 'to review'
					: project.content.projectTranslation.hasSpeechTranslation(
								edition,
								candidate.subtitle,
								candidate.translation
						  )
						? 'ai translated'
						: 'ai error';
				candidate.translation.reviewReason = success.reviewReason ?? '';
			}
			const pendingReviews = speechClips(project).filter(
				(clip) => clip.translations[edition.name]?.status === 'to review'
			);
			if (pendingReviews.length) {
				projectChanged(project, 'translation-review');
				edition.showInTranslationsEditor = true;
			}
			project.content.projectTranslation.updateProjectPercentage(project, edition);
			return {
				appliedSubtitles: successes.length - reviews.length,
				reviewSubtitles: pendingReviews.length
			};
		})
	);
}

/**
 * Exécute un batch de traduction structurée via la commande Tauri.
 * @param {{ apiKey: string; endpoint: string; model: string; reasoningEffort: AIReasoningEffort; thinkingEnabled?: boolean | null; additionalPreferences?: string; useSalawatSymbol?: boolean; targetLanguage: string; islamicTermMode: IslamicTermTranslationMode; batch: AIProjectTranslationBatch }} params Paramètres du provider, terminologie et batch.
 * @param {RequestOptions} options Annulation et révision du projet.
 * @returns {Promise<AIProjectTranslationBatchResponse>} Réponse structurée du backend.
 */
export async function runAIProjectTranslationBatchStreaming(
	params: {
		apiKey: string;
		endpoint: string;
		model: string;
		reasoningEffort: AIReasoningEffort;
		thinkingEnabled?: boolean | null;
		additionalPreferences?: string;
		useSalawatSymbol?: boolean;
		targetLanguage: string;
		islamicTermMode: IslamicTermTranslationMode;
		batch: AIProjectTranslationBatch;
	},
	options: RequestOptions
): Promise<AIProjectTranslationBatchResponse> {
	return (await requestSpeech(
		'run_ai_project_translation_batch_streaming',
		{
			request: {
				apiKey: params.apiKey,
				endpoint: params.endpoint,
				model: params.model,
				reasoningEffort: params.reasoningEffort,
				thinkingEnabled: params.thinkingEnabled ?? null,
				additionalPreferences: params.additionalPreferences ?? '',
				useSalawatSymbol: params.useSalawatSymbol ?? true,
				batchId: params.batch.batchId,
				targetLanguage: params.targetLanguage,
				islamicTermMode: params.islamicTermMode,
				batch: params.batch.request
			}
		},
		options
	)) as AIProjectTranslationBatchResponse;
}
