import { durationMs, toSeconds } from '$lib/core/time';
import type { TranscriptWordTiming } from '$lib/services/speech/transcription';
import { normalizeTranscriptWordTimings } from '$lib/services/speech/TranscriptTiming';
import { Quran } from '$lib/classes/quran/Quran';
import {
	type SpeechPart,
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

/** @param {SpeechPart} part Portion du discours. @returns {number|null} Nombre de mots ou verset complet à résoudre. */
function wordCount(part: SpeechPart): number | null {
	if (part.type !== 'quran') return part.text.match(/\S+/gu)?.length ?? 0;
	const { startWord, endWord } = part.reference;
	return startWord !== null && endWord !== null ? endWord - startWord + 1 : null;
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
	const unknown = counts.flatMap((n, i) => (n === null ? [i] : []));
	if (unknown.length === 1) {
		const inferred = totalWordCount - counts.reduce<number>((sum, n) => sum + (n ?? 0), 0);
		if (inferred < 1) return null;
		counts[unknown[0]] = inferred;
	} else if (unknown.length > 1) {
		try {
			await Quran.load();
			for (const i of unknown) {
				const part = parts[i];
				if (part.type !== 'quran') return null;
				const verse = await Quran.getVerse(part.reference.surah, part.reference.verse);
				if (!verse?.words.length) return null;
				counts[i] = verse.words.length;
			}
		} catch {
			return null;
		}
	}
	if (counts.reduce<number>((sum, n) => sum + (n ?? 0), 0) !== totalWordCount) return null;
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
	const sourceCut = wordCount(first)!;
	const ratio = sourceCut / (sourceCut + wordCount(second)!);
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
 * Conserve les mesures si les mots restent identiques ou si des portions entières disparaissent.
 * Une insertion ou un déplacement ne doit pas attribuer les mesures à une autre occurrence.
 * @param {SpeechClip} clip Segment avant édition.
 * @param {readonly SpeechPart[]} after Portions proposées.
 * @returns {TranscriptWordTiming[]} Calage continu des mots conservés ou liste vide si ambigu.
 */
export function retainedSpeechTimings(
	clip: SpeechClip,
	after: readonly SpeechPart[]
): TranscriptWordTiming[] {
	const words = clip.alignmentMetadata?.words;
	if (!words?.length) return [];
	const original = clip.parts.map(displayedWords);
	const next = after.map(displayedWords);
	const positions = new Map(clip.parts.map((part, i) => [part.id, i]));
	const indices = after.map((part, i) => (next[i].length ? positions.get(part.id) : undefined));
	let last = -1;
	for (const index of indices) {
		if (index === undefined) continue;
		if (index <= last) return [];
		last = index;
	}
	if (sameWords(original.flat(), next.flat())) return words;

	let offset = 0;
	const byPart: TranscriptWordTiming[][] = [];
	for (const [i, tokens] of original.entries()) {
		const length =
			wordCount(clip.parts[i]) ?? (typeof tokens[0] === 'string' ? tokens.length : null);
		if (length === null) return [];
		byPart.push(words.slice(offset, offset + length));
		offset += length;
	}
	if (offset !== words.length) return [];
	const retained: TranscriptWordTiming[] = [];
	for (const [i, tokens] of next.entries()) {
		if (!tokens.length) continue;
		const old = indices[i];
		if (old === undefined || !byPart[old].length) return [];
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
				return [];
			const start = (part.reference.startWord ?? 1) - (previous.reference.startWord ?? 1);
			const count = wordCount(part);
			if (start < 0 || !count || start + count > byPart[old].length) return [];
			retained.push(...byPart[old].slice(start, start + count));
		}
	}
	return normalizeTranscriptWordTimings(
		retained,
		toSeconds(durationMs(clip.duration)),
		clip.wbwTimestampsManuallyEdited || clip.alignmentMetadata?.source === 'manual'
	);
}
