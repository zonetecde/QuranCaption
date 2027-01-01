import { durationMs, toSeconds } from '$lib/core/time';
import { getVerseWordCount } from '$lib/core/quran';
import type { TranscriptWordTiming } from '$lib/services/speech/transcription';
import { normalizeTranscriptWordTimings } from '$lib/services/speech/TranscriptTiming';
import { Quran } from '$lib/classes/quran/Quran';
import {
	type SpeechPart,
	type QuranPart,
	type QuranTranscriptReference,
	sliceWordRuns,
	referenceKey,
	withTextSlots
} from '$lib/core/speechParts';
import {
	SpeechTranslation,
	getTranslationTrimUnits,
	getTranslationWordCount
} from '$lib/classes/translations/Translation.svelte';
import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';

export type SpeechContent = Pick<SpeechClip, 'parts' | 'translations' | 'verseNumberStyles'>;

/** @param {SpeechContent} source Contenu initial.
 * @param {SpeechContent} target Contenu réassemblé.
 * @param {string} from Occurrence initiale.
 * @param {string} to Nouvelle identité.
 * @returns {void} Copie les styles du numéro dans chaque langue.
 */
function copyNumberStyles(
	source: SpeechContent,
	target: SpeechContent,
	from: string,
	to: string
): void {
	for (const [layer, styles] of Object.entries(source.verseNumberStyles)) {
		const run = styles[from];
		if (run) (target.verseNumberStyles[layer] ??= {})[to] = JSON.parse(JSON.stringify(run));
	}
}

/** @param {SpeechPart} part Portion du discours. @returns {number} Nombre de mots de la portion. */
function wordCount(part: SpeechPart): number {
	if (part.type !== 'quran') return part.text.match(/\S+/gu)?.length ?? 0;
	const { surah, verse, startWord, endWord } = part.reference;
	return startWord !== null && endWord !== null
		? endWord - startWord + 1
		: getVerseWordCount(surah, verse);
}

/**
 * Découpe uniquement la portion traversée. Sa moitié gauche garde l'identifiant initial.
 * @param {readonly SpeechPart[]} parts Contenu initial.
 * @param {number} leftWordCount Nombre de mots avant la coupe.
 * @param {number} totalWordCount Nombre de mots alignés.
 * @returns {Promise<[SpeechPart[],SpeechPart[]]|null>} Deux suites, ou refus si l'alignement est ambigu.
 */
export async function splitTranscriptTextAtWordBoundary(
	parts: readonly SpeechPart[],
	leftWordCount: number,
	totalWordCount: number
): Promise<[SpeechPart[], SpeechPart[]] | null> {
	if (!Number.isInteger(leftWordCount) || leftWordCount <= 0 || leftWordCount >= totalWordCount)
		return null;
	const counts = parts.map(wordCount);
	// La ponctuation peut partager un timestamp avec le dernier mot d'un verset entier.
	if (counts.reduce((sum, n) => sum + n, 0) !== totalWordCount) return null;
	const left: SpeechPart[] = [],
		right: SpeechPart[] = [];
	let remaining = leftWordCount;
	for (const [index, part] of parts.entries()) {
		const count = counts[index]!;
		if (remaining === 0) right.push(part);
		else if (count <= remaining) {
			left.push(part);
			remaining -= count;
		} else {
			const id = crypto.randomUUID();
			if (part.type === 'quran') {
				const first = part.reference.startWord ?? 1;
				left.push({
					...part,
					inlineStyleRuns: sliceWordRuns(part.inlineStyleRuns ?? [], 0, remaining),
					reference: { ...part.reference, startWord: first, endWord: first + remaining - 1 }
				});
				right.push({
					...part,
					id,
					inlineStyleRuns: sliceWordRuns(part.inlineStyleRuns ?? [], remaining, count),
					reference: { ...part.reference, startWord: first + remaining, endWord: first + count - 1 }
				});
			} else {
				const at = Array.from(part.text.matchAll(/\S+/gu))[remaining].index;
				const first = part.text.slice(0, at).trimEnd();
				const cut = getTranslationWordCount(first);
				left.push({
					...part,
					text: first,
					inlineStyleRuns: sliceWordRuns(part.inlineStyleRuns ?? [], 0, cut)
				});
				right.push({
					...part,
					id,
					text: part.text.slice(at),
					inlineStyleRuns: sliceWordRuns(part.inlineStyleRuns ?? [], cut, Infinity)
				});
			}
			remaining = 0;
		}
	}
	return [left, right];
}

/**
 * Copie les données d'une seule occurrence sans partager ses tables entre deux montages.
 * @param {SpeechTranslation} source Traduction initiale.
 * @param {SpeechTranslation} target Traduction du clip résultant.
 * @param {string} id Identité initiale.
 * @param {string} next Identité cible.
 * @returns {void}
 */
function copyOccurrence(
	source: SpeechTranslation,
	target: SpeechTranslation,
	id: string,
	next: string
): void {
	target.parts[next] = JSON.parse(JSON.stringify(source.parts[id]));
}

/**
 * Répartit une occurrence de la bande uniquement si chaque unité traduite est attribuée une fois.
 * @param {SpeechTranslation} tr Traduction du segment.
 * @param {QuranPart} source Occurrence avant sélection.
 * @param {QuranPart[]} fragments Plages retenues, répétitions comprises.
 * @param {string} text Texte affiché avant sélection.
 * @returns {boolean} Répartition complète sans estimation.
 */
export function distributeBandTranslation(
	tr: SpeechTranslation,
	source: QuranPart,
	fragments: QuranPart[],
	text: string
): boolean {
	const original = tr.quranPart(source.id);
	const links = original.wbwRanges?.slice().sort((a, b) => a.arabicWordIndex - b.arabicWordIndex);
	if (!links || links.length !== wordCount(source)) return false;
	let unit = 0;
	for (const [i, link] of links.entries()) {
		if (link.arabicWordIndex !== i || link.startUnitIndex !== unit || link.endUnitIndex < unit)
			return false;
		unit = link.endUnitIndex + 1;
	}
	const units = getTranslationTrimUnits(text);
	if (units.length !== unit) return false;
	const origin = source.reference.startWord ?? 1;
	if (
		fragments.some(
			({ reference: ref }) =>
				ref.surah !== source.reference.surah ||
				ref.verse !== source.reference.verse ||
				(ref.startWord ?? 1) < origin ||
				(ref.endWord ?? getVerseWordCount(ref.surah, ref.verse)) >= origin + links.length
		)
	)
		return false;
	const selection = tr.getQuranSegment(source.id, Number.MAX_SAFE_INTEGER);
	for (const part of fragments) {
		const start = (part.reference.startWord ?? 1) - origin;
		const ranges = links.slice(start, start + wordCount(part));
		const first = ranges[0].startUnitIndex;
		const last = ranges.at(-1)!.endUnitIndex;
		tr.parts[part.id] = {
			type: 'quran',
			selection: selection.isBruteForce
				? {
						...selection,
						manualText: text.slice(units[first].startIndex, units[last + 1]?.startIndex).trimEnd()
					}
				: {
						...selection,
						startUnitIndex: selection.startUnitIndex + first,
						endUnitIndex: selection.startUnitIndex + last
					},
			inlineStyleRuns:
				original.inlineStyleRuns && sliceWordRuns(original.inlineStyleRuns, first, last + 1),
			wbwRanges: ranges.map((r, arabicWordIndex) => ({
				arabicWordIndex,
				startUnitIndex: r.startUnitIndex - first,
				endUnitIndex: r.endUnitIndex - first
			}))
		};
	}
	return true;
}

/**
 * Répartit la traduction de la seule portion effectivement coupée. Les associations WBW
 * ont priorité sur le prorata, qui reste une estimation signalée à la relecture.
 * @param {SpeechTranslation} tr Traduction d'origine.
 * @param {SpeechTranslation[]} targets Traductions gauche et droite.
 * @param {SpeechPart} first Première moitié.
 * @param {SpeechPart} second Seconde moitié.
 * @returns {void}
 */
function divideOccurrence(
	tr: SpeechTranslation,
	targets: SpeechTranslation[],
	first: SpeechPart,
	second: SpeechPart
): void {
	const id = first.id;
	const translated = tr.parts[id];
	const segment = translated.type === 'quran' ? translated.selection : undefined;
	const value =
		translated.type !== 'quran' ? translated.text : segment?.isBruteForce ? segment.manualText : '';
	const units = getTranslationTrimUnits(value);
	const sourceCut = wordCount(first);
	const ratio = sourceCut / (sourceCut + wordCount(second));
	const ranges = translated.wbwRanges ?? [];
	const aligned = ranges.find((r) => r.arabicWordIndex === sourceCut)?.startUnitIndex;
	// Sans correspondance explicite, garder la sélection officielle entière des deux côtés.
	// Une proportion de mots ne suffit pas pour déduire le sens d'un fragment de verset.
	const official =
		first.type === 'quran' && !segment?.isBruteForce
			? (segment ?? tr.getQuranSegment(id, Number.MAX_SAFE_INTEGER))
			: undefined;
	const length = official ? official.endUnitIndex - official.startUnitIndex + 1 : units.length;
	const cut = Math.min(length, aligned ?? (official ? 0 : Math.round(length * ratio)));
	const keepSelection = official && (cut === 0 || cut === length);
	const at = units[cut]?.startIndex ?? value.length;
	for (const [side, part] of [first, second].entries()) {
		const target = targets[side];
		const text = side ? value.slice(at) : value.slice(0, at).trimEnd();
		if (part.type !== 'quran') target.textPart(part.id).text = text;
		else if (official && !keepSelection) {
			const boundary = official.startUnitIndex + cut;
			target.quranPart(part.id).selection = side
				? { ...official, startUnitIndex: boundary }
				: { ...official, endUnitIndex: boundary - 1 };
		} else if (segment) {
			target.quranPart(part.id).selection = segment.isBruteForce
				? { ...segment, manualText: text }
				: { ...segment };
		}
		if (translated.inlineStyleRuns)
			target.parts[part.id].inlineStyleRuns = sliceWordRuns(
				translated.inlineStyleRuns,
				side && !keepSelection ? cut : 0,
				side || keepSelection ? Infinity : cut
			);
		const start = side && !keepSelection ? cut : 0;
		const mapped = ranges
			.filter((range) =>
				side
					? range.arabicWordIndex >= sourceCut && range.startUnitIndex >= start
					: range.arabicWordIndex < sourceCut && (keepSelection || range.endUnitIndex < cut)
			)
			.map((range) => ({
				arabicWordIndex: range.arabicWordIndex - (side ? sourceCut : 0),
				startUnitIndex: range.startUnitIndex - start,
				endUnitIndex: range.endUnitIndex - start
			}));
		if (mapped.length) target.parts[part.id].wbwRanges = mapped;
	}
}

/**
 * @param {SpeechContent} source Montage initial.
 * @param {[SpeechPart[],SpeechPart[]]} halves Résultat de la coupe par mot.
 * @returns {[SpeechContent,SpeechContent]} Deux contenus éditables séparément.
 */
export function splitSpeechContent(
	source: SpeechContent,
	halves: [SpeechPart[], SpeechPart[]]
): [SpeechContent, SpeechContent] {
	const result: [SpeechContent, SpeechContent] = [
		{ parts: withTextSlots(halves[0]), translations: {}, verseNumberStyles: {} },
		{ parts: withTextSlots(halves[1]), translations: {}, verseNumberStyles: {} }
	];
	const left = halves[0].at(-1)!,
		right = halves[1][0];
	const shared = !source.parts.some((part) => part.id === right.id);
	for (const [side, parts] of halves.entries()) {
		for (const part of parts)
			copyNumberStyles(source, result[side], shared && part === right ? left.id : part.id, part.id);
	}
	for (const [edition, tr] of Object.entries(source.translations)) {
		const targets = halves.map((parts, side) => {
			const target = new SpeechTranslation(
				result[side].parts,
				tr.status === 'to translate' ? 'to translate' : 'to review'
			);
			target.reviewReason = tr.reviewReason;
			target.manuallyEdited = tr.manuallyEdited;
			for (const part of parts) {
				if (shared && (part === left || part === right)) continue;
				copyOccurrence(tr, target, part.id, part.id);
			}
			result[side].translations[edition] = target;
			return target;
		});
		if (shared) divideOccurrence(tr, targets, left, right);
	}
	return result;
}

/**
 * @param {SpeechContent[]} clips Contenus à réunir, dans l'ordre de la piste.
 * @param {boolean} duplicate Réserver de nouvelles identités pour une copie indépendante.
 * @returns {SpeechContent} Fusion avec des associations locales par occurrence.
 */
export function joinSpeechContent(clips: SpeechContent[], duplicate = false): SpeechContent {
	const result: SpeechContent = { parts: [], translations: {}, verseNumberStyles: {} };
	const ids = new Set<string>();
	for (const clip of clips) {
		for (const part of clip.parts) {
			const id = duplicate || ids.has(part.id) ? crypto.randomUUID() : part.id;
			ids.add(id);
			result.parts.push({ ...JSON.parse(JSON.stringify(part)), id });
			copyNumberStyles(clip, result, part.id, id);
			for (const [edition, tr] of Object.entries(clip.translations)) {
				let target = result.translations[edition];
				if (!target) {
					const sources = clips.map((c) => c.translations[edition]);
					target = new SpeechTranslation(
						[],
						duplicate
							? tr.status
							: sources.every((v) => v?.isStatusComplete())
								? 'reviewed'
								: sources.every((v) => v?.status === 'ai translated')
									? 'ai translated'
									: sources.some((v) => v?.status === 'to review')
										? 'to review'
										: 'to translate'
					);
					result.translations[edition] = target;
					target.reviewReason = tr.reviewReason;
					target.manuallyEdited = sources.some((v) => v?.manuallyEdited);
				}
				copyOccurrence(tr, target, part.id, id);
			}
		}
	}
	result.parts = withTextSlots(result.parts);
	for (const translation of Object.values(result.translations))
		translation.ensureParts(result.parts);
	return result;
}

/** @param {SpeechContent} clip Contenu copié. @returns {SpeechContent} Copie avec ses propres identités. */
export function duplicateSpeechContent(clip: SpeechContent): SpeechContent {
	return joinSpeechContent([clip], true);
}

/** @param {SpeechPart} part Portion à comparer. @returns {(string|QuranTranscriptReference)[]} Mots du corpus ou référence non résolue. */
function displayedWords(part: SpeechPart): (string | QuranTranscriptReference)[] {
	if (part.type !== 'quran') return part.text.trim().split(/\s+/u).filter(Boolean);
	const ref = part.reference;
	const verse = Quran.getSurahs()
		.find((surah) => surah.id === ref.surah)
		?.verses.find((verse) => verse.id === ref.verse);
	const first = (ref.startWord ?? 1) - 1;
	const last = ref.endWord ?? verse?.words.length ?? 0;
	if (!verse || first < 0 || last <= first || last > verse.words.length) return [ref];
	return verse.words.slice(first, last).map((word) => word.arabic);
}

/**
 * @param {(string|QuranTranscriptReference)[]} before Mots ou références avant édition.
 * @param {(string|QuranTranscriptReference)[]} after Contenu proposé.
 * @returns {boolean} Correspondance sans confondre un texte littéral et un passage non chargé.
 */
function sameWords(
	before: (string | QuranTranscriptReference)[],
	after: (string | QuranTranscriptReference)[]
): boolean {
	return (
		before.length === after.length &&
		before.every((word, i) => {
			const next = after[i];
			return typeof word === 'string'
				? typeof next === 'string' && word.normalize('NFC') === next.normalize('NFC')
				: typeof next !== 'string' && referenceKey(word) === referenceKey(next);
		})
	);
}

/**
 * @param {SpeechPart} before Portion d'origine.
 * @param {SpeechPart} after Portion éditée.
 * @returns {boolean} Les mêmes mots affichés peuvent garder leurs liens de traduction.
 */
export function sameSpeechPartWords(before: SpeechPart, after: SpeechPart): boolean {
	return sameWords(displayedWords(before), displayedWords(after));
}

/**
 * Conserve les mesures si les mots restent identiques ou si des portions entières disparaissent.
 * Une insertion ou un déplacement ne doit pas attribuer les mesures à une autre occurrence.
 * @param {SpeechClip} clip Segment avant édition.
 * @param {readonly SpeechPart[]} after Portions proposées.
 * @returns {{words: TranscriptWordTiming[], wordLinks?: number[]} | null} Calage et liaisons conservés ou null si ambigus.
 */
export function retainedSpeechTimings(
	clip: SpeechClip,
	after: readonly SpeechPart[]
): { words: TranscriptWordTiming[]; wordLinks?: number[] } | null {
	const words = clip.alignmentMetadata?.words;
	if (!words?.length) return null;
	const original = clip.parts.map(displayedWords);
	const next = after.map(displayedWords);
	const positions = new Map(clip.parts.map((part, i) => [part.id, i]));
	const indices = after.map((part, i) => (next[i].length ? positions.get(part.id) : undefined));
	let last = -1;
	for (const index of indices) {
		if (index === undefined) continue;
		if (index <= last) return null;
		last = index;
	}
	if (sameWords(original.flat(), next.flat())) return { words, wordLinks: clip.wordLinks };

	let offset = 0;
	const byPart: TranscriptWordTiming[][] = [];
	for (const part of clip.parts) {
		const length = wordCount(part);
		byPart.push(words.slice(offset, offset + length));
		offset += length;
	}
	if (offset !== words.length) return null;
	const retained: TranscriptWordTiming[] = [];
	for (const [i, tokens] of next.entries()) {
		if (!tokens.length) continue;
		const old = indices[i];
		if (old === undefined || !byPart[old].length) return null;
		if (sameWords(original[old], tokens)) retained.push(...byPart[old]);
		else {
			const previous = clip.parts[old],
				part = after[i];
			if (
				previous.type !== 'quran' ||
				part.type !== 'quran' ||
				previous.reference.surah !== part.reference.surah ||
				previous.reference.verse !== part.reference.verse
			)
				return null;
			const start = (part.reference.startWord ?? 1) - (previous.reference.startWord ?? 1);
			const count = wordCount(part);
			if (start < 0 || !count || start + count > byPart[old].length) return null;
			retained.push(...byPart[old].slice(start, start + count));
		}
	}
	// Une liaison exige que ses deux mots restent voisins après les suppressions.
	const positionsAfter = new Map(retained.map((word, i) => [word, i]));
	const wordLinks = clip.wordLinks?.flatMap((i) => {
		const index = positionsAfter.get(words[i]);
		return index && retained[index - 1] === words[i - 1] ? [index] : [];
	});
	return {
		wordLinks,
		words: normalizeTranscriptWordTimings(
			retained,
			toSeconds(durationMs(clip.duration)),
			clip.wbwTimestampsManuallyEdited || clip.alignmentMetadata?.source === 'manual'
		)
	};
}
