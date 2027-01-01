import {
	wordTimeMs,
	timelineMsToSeconds,
	timelineSecondsToMs,
	toSeconds,
	durationBetween,
	timelineMs
} from '$lib/core/time';
import { Quran } from '$lib/classes/quran/Quran';
import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type {
	AITranscriptionResult,
	TranscriptWordTiming
} from '$lib/services/speech/transcription';
import {
	sliceWordRuns,
	citationPart,
	quranPart,
	textPart,
	speechText,
	withTextSlots,
	type SpeechPart
} from '$lib/core/speechParts';
import {
	formatTranscriptReferencesForExport,
	getTranscriptReferenceLogicalParts,
	type QuranTranscriptReference,
	type TranscriptReferenceLogicalPart
} from '$lib/services/speech/TranscriptReferenceService';

export type TranscriptBandWordKind = 'plain' | 'citation' | 'quran';

// Provenance du brouillon uniquement, jamais sérialisée avec les nouvelles occurrences.
export const bandFragmentOrigins = new WeakMap<SpeechPart, string>();

export type TranscriptBandWord = {
	id: string;
	text: string;
	startMs: number;
	endMs: number;
	clipId: number | null;
	clipWordIndex: number;
	location?: string;
	confidence?: number;
	estimatedTiming?: boolean;
	partIndex: number;
	source?: SpeechPart;
	partWordIndex: number;
	partWordCount: number;
	kind: TranscriptBandWordKind;
	quranReference: QuranTranscriptReference | null;
	globalIndex: number;
};

export type TranscriptBandSelection = {
	startIndex: number;
	endIndex: number;
	words: TranscriptBandWord[];
	parts: SpeechPart[];
	text: string;
};

type BandClip = Pick<SpeechClip, 'id' | 'startTime' | 'endTime' | 'parts' | 'alignmentMetadata'>;

export type TranscriptBandCache = WeakMap<
	BandClip['parts'],
	Pick<BandClip, 'id' | 'startTime' | 'endTime'> & {
		timings?: TranscriptWordTiming[];
		base?: number;
		words: TranscriptBandWord[];
	}
>;

type MutableTranscriptPart = Omit<TranscriptReferenceLogicalPart, 'wordCount'> & {
	wordCount: number | null;
};

type ResolvedTranscriptPart = Omit<TranscriptReferenceLogicalPart, 'wordCount'> & {
	wordCount: number;
};

/**
 * Résout le nombre de mots couvert par chaque portion structurée.
 *
 * @param {readonly SpeechPart[]} parts Portions du segment.
 * @param {number} totalWordCount Nombre de mots alignés par le moteur vocal.
 * @returns {Promise<ResolvedTranscriptPart[]>} Portions avec un compte de mots exploitable.
 */
async function resolveTranscriptParts(
	parts: readonly SpeechPart[],
	totalWordCount: number
): Promise<ResolvedTranscriptPart[]> {
	const logicalParts = getTranscriptReferenceLogicalParts(parts);
	const resolved: MutableTranscriptPart[] = logicalParts.map((part) => ({
		...part,
		wordCount: part.wordCount
	}));
	const unresolvedQuranParts = resolved.filter(
		(part) => part.wordCount === null && part.quranReference
	);

	if (unresolvedQuranParts.length > 0) {
		try {
			await Quran.load();
			await Promise.all(
				unresolvedQuranParts.map(async (part) => {
					if (!part.quranReference) return;
					const verse = await Quran.getVerse(part.quranReference.surah, part.quranReference.verse);
					if (!verse) return;
					part.wordCount =
						part.quranReference.startWord === null || part.quranReference.endWord === null
							? verse.words.length
							: part.quranReference.endWord - part.quranReference.startWord + 1;
				})
			);
		} catch {
			// Le nombre restant sera réparti sur les portions inconnues ci-dessous.
		}
	}

	const unresolved = resolved.filter((part) => part.wordCount === null);
	const knownWordCount = resolved.reduce((total, part) => total + (part.wordCount ?? 0), 0);
	if (unresolved.length === 1) {
		unresolved[0].wordCount = Math.max(0, totalWordCount - knownWordCount);
	} else if (unresolved.length > 1) {
		let remaining = Math.max(0, totalWordCount - knownWordCount);
		for (const part of unresolved) {
			part.wordCount = remaining;
			remaining = 0;
		}
	}

	let difference =
		totalWordCount - resolved.reduce((total, part) => total + (part.wordCount ?? 0), 0);
	for (let index = resolved.length - 1; index >= 0 && difference !== 0; index -= 1) {
		const part = resolved[index];
		if (difference > 0) {
			part.wordCount = (part.wordCount ?? 0) + difference;
			difference = 0;
			continue;
		}

		const reduction = Math.min(part.wordCount ?? 0, -difference);
		part.wordCount = (part.wordCount ?? 0) - reduction;
		difference += reduction;
	}

	return resolved.map((part) => ({ ...part, wordCount: Math.max(0, part.wordCount ?? 0) }));
}

/**
 * Construit la bande globale de mots alignés du projet, dans l'ordre de l'audio.
 *
 * @param {ReadonlyArray<BandClip>} clips Sous-titres du projet, avec ou sans timestamps WBW.
 * @param {AITranscriptionResult | null} sourceResult Dernier résultat nettoyé éventuel.
 * @param {TranscriptBandCache} [cache] Portions inchangées de cette instance de la bande.
 * @returns {Promise<TranscriptBandWord[]>} Mots aplatis avec timestamps absolus et structure source.
 */
export async function buildTranscriptBandWords(
	clips: ReadonlyArray<BandClip>,
	sourceResult: AITranscriptionResult | null = null,
	cache?: TranscriptBandCache
): Promise<TranscriptBandWord[]> {
	const assignedWords = await buildAssignedTranscriptBandWords(clips, cache);
	if (!sourceResult) return assignedWords;

	const sourceWords = buildRawTranscriptBandWords(sourceResult);
	if (sourceWords.length === 0) return assignedWords;
	// Les deux listes sont triées par début. Garder les mots longs jusqu'à leur fin réelle.
	const active = new Set<TranscriptBandWord>();
	let cursor = 0;
	return sourceWords.map((word, globalIndex) => {
		while (cursor < assignedWords.length && assignedWords[cursor].startMs <= word.endMs + 250)
			active.add(assignedWords[cursor++]);
		for (const candidate of active)
			if (candidate.endMs < word.startMs - 250) active.delete(candidate);
		word.globalIndex = globalIndex;
		return mergeTranscriptBandAssignment(word, active);
	});
}

/**
 * Construit la bande à partir des mots encore présents dans les sous-titres.
 *
 * @param {ReadonlyArray<BandClip>} clips Sous-titres du projet, avec ou sans timestamps WBW.
 * @param {TranscriptBandCache} [cache] Index local par séquence de portions.
 * @returns {Promise<TranscriptBandWord[]>} Mots associés à leurs clips.
 */
async function buildAssignedTranscriptBandWords(
	clips: ReadonlyArray<BandClip>,
	cache?: TranscriptBandCache
): Promise<TranscriptBandWord[]> {
	const orderedClips = clips
		.slice()
		.sort((left, right) => left.startTime - right.startTime || left.id - right.id);
	const words: TranscriptBandWord[] = [];

	for (const clip of orderedClips) {
		const { id, startTime, endTime, alignmentMetadata } = clip;
		const timings = alignmentMetadata?.words;
		const base = alignmentMetadata?.timeFrom;
		const saved = cache?.get(clip.parts);
		if (
			saved &&
			saved.id === id &&
			saved.startTime === startTime &&
			saved.endTime === endTime &&
			saved.timings === timings &&
			saved.base === base
		) {
			for (const word of saved.words) words.push(word);
			continue;
		}
		const first = words.length;
		let sourceWords = clip.alignmentMetadata?.words ?? [];
		const estimatedTiming = sourceWords.length === 0;
		if (estimatedTiming) {
			const text = await formatTranscriptReferencesForExport(clip.parts, 'Plain', false, false);
			const plainWords = text.trim().split(/\s+/u).filter(Boolean);
			const wordDuration =
				toSeconds(durationBetween(timelineMs(clip.startTime), timelineMs(clip.endTime))) /
				plainWords.length;
			sourceWords = plainWords.map((word, index) => ({
				word,
				start: index * wordDuration,
				end: (index + 1) * wordDuration
			}));
		}
		const parts = await resolveTranscriptParts(clip.parts, sourceWords.length);
		const baseTimeS =
			!estimatedTiming && Number.isFinite(clip.alignmentMetadata?.timeFrom)
				? Number(clip.alignmentMetadata?.timeFrom)
				: timelineMsToSeconds(clip.startTime);
		let sourceWordIndex = 0;

		for (const [partIndex, part] of parts.entries()) {
			const kind: TranscriptBandWordKind =
				part.referenceType === 'quran'
					? 'quran'
					: part.referenceType === 'citation'
						? 'citation'
						: 'plain';

			for (let partWordIndex = 0; partWordIndex < part.wordCount; partWordIndex += 1) {
				const sourceWord = sourceWords[sourceWordIndex];
				if (!sourceWord) break;
				const text = sourceWord.word?.trim();
				if (!text) {
					sourceWordIndex += 1;
					continue;
				}

				words.push({
					id: `${clip.id}-${sourceWordIndex}`,
					text,
					startMs: getAbsoluteWordTimeMs(baseTimeS, sourceWord, 'start'),
					endMs: Math.max(
						getAbsoluteWordTimeMs(baseTimeS, sourceWord, 'start') + 1,
						getAbsoluteWordTimeMs(baseTimeS, sourceWord, 'end')
					),
					clipId: clip.id,
					source: part.source,
					clipWordIndex: sourceWordIndex,
					...(estimatedTiming ? { estimatedTiming: true } : {}),
					...(sourceWord.location ? { location: sourceWord.location } : {}),
					...(typeof sourceWord.confidence === 'number'
						? { confidence: sourceWord.confidence }
						: {}),
					partIndex,
					partWordIndex,
					partWordCount: part.wordCount,
					kind,
					quranReference: part.quranReference ?? null,
					globalIndex: -1
				});
				sourceWordIndex += 1;
			}
		}
		cache?.set(clip.parts, { id, startTime, endTime, timings, base, words: words.slice(first) });
	}

	return words
		.sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs)
		.map((word, globalIndex) => ({ ...word, globalIndex }));
}

/**
 * Transforme le résultat nettoyé conservé en mots affichables dans la bande.
 *
 * @param {AITranscriptionResult} result Résultat nettoyé de transcription.
 * @returns {TranscriptBandWord[]} Mots transcrits avec leurs timestamps absolus.
 */
function buildRawTranscriptBandWords(result: AITranscriptionResult): TranscriptBandWord[] {
	const words: TranscriptBandWord[] = [];
	for (const [segmentIndex, segment] of result.segments.entries()) {
		const segmentWords = segment.words ?? [];
		for (const [wordIndex, sourceWord] of segmentWords.entries()) {
			const text = sourceWord.word?.trim();
			if (!Number.isFinite(Number(sourceWord.start)) || !Number.isFinite(Number(sourceWord.end)))
				continue;
			const startMs = Math.round(timelineSecondsToMs(Number(sourceWord.start)));
			const endMs = Math.round(timelineSecondsToMs(Number(sourceWord.end)));
			if (!text || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs)
				continue;

			words.push({
				id: `raw-${segmentIndex}-${wordIndex}`,
				text,
				startMs,
				endMs: Math.max(startMs + 1, endMs),
				clipId: null,
				clipWordIndex: -1,
				partIndex: 0,
				partWordIndex: wordIndex,
				partWordCount: segmentWords.length,
				kind: 'plain',
				quranReference: null,
				...(typeof sourceWord.confidence === 'number' ? { confidence: sourceWord.confidence } : {}),
				globalIndex: -1
			});
		}
	}

	return words.sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
}

/**
 * Rattache un mot brut au sous-titre qui le contient encore, si possible.
 *
 * @param {TranscriptBandWord} sourceWord Mot brut à rattacher.
 * @param {Set<TranscriptBandWord>} assignedWords Mots issus des sous-titres actuels.
 * @returns {TranscriptBandWord} Mot brut enrichi ou marqué comme non assigné.
 */
function mergeTranscriptBandAssignment(
	sourceWord: TranscriptBandWord,
	assignedWords: Set<TranscriptBandWord>
): TranscriptBandWord {
	const sourceText = normalizeTranscriptBandWord(sourceWord.text);
	let assignment: TranscriptBandWord | undefined;
	let bestOverlap = -Infinity;
	let bestDistance = Infinity;
	for (const candidate of assignedWords) {
		const overlap =
			Math.min(sourceWord.endMs, candidate.endMs) - Math.max(sourceWord.startMs, candidate.startMs);
		const distance = Math.min(
			Math.abs(sourceWord.startMs - candidate.startMs),
			Math.abs(sourceWord.endMs - candidate.endMs)
		);
		if (overlap <= 0 && distance > 250) continue;
		if (overlap < bestOverlap || (overlap === bestOverlap && distance >= bestDistance)) continue;
		if (normalizeTranscriptBandWord(candidate.text) !== sourceText) continue;
		assignment = candidate;
		bestOverlap = overlap;
		bestDistance = distance;
	}
	if (!assignment) return sourceWord;

	return {
		...sourceWord,
		clipId: assignment.clipId,
		source: assignment.source,
		clipWordIndex: assignment.clipWordIndex,
		partIndex: assignment.partIndex,
		partWordIndex: assignment.partWordIndex,
		partWordCount: assignment.partWordCount,
		kind: assignment.kind,
		quranReference: assignment.quranReference
	};
}

/**
 * Normalise un mot pour comparer la sortie brute aux mots alignés.
 *
 * @param {string} word Mot à normaliser.
 * @returns {string} Mot comparable sans ponctuation périphérique.
 */
function normalizeTranscriptBandWord(word: string): string {
	return word
		.normalize('NFKC')
		.toLocaleLowerCase()
		.replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '');
}

/**
 * Retourne la plage de mots appartenant à un sous-titre.
 *
 * @param {TranscriptBandWord[]} words Mots aplatis du projet.
 * @param {number | null} clipId Identifiant du sous-titre courant.
 * @returns {{startIndex: number; endIndex: number} | null} Plage inclusive ou `null`.
 */
export function getTranscriptBandClipRange(
	words: TranscriptBandWord[],
	clipId: number | null
): { startIndex: number; endIndex: number } | null {
	if (clipId === null) return null;
	const first = words.find((word) => word.clipId === clipId);
	if (!first) return null;
	return {
		startIndex: first.globalIndex,
		endIndex: words.findLast((word) => word.clipId === clipId)!.globalIndex
	};
}

/**
 * @param {SpeechPart} part Portion du sous-titre.
 * @returns {boolean} Zone libre sans mot dans la bande, éventuellement traduite.
 */
function isEmptySlot(part: SpeechPart): boolean {
	return part.type === 'text' && !part.text.trim();
}

/**
 * Rétablit les zones libres absentes de la bande autour des portions retenues.
 * @param {SpeechPart[]} original Portions du segment édité.
 * @param {SpeechPart[]} selected Portions choisies dans la bande.
 * @returns {SpeechPart[]} Nouvelle séquence avec les zones traduisibles d'origine.
 */
export function keepTextSlots(original: SpeechPart[], selected: SpeechPart[]): SpeechPart[] {
	const indexes = new Map(original.map((part, index) => [part.id, index]));
	const last = new Map(selected.map((part) => [bandFragmentOrigins.get(part) ?? part.id, part]));
	// Deux portions voisines partagent la même zone libre, même si la bande intercale un mot.
	const result = new Set<SpeechPart>();
	for (const part of selected) {
		if (isEmptySlot(part)) continue;
		const id = bandFragmentOrigins.get(part) ?? part.id;
		const index = indexes.get(id);
		if (index !== undefined && id === part.id) {
			let start = index;
			while (start > 0 && isEmptySlot(original[start - 1])) start--;
			for (const slot of original.slice(start, index)) result.add(slot);
		}
		result.add(part);
		if (index !== undefined && last.get(id) === part) {
			let end = index + 1;
			while (end < original.length && isEmptySlot(original[end])) result.add(original[end++]);
		}
	}
	return withTextSlots([...result]);
}

/**
 * Copie une plage de mots avec des identités indépendantes des clips de départ.
 *
 * @param {TranscriptBandWord[]} words Mots aplatis du projet.
 * @param {number} startIndex Index global inclusif de début.
 * @param {number} endIndex Index global inclusif de fin.
 * @param {number|null} [editedClipId] Seul segment dont on peut reprendre les identités.
 * @returns {SpeechPart[]} Contenu de la sélection.
 */
export function serializeTranscriptBandSelection(
	words: TranscriptBandWord[],
	startIndex: number,
	endIndex: number,
	editedClipId?: number | null
): SpeechPart[] {
	const selectedWords = words
		.filter((word) => word.globalIndex >= startIndex && word.globalIndex <= endIndex)
		.sort((left, right) => left.globalIndex - right.globalIndex);
	if (selectedWords.length === 0) return [];

	const groups: TranscriptBandWord[][] = [];
	for (const word of selectedWords) {
		const previousGroup = groups[groups.length - 1];
		const previousWord = previousGroup?.at(-1);
		if (
			previousWord &&
			previousWord.clipId === word.clipId &&
			previousWord.partIndex === word.partIndex &&
			// Une seule plage coranique ne peut représenter ni un saut ni une répétition.
			(word.kind !== 'quran' || word.partWordIndex === previousWord.partWordIndex + 1)
		) {
			previousGroup.push(word);
		} else {
			groups.push([word]);
		}
	}

	const originals = new Set<string>();
	const portions = editedClipId == null ? mergeAdjacentQuranGroups(groups) : groups;
	return withTextSlots(
		portions.map((group) => {
			const first = group[0];
			const part = first.source;
			if (part && first.clipId === editedClipId && !originals.has(part.id)) {
				originals.add(part.id);
				const contiguous = group.every((w, i) => w.partWordIndex === first.partWordIndex + i);
				if (contiguous && group.length === first.partWordCount && first.partWordIndex === 0)
					return JSON.parse(JSON.stringify(part)) as SpeechPart;
				const portion = { ...serializeTranscriptBandGroup(group), id: part.id };
				const runs = part.inlineStyleRuns;
				if (part.type !== 'quran' && runs)
					// Une répétition garde la traduction à relire et déplace les styles avec les mots.
					portion.inlineStyleRuns = contiguous
						? sliceWordRuns(runs, first.partWordIndex, first.partWordIndex + group.length)
						: group.flatMap(({ partWordIndex: i }, j) =>
								sliceWordRuns(runs, i, i + 1).map((run) => ({
									...run,
									startWordIndex: j,
									endWordIndex: j
								}))
							);
				return portion;
			}
			const fragment = serializeTranscriptBandGroup(group);
			if (part?.type === 'quran' && first.clipId === editedClipId && originals.has(part.id)) {
				bandFragmentOrigins.set(fragment, part.id);
				if (part.inlineStyleRuns)
					fragment.inlineStyleRuns = sliceWordRuns(
						part.inlineStyleRuns,
						first.partWordIndex,
						first.partWordIndex + group.length
					);
			}
			return fragment;
		})
	);
}

/**
 * Construit une sélection complète utilisée par le composeur.
 *
 * @param {TranscriptBandWord[]} words Mots aplatis du projet.
 * @param {number} startIndex Index global inclusif de début.
 * @param {number} endIndex Index global inclusif de fin.
 * @param {number|null} [editedClipId] Seul segment dont on peut reprendre les identités.
 * @returns {TranscriptBandSelection} Sélection ordonnée et son texte structuré.
 */
export function createTranscriptBandSelection(
	words: TranscriptBandWord[],
	startIndex: number,
	endIndex: number,
	editedClipId?: number | null
): TranscriptBandSelection {
	const normalizedStart = Math.min(startIndex, endIndex);
	const normalizedEnd = Math.max(startIndex, endIndex);
	const parts = serializeTranscriptBandSelection(
		words,
		normalizedStart,
		normalizedEnd,
		editedClipId
	);
	return {
		startIndex: normalizedStart,
		endIndex: normalizedEnd,
		words: words
			.filter((word) => word.globalIndex >= normalizedStart && word.globalIndex <= normalizedEnd)
			.sort((left, right) => left.globalIndex - right.globalIndex),
		parts,
		text: speechText(parts)
	};
}

/**
 * Retourne le temps absolu d'un mot d'alignement.
 *
 * @param {number} baseTimeS Début absolu du segment en secondes.
 * @param {TranscriptWordTiming} word Mot aligné.
 * @param {'start' | 'end'} boundary Borne à convertir.
 * @returns {number} Timestamp absolu en millisecondes.
 */
function getAbsoluteWordTimeMs(
	baseTimeS: number,
	word: TranscriptWordTiming,
	boundary: 'start' | 'end'
): number {
	const relativeTimeS = Number(word[boundary]);
	return Math.round(wordTimeMs(baseTimeS, Number.isFinite(relativeTimeS) ? relativeTimeS : 0));
}

/**
 * Sérialise un groupe provenant d'une même portion structurée.
 *
 * @param {TranscriptBandWord[]} group Groupe contigu de mots.
 * @returns {SpeechPart} Nouvelle occurrence de la portion sélectionnée.
 */
function serializeTranscriptBandGroup(group: TranscriptBandWord[]): SpeechPart {
	const firstWord = group[0];
	if (!firstWord) return textPart();
	const text = group.map((word) => word.text).join(' ');
	if (firstWord.kind === 'citation') return citationPart(text);
	if (firstWord.kind !== 'quran' || !firstWord.quranReference) return textPart(text);

	const reference = firstWord.quranReference;
	const referenceStart = reference.startWord ?? 1;
	const referenceEnd =
		reference.endWord ?? referenceStart + Math.max(0, firstWord.partWordCount - 1);
	const selectedWordIndexes = group.map(getQuranWordIndex);
	const selectedStart = Math.min(...selectedWordIndexes);
	const selectedEnd = Math.max(...selectedWordIndexes);
	const isCompleteReference =
		reference.startWord === null &&
		reference.endWord === null &&
		selectedStart <= referenceStart &&
		selectedEnd >= referenceEnd;
	return quranPart(
		isCompleteReference
			? reference
			: { ...reference, startWord: selectedStart, endWord: selectedEnd }
	);
}

/**
 * Fusionne les portions Quran contiguës d'un même verset, même si elles viennent de clips différents.
 *
 * @param {TranscriptBandWord[][]} groups Portions déjà regroupées par source structurée.
 * @returns {TranscriptBandWord[][]} Portions avec les plages Quran contiguës réunies.
 */
function mergeAdjacentQuranGroups(groups: TranscriptBandWord[][]): TranscriptBandWord[][] {
	const merged: TranscriptBandWord[][] = [];
	for (const group of groups) {
		const previous = merged.at(-1);
		if (previous && canMergeQuranGroups(previous, group)) {
			previous.push(...group);
		} else {
			merged.push([...group]);
		}
	}
	return merged;
}

/**
 * Indique si deux portions Quran se suivent sans rupture dans le même verset.
 *
 * @param {TranscriptBandWord[]} previous Portion précédente.
 * @param {TranscriptBandWord[]} next Portion suivante.
 * @returns {boolean} `true` si les deux portions peuvent être fusionnées.
 */
function canMergeQuranGroups(previous: TranscriptBandWord[], next: TranscriptBandWord[]): boolean {
	const previousLast = previous.at(-1);
	const nextFirst = next[0];
	if (
		!previousLast ||
		!nextFirst ||
		previousLast.kind !== 'quran' ||
		nextFirst.kind !== 'quran' ||
		!previousLast.quranReference ||
		!nextFirst.quranReference
	) {
		return false;
	}

	return (
		previousLast.quranReference.surah === nextFirst.quranReference.surah &&
		previousLast.quranReference.verse === nextFirst.quranReference.verse &&
		previousLast.globalIndex + 1 === nextFirst.globalIndex &&
		getQuranWordIndex(previousLast) + 1 === getQuranWordIndex(nextFirst)
	);
}

/**
 * Retourne l'index canonique d'un mot dans sa référence Quran.
 *
 * @param {TranscriptBandWord} word Mot Quran aplati.
 * @returns {number} Index du mot dans le verset, en base 1.
 */
function getQuranWordIndex(word: TranscriptBandWord): number {
	return (word.quranReference?.startWord ?? 1) + word.partWordIndex;
}
