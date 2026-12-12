import type { TranscriptWordTiming } from '$lib/types/transcription';
import { normalizeTranscriptWordTimings } from '$lib/services/TranscriptTiming';
import { Quran } from '$lib/classes/Quran';
import {
	type SpeechPart,
	type QuranTranscriptReference,
	type TranslationInlineStyleRun,
	referenceKey,
	withTextSlots
} from '$lib/core/speechParts';
import {
	VerseTranslation,
	getTranslationTrimUnits,
	getTranslationWordCount
} from '$lib/classes/Translation.svelte';
import type { SpeechClip } from '$lib/classes/SpeechClip.svelte';

type SpeechContent = Pick<SpeechClip, 'parts' | 'translations'>;

/**
 * @param {TranslationInlineStyleRun[]} runs Styles locaux.
 * @param {number} start Premier mot inclus.
 * @param {number} end Premier mot exclu.
 * @returns {TranslationInlineStyleRun[]} Plages ramenées au début de la portion.
 */
export function sliceSpeechRuns(
	runs: TranslationInlineStyleRun[],
	start: number,
	end: number
): TranslationInlineStyleRun[] {
	if (end <= start) return [];
	return runs
		.filter((run) => run.endWordIndex >= start && run.startWordIndex < end)
		.map((run) => ({
			...run,
			startWordIndex: Math.max(run.startWordIndex, start) - start,
			endWordIndex: Math.min(end - 1, run.endWordIndex) - start
		}));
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
					reference: { ...part.reference, startWord: first, endWord: first + remaining - 1 }
				});
				right.push({
					...part,
					id,
					reference: { ...part.reference, startWord: first + remaining, endWord: first + count - 1 }
				});
			} else {
				const at = Array.from(part.text.matchAll(/\S+/gu))[remaining].index;
				const first = part.text.slice(0, at).trimEnd();
				const cut = getTranslationWordCount(first);
				left.push({
					...part,
					text: first,
					inlineStyleRuns: sliceSpeechRuns(part.inlineStyleRuns ?? [], 0, cut)
				});
				right.push({
					...part,
					id,
					text: part.text.slice(at),
					inlineStyleRuns: sliceSpeechRuns(part.inlineStyleRuns ?? [], cut, Infinity)
				});
			}
			remaining = 0;
		}
	}
	return [left, right];
}

/**
 * Copie les données d'une seule occurrence sans partager ses tables entre deux montages.
 * @param {VerseTranslation} source Traduction initiale.
 * @param {VerseTranslation} target Traduction du clip résultant.
 * @param {string} id Identité initiale.
 * @param {string} next Identité cible.
 * @returns {void}
 */
function copyOccurrence(
	source: VerseTranslation,
	target: VerseTranslation,
	id: string,
	next: string
): void {
	if (source.partTexts[id] !== undefined) target.partTexts[next] = source.partTexts[id];
	if (source.partStyles[id])
		target.partStyles[next] = source.partStyles[id].map((run) => ({ ...run }));
	if (source.partWbwRanges[id])
		target.partWbwRanges[next] = source.partWbwRanges[id].map((range) => ({ ...range }));
	if (source.quranSegments[id]) target.quranSegments[next] = { ...source.quranSegments[id] };
}

/**
 * Répartit la traduction de la seule portion effectivement coupée. Les associations WBW
 * ont priorité sur le prorata, qui reste une estimation signalée à la relecture.
 * @param {VerseTranslation} tr Traduction d'origine.
 * @param {VerseTranslation[]} targets Traductions gauche et droite.
 * @param {SpeechPart} first Première moitié.
 * @param {SpeechPart} second Seconde moitié.
 * @returns {void}
 */
function divideOccurrence(
	tr: VerseTranslation,
	targets: VerseTranslation[],
	first: SpeechPart,
	second: SpeechPart
): void {
	const id = first.id,
		segment = tr.quranSegments[id];
	const value = segment?.isBruteForce ? segment.manualText : (tr.partTexts[id] ?? '');
	const units = getTranslationTrimUnits(value);
	const sourceCut = wordCount(first)!;
	const ratio = sourceCut / (sourceCut + wordCount(second)!);
	const ranges = tr.partWbwRanges[id] ?? [];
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
		if (part.type !== 'quran') target.partTexts[part.id] = text;
		else if (official && !keepSelection) {
			const boundary = official.startUnitIndex + cut;
			target.quranSegments[part.id] = side
				? { ...official, startUnitIndex: boundary }
				: { ...official, endUnitIndex: boundary - 1 };
		} else if (segment) {
			target.quranSegments[part.id] = segment.isBruteForce
				? { ...segment, manualText: text }
				: { ...segment };
		}
		if (tr.partStyles[id])
			target.partStyles[part.id] = sliceSpeechRuns(
				tr.partStyles[id],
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
		if (mapped.length) target.partWbwRanges[part.id] = mapped;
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
		{ parts: withTextSlots(halves[0]), translations: {} },
		{ parts: withTextSlots(halves[1]), translations: {} }
	];
	const left = halves[0].at(-1)!,
		right = halves[1][0];
	const shared = !source.parts.some((part) => part.id === right.id);
	for (const [edition, tr] of Object.entries(source.translations)) {
		if (!(tr instanceof VerseTranslation)) continue;
		const targets = halves.map((parts, side) => {
			const target = new VerseTranslation(
				'',
				tr.status === 'to translate' ? 'to translate' : 'to review'
			);
			target.isBruteForce = target.isStructuredTranslation = true;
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
	const result: SpeechContent = { parts: [], translations: {} };
	const ids = new Set<string>();
	for (const clip of clips) {
		for (const part of clip.parts) {
			const id = duplicate || ids.has(part.id) ? crypto.randomUUID() : part.id;
			ids.add(id);
			result.parts.push({ ...JSON.parse(JSON.stringify(part)), id });
			for (const [edition, tr] of Object.entries(clip.translations)) {
				if (!(tr instanceof VerseTranslation)) continue;
				let target = result.translations[edition];
				if (!target) {
					const sources = clips.map((c) => c.translations[edition]);
					target = new VerseTranslation(
						'',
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
				if (target instanceof VerseTranslation) {
					target.isStructuredTranslation = target.isBruteForce = true;
					copyOccurrence(tr, target, part.id, id);
				}
			}
		}
	}
	result.parts = withTextSlots(result.parts);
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
		if (old === undefined || !byPart[old].length || !sameWords(original[old], tokens)) return [];
		retained.push(...byPart[old]);
	}
	return normalizeTranscriptWordTimings(retained, clip.duration / 1000);
}
