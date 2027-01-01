import type { SpeechPart, TranslationInlineStyleRun } from '$lib/core/speechParts';
import { projectOf } from '$lib/editor/session/projectSession';
import type { SubtitleClip } from '../timeline/clips/Clip.svelte';
import type { Edition } from './Edition';
import type { Project } from '../project/Project';
import { SerializableBase } from '../serialization/SerializableBase';
import { resolveQuranTextTags } from '$lib/services/quran/QuranTextTagResolver.svelte';

export type TranslationStatus =
	| 'completed by default'
	| 'automatically trimmed'
	| 'ai trimmed'
	| 'to translate'
	| 'ai translated'
	| 'to review'
	| 'reviewed'
	| 'ai error'
	| 'error'
	| 'community'
	| 'fetched'
	| 'undefined';

export const COMPLETE_TRANSLATION_STATUSES: TranslationStatus[] = [
	'completed by default',
	'reviewed',
	'automatically trimmed',
	'ai trimmed',
	'community',
	'fetched'
];

export type { TranslationInlineStyleRun } from '$lib/core/speechParts';

export type TranslationInlineStyleFlags = Pick<
	TranslationInlineStyleRun,
	'bold' | 'italic' | 'underline' | 'lineBreak' | 'color' | 'glow' | 'appearance'
>;

export type TranslationInlineTextSegment = {
	text: string;
	bold: boolean;
	italic: boolean;
	underline: boolean;
	lineBreak?: boolean;
	color?: string | null;
	glow?: string | null;
	appearance?: TranslationInlineStyleFlags['appearance'];
};

export type TranslationWbwRange = {
	arabicWordIndex: number;
	startUnitIndex: number;
	endUnitIndex: number;
};

type QuranSelection = {
	startUnitIndex: number;
	endUnitIndex: number;
	isBruteForce: boolean;
};

export type QuranTranslationSegment = QuranSelection & { manualText: string };

export type SpeechTranslationPart = {
	inlineStyleRuns?: TranslationInlineStyleRun[];
	wbwRanges?: TranslationWbwRange[];
} & (
	| { type: 'text' | 'citation'; text: string }
	| { type: 'quran'; selection?: QuranTranslationSegment }
);

/**
 * Borne la sélection d'une traduction coranique aux unités de l'édition.
 * @param {number} lastUnitIndex Dernière unité disponible.
 * @param {QuranSelection} [selection] Sélection existante, sinon verset entier.
 * @returns {QuranSelection} Bornes inclusives et mode de saisie.
 */
function quranSelection(lastUnitIndex: number, selection?: QuranSelection): QuranSelection {
	const max = Math.max(0, lastUnitIndex);
	const start = Math.max(0, Math.min(selection?.startUnitIndex ?? 0, max));
	return {
		startUnitIndex: start,
		endUnitIndex: Math.max(start, Math.min(selection?.endUnitIndex ?? max, max)),
		isBruteForce: selection?.isBruteForce ?? false
	};
}

type TranslationTextToken = {
	text: string;
	isWord: boolean;
	wordIndex: number | null;
};

export type TranslationTrimUnit = {
	text: string;
	startIndex: number;
	endIndex: number;
};

export const EMPTY_INLINE_STYLE_FLAGS: TranslationInlineStyleFlags = {
	bold: false,
	italic: false,
	underline: false,
	lineBreak: false,
	color: null,
	glow: null
};

/**
 * Convertit les flags de style inline en CSS appliqué au segment.
 *
 * @param {TranslationInlineStyleFlags} flags Flags de style inline (bold, italic, underline, color, glow).
 * @returns {string} Chaîne CSS correspondante.
 */
export function getInlineStyleCss(flags: TranslationInlineStyleFlags): string {
	const parts: string[] = [];
	if (flags.bold) parts.push('font-weight: 700;');
	if (flags.italic) parts.push('font-style: italic;');
	if (flags.underline) parts.push('text-decoration: underline;');
	if (flags.color) parts.push(`color: ${flags.color};`);
	if (flags.glow) {
		parts.push(
			`text-shadow: 0 0 5px ${flags.glow}, 0 0 10px ${flags.glow}, 0 0 20px ${flags.glow};`
		);
	}
	const a = flags.appearance;
	if (a) {
		if (a.size) parts.push(`font-size:${a.size}%`);
		if (a.opacity !== undefined) parts.push(`opacity:${Math.max(0.15, a.opacity / 100)}`);
		if (a.backgroundColor)
			parts.push(
				`background:color-mix(in srgb,${a.backgroundColor} ${a.backgroundOpacity ?? 65}%,transparent);border-radius:${(a.radius ?? 5) / 3}px`
			);
		if (a.outlineColor)
			parts.push(
				`-webkit-text-stroke:${(a.outlineWidth ?? 2) / 3}px color-mix(in srgb,${a.outlineColor} ${a.outlineOpacity ?? 100}%,transparent);paint-order:stroke fill`
			);
		if (a.underlineColor) parts.push(`text-decoration-color:${a.underlineColor}`);
		if (a.shadowColor)
			parts.push(
				`filter:drop-shadow(${(a.shadowX ?? 2) / 3}px ${(a.shadowY ?? 3) / 3}px ${(a.shadowBlur ?? 4) / 3}px ${a.shadowColor})`
			);
	}
	return parts.join('; ');
}

/**
 * Retourne les flags inline appliqués à un index de mot donné dans une liste
 * de runs de style. Retourne les flags vides si aucun run ne couvre l'index.
 *
 * @param {TranslationInlineStyleRun[]} runs Liste des runs de style.
 * @param {number} wordIndex Index du mot à tester.
 * @returns {TranslationInlineStyleFlags} Flags applicables.
 */
export function getInlineStyleFlagsForWordIndex(
	runs: TranslationInlineStyleRun[],
	wordIndex: number
): TranslationInlineStyleFlags {
	for (const run of runs ?? []) {
		if (run.startWordIndex <= wordIndex && wordIndex <= run.endWordIndex) {
			return {
				bold: run.bold,
				italic: run.italic,
				underline: run.underline,
				lineBreak: Boolean(run.lineBreak),
				color: run.color ?? null,
				glow: run.glow ?? null,
				...(run.appearance ? { appearance: run.appearance } : {})
			};
		}
	}

	return { ...EMPTY_INLINE_STYLE_FLAGS };
}

const VERSE_NUMBER_NUMERAL_SYSTEMS: Record<string, string> = {
	'Western Arabic': '0123456789',
	'Arabic-Indic': '٠١٢٣٤٥٦٧٨٩',
	Persian: '۰۱۲۳۴۵۶۷۸۹',
	Urdu: '۰۱۲۳۴۵۶۷۸۹',
	Bengali: '০১২৩৪৫৬৭৮৯',
	Hindi: '०१२३४५६७८९'
};

const CJK_TEXT_REGEX = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const WORD_TEXT_REGEX = /[\p{L}\p{N}]/u;
const PUNCTUATION_ONLY_TEXT_REGEX = /^[^\p{L}\p{N}\s]+$/u;
const OPENING_PUNCTUATION_ONLY_TEXT_REGEX = /^[「『“‘（([【《〈]+$/u;

/**
 * Convertit les chiffres occidentaux d'un nombre vers le système demandé.
 * @param {number | string} value Nombre ou plage à formater.
 * @param {string} system Système de chiffres cible.
 * @returns {string} Nombre avec les chiffres convertis.
 */
export function formatVerseNumberNumerals(value: number | string, system: string): string {
	const digits =
		VERSE_NUMBER_NUMERAL_SYSTEMS[system] ?? VERSE_NUMBER_NUMERAL_SYSTEMS['Western Arabic'];
	return value.toString().replace(/\d/g, (digit) => digits[Number(digit)] ?? digit);
}

/**
 * Indique si le texte contient une écriture sans séparation fiable par espaces.
 *
 * @param {string} text Texte de traduction à analyser.
 * @returns {boolean} `true` si une segmentation CJK doit être utilisée.
 */
export function hasCjkText(text: string): boolean {
	return CJK_TEXT_REGEX.test(text);
}

/**
 * Découpe une traduction en unités sélectionnables pour le trim.
 *
 * @param {string} text Texte de traduction complet.
 * @returns {TranslationTrimUnit[]} Unités lexicales avec leurs positions dans le texte source.
 */
export function getTranslationTrimUnits(text: string): TranslationTrimUnit[] {
	const normalizedText = text.replace(/\u00A0/g, ' ');

	if (!hasCjkText(normalizedText)) {
		// Le cadratin termine le mot précédent sans décaler les positions dans le texte source.
		return Array.from(normalizedText.matchAll(/[^\s—]+—?|—/g)).map((match) => ({
			text: match[0],
			startIndex: match.index ?? 0,
			endIndex: (match.index ?? 0) + match[0].length
		}));
	}

	const units: TranslationTrimUnit[] = [];
	let index = 0;
	for (const char of Array.from(normalizedText)) {
		const endIndex = index + char.length;
		if (WORD_TEXT_REGEX.test(char) || PUNCTUATION_ONLY_TEXT_REGEX.test(char)) {
			units.push({
				text: char,
				startIndex: index,
				endIndex
			});
		}
		index = endIndex;
	}
	return units;
}

/**
 * Compare les passages sans l'espace que l'IA peut insérer après un cadratin indexé.
 * @param {string} text Passage source ou réponse IA.
 * @returns {string} Clé de comparaison, jamais utilisée pour l'affichage.
 */
export function trimComparisonKey(text: string): string {
	return text.replace(/—\s+/gu, '—').replace(/\s+/gu, ' ');
}

/**
 * Compte les unités de trim d'une traduction.
 *
 * @param {string} text Texte de traduction complet.
 * @returns {number} Nombre d'unités sélectionnables.
 */
export function getTranslationTrimUnitCount(text: string): number {
	return getTranslationTrimUnits(text).length;
}

/**
 * Extrait une plage d'unités de trim sans insérer d'espaces artificiels.
 *
 * @param {string} text Texte de traduction complet.
 * @param {number} startWordIndex Index inclusif de début.
 * @param {number} endWordIndex Index inclusif de fin.
 * @returns {string} Texte correspondant à la plage demandée.
 */
export function sliceTranslationTrimUnits(
	text: string,
	startWordIndex: number,
	endWordIndex: number
): string {
	const units = getTranslationTrimUnits(text);
	if (units.length === 0) return '';

	const start = Math.max(0, Math.min(units.length - 1, startWordIndex));
	const end = Math.max(start, Math.min(units.length - 1, endWordIndex));

	if (!hasCjkText(text)) {
		return text.slice(units[start].startIndex, units[end].endIndex).replace(/\s+/g, ' ');
	}

	const sliceEnd = units[end + 1]?.startIndex ?? text.length;
	return text.slice(units[start].startIndex, sliceEnd).trim();
}

/**
 * Returns true when at least one inline style flag is active.
 */
function hasInlineStyle(flags: TranslationInlineStyleFlags): boolean {
	return (
		flags.bold ||
		flags.italic ||
		flags.underline ||
		flags.lineBreak ||
		Boolean(flags.color) ||
		Boolean(flags.glow) ||
		!!Object.keys(flags.appearance ?? {}).length
	);
}

/**
 * Compares two inline style flag sets.
 */
function sameInlineStyleFlags(
	left: TranslationInlineStyleFlags,
	right: TranslationInlineStyleFlags
): boolean {
	return (
		left.bold === right.bold &&
		left.italic === right.italic &&
		left.underline === right.underline &&
		Boolean(left.lineBreak) === Boolean(right.lineBreak) &&
		(left.color ?? null) === (right.color ?? null) &&
		(left.glow ?? null) === (right.glow ?? null) &&
		JSON.stringify(left.appearance) === JSON.stringify(right.appearance)
	);
}

/**
 * Creates a safe flag object with strict booleans.
 */
function cloneInlineStyleFlags(flags: TranslationInlineStyleFlags): TranslationInlineStyleFlags {
	return {
		bold: Boolean(flags.bold),
		italic: Boolean(flags.italic),
		underline: Boolean(flags.underline),
		...(flags.lineBreak ? { lineBreak: true } : {}),
		color: typeof flags.color === 'string' && flags.color.trim().length > 0 ? flags.color : null,
		...(typeof flags.glow === 'string' && flags.glow.trim().length > 0 ? { glow: flags.glow } : {}),
		...(flags.appearance ? { appearance: { ...flags.appearance } } : {})
	};
}

/**
 * Construit un run inline sans stocker les flags optionnels inactifs.
 *
 * @param {number} startWordIndex Index de début du run.
 * @param {number} endWordIndex Index de fin du run.
 * @param {TranslationInlineStyleFlags} flags Flags à écrire.
 * @returns {TranslationInlineStyleRun} Run normalisé.
 */
function createInlineStyleRun(
	startWordIndex: number,
	endWordIndex: number,
	flags: TranslationInlineStyleFlags
): TranslationInlineStyleRun {
	return {
		startWordIndex,
		endWordIndex,
		bold: flags.bold,
		italic: flags.italic,
		underline: flags.underline,
		...(flags.lineBreak ? { lineBreak: true } : {}),
		color: flags.color ?? null,
		...(flags.glow ? { glow: flags.glow } : {}),
		...(flags.appearance ? { appearance: { ...flags.appearance } } : {})
	};
}

/**
 * Splits translation text into spacing and selectable tokens while preserving order,
 * and assigns incremental word indexes to selectable tokens only.
 */
export function tokenizeTranslationText(text: string): TranslationTextToken[] {
	if (hasCjkText(text) || text.includes('—')) {
		const units = getTranslationTrimUnits(text);
		const tokens: TranslationTextToken[] = [];
		let cursor = 0;
		let wordIndex = 0;

		for (const unit of units) {
			if (unit.startIndex > cursor) {
				tokens.push({
					text: text.slice(cursor, unit.startIndex),
					isWord: false,
					wordIndex: null
				});
			}

			tokens.push({
				text: unit.text,
				isWord: true,
				wordIndex: wordIndex++
			});
			cursor = unit.endIndex;
		}

		if (cursor < text.length) {
			tokens.push({
				text: text.slice(cursor),
				isWord: false,
				wordIndex: null
			});
		}

		return tokens;
	}

	const matches = text.match(/(\s+|[^\s]+)/g) ?? [];
	let wordIndex = 0;

	return matches.map((token) => {
		const isWord = /\S/.test(token);
		return {
			text: token,
			isWord,
			wordIndex: isWord ? wordIndex++ : null
		};
	});
}

/**
 * Counts how many word tokens exist in a translation string.
 */
export function getTranslationWordCount(text: string): number {
	let count = 0;
	for (const token of tokenizeTranslationText(text)) {
		if (token.isWord) count++;
	}
	return count;
}

/**
 * Normalizes inline style runs by:
 * - clamping to text bounds,
 * - dropping invalid/empty runs,
 * - resolving overlaps by latest write,
 * - and merging adjacent runs with identical flags.
 */
export function normalizeTranslationInlineStyleRuns(
	runs: TranslationInlineStyleRun[],
	totalWordCount: number
): TranslationInlineStyleRun[] {
	if (totalWordCount <= 0 || runs.length === 0) return [];

	const states = Array.from({ length: totalWordCount }, () =>
		cloneInlineStyleFlags(EMPTY_INLINE_STYLE_FLAGS)
	);

	for (const run of runs) {
		const start = Number(run.startWordIndex);
		const end = Number(run.endWordIndex);
		if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) continue;

		const boundedStart = Math.max(0, Math.min(totalWordCount - 1, start));
		const boundedEnd = Math.max(0, Math.min(totalWordCount - 1, end));
		const flags = cloneInlineStyleFlags(run);
		if (!hasInlineStyle(flags)) continue;

		for (let index = boundedStart; index <= boundedEnd; index++) {
			states[index] = cloneInlineStyleFlags(flags);
		}
	}

	const normalized: TranslationInlineStyleRun[] = [];
	let currentStart = -1;
	let currentFlags = cloneInlineStyleFlags(EMPTY_INLINE_STYLE_FLAGS);

	for (let index = 0; index < states.length; index++) {
		const flags = states[index];
		const isStyled = hasInlineStyle(flags);

		if (!isStyled) {
			if (currentStart !== -1) {
				normalized.push(createInlineStyleRun(currentStart, index - 1, currentFlags));
				currentStart = -1;
				currentFlags = cloneInlineStyleFlags(EMPTY_INLINE_STYLE_FLAGS);
			}
			continue;
		}

		if (currentStart === -1) {
			currentStart = index;
			currentFlags = cloneInlineStyleFlags(flags);
			continue;
		}

		if (!sameInlineStyleFlags(currentFlags, flags)) {
			normalized.push(createInlineStyleRun(currentStart, index - 1, currentFlags));
			currentStart = index;
			currentFlags = cloneInlineStyleFlags(flags);
		}
	}

	if (currentStart !== -1) {
		normalized.push(createInlineStyleRun(currentStart, states.length - 1, currentFlags));
	}

	return normalized;
}

/**
 * @param {TranslationInlineStyleFlags} current Existing word formatting.
 * @param {Partial<TranslationInlineStyleFlags>} brush Enabled styles and their settings.
 * @returns {TranslationInlineStyleFlags} Toggle each matching style, keeping unrelated styles intact.
 */
export function toggleInlineStyleFlags(
	current: TranslationInlineStyleFlags,
	brush: Partial<TranslationInlineStyleFlags>
): TranslationInlineStyleFlags {
	const next = { ...current };
	const appearance = { ...current.appearance };
	for (const key of ['bold', 'italic', 'lineBreak'] as const)
		if (brush[key]) next[key] = !current[key];
	if (brush.color) next.color = current.color === brush.color ? null : brush.color;

	// Each decoration and its settings form one toggle, including zero opacity or offsets.
	for (const [key, ...settings] of [
		['underline', 'underlineColor', 'thickness', 'offset'],
		['glow', 'glowRadius', 'glowIntensity'],
		['outlineColor', 'outlineWidth', 'outlineOpacity'],
		['backgroundColor', 'backgroundOpacity', 'paddingX', 'paddingY', 'radius'],
		['shadowColor', 'shadowX', 'shadowY', 'shadowBlur', 'shadowOpacity'],
		['size'],
		['opacity']
	] as const) {
		const direct = key === 'underline' || key === 'glow';
		const value = direct ? brush[key] : brush.appearance?.[key];
		if (value == null || value === false) continue;
		const previous = direct ? current[key] : appearance[key];
		const remove =
			previous === value && settings.every((k) => appearance[k] === brush.appearance?.[k]);
		if (key === 'underline') next.underline = !remove;
		else if (key === 'glow') next.glow = remove ? null : brush.glow;
		else if (remove) delete appearance[key];
		else Object.assign(appearance, { [key]: value });
		for (const k of settings) {
			if (remove || brush.appearance?.[k] === undefined) delete appearance[k];
			else Object.assign(appearance, { [k]: brush.appearance[k] });
		}
	}
	if (Object.keys(appearance).length) next.appearance = appearance;
	else delete next.appearance;
	return next;
}

/**
 * Toggles selected style flags over a word range and returns normalized runs.
 * Only flags set to true in `toggledFlags` are toggled.
 */
export function toggleTranslationInlineStyleRuns(
	runs: TranslationInlineStyleRun[],
	totalWordCount: number,
	startWordIndex: number,
	endWordIndex: number,
	toggledFlags: TranslationInlineStyleFlags
): TranslationInlineStyleRun[] {
	if (totalWordCount <= 0 || !hasInlineStyle(toggledFlags)) {
		return normalizeTranslationInlineStyleRuns(runs, totalWordCount);
	}

	const normalizedRuns = normalizeTranslationInlineStyleRuns(runs, totalWordCount);
	const states = Array.from({ length: totalWordCount }, () =>
		cloneInlineStyleFlags(EMPTY_INLINE_STYLE_FLAGS)
	);

	for (const run of normalizedRuns) {
		for (let index = run.startWordIndex; index <= run.endWordIndex; index++) {
			states[index] = {
				bold: run.bold,
				italic: run.italic,
				underline: run.underline,
				lineBreak: Boolean(run.lineBreak),
				color: run.color ?? null,
				glow: run.glow ?? null,
				...(run.appearance ? { appearance: run.appearance } : {})
			};
		}
	}

	const selectionStart = Math.max(
		0,
		Math.min(totalWordCount - 1, Math.min(startWordIndex, endWordIndex))
	);
	const selectionEnd = Math.max(
		0,
		Math.min(totalWordCount - 1, Math.max(startWordIndex, endWordIndex))
	);

	for (let index = selectionStart; index <= selectionEnd; index++) {
		states[index] = toggleInlineStyleFlags(states[index], toggledFlags);
	}

	return normalizeTranslationInlineStyleRuns(
		states.map((flags, index) => createInlineStyleRun(index, index, flags)),
		totalWordCount
	);
}

/**
 * Builds render-ready text segments that preserve original spacing and attach
 * inline style flags to each segment.
 */
export function buildTranslationInlineTextSegments(
	text: string,
	runs: TranslationInlineStyleRun[]
): TranslationInlineTextSegment[] {
	const tokens = tokenizeTranslationText(text);
	if (tokens.length === 0) return [];

	const totalWordCount = getTranslationWordCount(text);
	const normalizedRuns = normalizeTranslationInlineStyleRuns(runs, totalWordCount);
	const flagsByWordIndex = Array.from({ length: totalWordCount }, () =>
		cloneInlineStyleFlags(EMPTY_INLINE_STYLE_FLAGS)
	);

	for (const run of normalizedRuns) {
		for (let index = run.startWordIndex; index <= run.endWordIndex; index++) {
			flagsByWordIndex[index] = {
				bold: run.bold,
				italic: run.italic,
				underline: run.underline,
				lineBreak: Boolean(run.lineBreak),
				color: run.color ?? null,
				glow: run.glow ?? null,
				...(run.appearance ? { appearance: run.appearance } : {})
			};
		}
	}

	const segments: TranslationInlineTextSegment[] = [];

	// Merge adjacent segments that share the same style flags.
	function pushText(segmentText: string, flags: TranslationInlineStyleFlags): void {
		const previous = segments[segments.length - 1];
		if (previous && sameInlineStyleFlags(previous, flags)) {
			previous.text += segmentText;
			return;
		}

		segments.push({
			text: segmentText,
			...cloneInlineStyleFlags(flags)
		});
	}

	for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
		const token = tokens[tokenIndex];

		if (token.isWord && token.wordIndex !== null) {
			const flags = flagsByWordIndex[token.wordIndex];
			pushText(token.text, flags);
			continue;
		}

		const previousWordToken = [...tokens.slice(0, tokenIndex)]
			.reverse()
			.find((item) => item.isWord);
		const nextWordToken = tokens.slice(tokenIndex + 1).find((item) => item.isWord);
		const previousFlags =
			previousWordToken?.wordIndex !== null && previousWordToken?.wordIndex !== undefined
				? flagsByWordIndex[previousWordToken.wordIndex]
				: EMPTY_INLINE_STYLE_FLAGS;
		const nextFlags =
			nextWordToken?.wordIndex !== null && nextWordToken?.wordIndex !== undefined
				? flagsByWordIndex[nextWordToken.wordIndex]
				: EMPTY_INLINE_STYLE_FLAGS;
		const whitespaceFlags =
			hasInlineStyle(previousFlags) && sameInlineStyleFlags(previousFlags, nextFlags)
				? previousFlags
				: EMPTY_INLINE_STYLE_FLAGS;

		if (previousFlags.lineBreak && /^\s+$/.test(token.text)) continue;
		pushText(token.text, whitespaceFlags);
	}

	return segments;
}

/**
 * Replaces the bold flag for the provided word indexes while preserving existing
 * italic and underline flags on every word.
 */
export function replaceBoldWordIndexesInInlineStyleRuns(
	runs: TranslationInlineStyleRun[],
	totalWordCount: number,
	boldWordIndexes: number[]
): TranslationInlineStyleRun[] {
	if (totalWordCount <= 0) return [];

	const normalizedRuns = normalizeTranslationInlineStyleRuns(runs, totalWordCount);
	const states = Array.from({ length: totalWordCount }, () =>
		cloneInlineStyleFlags(EMPTY_INLINE_STYLE_FLAGS)
	);

	for (const run of normalizedRuns) {
		for (let index = run.startWordIndex; index <= run.endWordIndex; index++) {
			states[index] = {
				bold: false,
				italic: run.italic,
				underline: run.underline,
				lineBreak: Boolean(run.lineBreak),
				color: run.color ?? null,
				glow: run.glow ?? null,
				...(run.appearance ? { appearance: run.appearance } : {})
			};
		}
	}

	for (const rawIndex of boldWordIndexes) {
		const index = Number(rawIndex);
		if (!Number.isInteger(index) || index < 0 || index >= totalWordCount) continue;
		states[index].bold = true;
	}

	return normalizeTranslationInlineStyleRuns(
		states.map((flags, index) => createInlineStyleRun(index, index, flags)),
		totalWordCount
	);
}

/**
 * Normalise les ranges WBW de traduction en supprimant les entrées invalides.
 *
 * @param {TranslationWbwRange[]} ranges Ranges stockées sur la traduction.
 * @param {number} arabicWordCount Nombre de mots arabes du sous-titre.
 * @param {number} unitCount Nombre d'unités sélectionnables dans la traduction.
 * @returns {TranslationWbwRange[]} Ranges bornées et valides.
 */
export function normalizeTranslationWbwRanges(
	ranges: TranslationWbwRange[],
	arabicWordCount: number,
	unitCount: number
): TranslationWbwRange[] {
	if (arabicWordCount <= 0 || unitCount <= 0) return [];

	return (ranges ?? [])
		.map((range) => ({
			arabicWordIndex: Number(range.arabicWordIndex),
			startUnitIndex: Number(range.startUnitIndex),
			endUnitIndex: Number(range.endUnitIndex)
		}))
		.filter(
			(range) =>
				Number.isInteger(range.arabicWordIndex) &&
				Number.isInteger(range.startUnitIndex) &&
				Number.isInteger(range.endUnitIndex) &&
				range.arabicWordIndex >= 0 &&
				range.arabicWordIndex < arabicWordCount &&
				range.startUnitIndex <= range.endUnitIndex
		)
		.map((range) => ({
			arabicWordIndex: range.arabicWordIndex,
			startUnitIndex: Math.max(0, Math.min(unitCount - 1, range.startUnitIndex)),
			endUnitIndex: Math.max(0, Math.min(unitCount - 1, range.endUnitIndex))
		}))
		.filter((range) => range.startUnitIndex <= range.endUnitIndex);
}

abstract class TranslationProgress extends SerializableBase {
	status: TranslationStatus = $state('undefined');
	reviewReason = $state('');
	manuallyEdited = $state(false);

	isStatusComplete(): boolean {
		return COMPLETE_TRANSLATION_STATUSES.includes(this.status);
	}

	/**
	 * Regroupe les statuts historiques dans les filtres de traduction.
	 * @returns {'to translate' | 'to review' | 'ai translated' | 'reviewed'} Catégorie visible dans l'éditeur.
	 */
	getFilterStatus(): 'to translate' | 'to review' | 'ai translated' | 'reviewed' {
		if (this.status === 'to review') return 'to review';
		if (this.status === 'ai translated') return 'ai translated';
		return this.isStatusComplete() ? 'reviewed' : 'to translate';
	}

	/**
	 * Met à jour la progression du projet propriétaire du sous-titre.
	 * @param {TranslationStatus} status Nouvel état de relecture.
	 * @param {Edition} edition Langue ou édition modifiée.
	 * @param {Project} project Projet qui contient la traduction.
	 * @returns {void}
	 */
	updateStatus(status: TranslationStatus, edition: Edition, project: Project): void {
		const changed = this.status !== status;
		this.status = status;
		if (status !== 'to review') this.reviewReason = '';

		if (changed) project.content.projectTranslation.updateProjectPercentage(project, edition);
	}
}

export class SpeechTranslation extends TranslationProgress {
	readonly type = 'speech';
	parts = $state<Record<string, SpeechTranslationPart>>({});

	/**
	 * @param {readonly SpeechPart[]} source Portions dans la langue source.
	 * @param {TranslationStatus} status État de relecture.
	 */
	constructor(source: readonly SpeechPart[] = [], status: TranslationStatus = 'to translate') {
		super();
		this.status = status;
		this.ensureParts(source);
	}

	/** @param {readonly SpeechPart[]} source Portions à initialiser si absentes. @returns {void} */
	ensureParts(source: readonly SpeechPart[]): void {
		for (const { id, type } of source)
			this.parts[id] ??= type === 'quran' ? { type } : { type, text: '' };
	}

	/** @param {string} id Identité du texte ou de la citation. @returns {SpeechTranslationPart} Portion éditable. */
	textPart(id: string) {
		const part = this.parts[id];
		if (!part || part.type === 'quran') throw new TypeError('Expected translated text');
		return part;
	}

	/** @param {string} id Identité du passage. @returns {SpeechTranslationPart} Portion coranique. */
	quranPart(id: string) {
		const part = this.parts[id];
		if (part?.type !== 'quran') throw new TypeError('Expected translated Quran passage');
		return part;
	}

	/** @returns {void} Supprime la mise en forme sans perdre les associations mot à mot. */
	clearInlineStyles(): void {
		for (const part of Object.values(this.parts)) delete part.inlineStyleRuns;
	}

	/**
	 * Retourne les réglages normalisés d'une occurrence Quran sans modifier l'état.
	 * @param {string} occurrenceId Identifiant stable de l'ancre dans le sous-titre.
	 * @param {number} lastUnitIndex Dernier index disponible dans la traduction de l'édition.
	 * @returns {QuranTranslationSegment} Réglages normalisés de l'occurrence.
	 */
	getQuranSegment(occurrenceId: string, lastUnitIndex: number): QuranTranslationSegment {
		const existing = this.quranPart(occurrenceId).selection;
		return {
			...quranSelection(lastUnitIndex, existing),
			manualText: existing?.manualText ?? ''
		};
	}

	/**
	 * Retourne ou initialise les réglages d'une occurrence Quran structurée.
	 * @param {string} occurrenceId Identifiant stable de l'ancre dans le sous-titre.
	 * @param {number} lastUnitIndex Dernier index disponible dans la traduction de l'édition.
	 * @returns {QuranTranslationSegment} Réglages persistants de l'occurrence.
	 */
	getOrCreateQuranSegment(occurrenceId: string, lastUnitIndex: number): QuranTranslationSegment {
		const normalized = this.getQuranSegment(occurrenceId, lastUnitIndex);
		const part = this.quranPart(occurrenceId);
		if (part.selection) Object.assign(part.selection, normalized);
		else part.selection = normalized;
		return part.selection;
	}
}

export class Translation extends TranslationProgress {
	ignoredIssues = $state<string[]>();
	inlineStyleRuns: TranslationInlineStyleRun[] = $state([]);

	/** @returns {void} Removes all inline emphasis styles without affecting word timing. */
	clearInlineStyles(): void {
		this.inlineStyleRuns = [];
	}
	text = $state('');
	type: 'verse' | 'predefined' | 'other' = 'other';

	/** @param {string} text Texte traduit. @param {TranslationStatus} status État de relecture. */
	constructor(text: string, status: TranslationStatus) {
		super();
		this.text = text;
		this.status = status;
	}

	/**
	 * @param {string} [_edition] Édition utilisée par la spécialisation de verset.
	 * @param {SubtitleClip} [_subtitle] Contexte de récitation éventuel.
	 * @returns {string} Texte sans espace de sélection après un tiret long.
	 */
	getText(_edition?: string, _subtitle?: SubtitleClip): string {
		return this.text.replaceAll('— ', '—'); // Enlève l'espace après le tiret long qu'on a ajouté pour pouvoir sélectionner les mots avant et après le tiret
	}

	/**
	 * Clears word indices only when the text changes.
	 */
	setTextAndClearInlineStyles(text: string): void {
		if (this.text !== text) this.clearInlineStyles();
		this.text = text;
	}
}

type Annotations = Pick<SpeechTranslationPart, 'inlineStyleRuns' | 'wbwRanges'>;

/**
 * Conserve les occurrences communes aux deux extraits, y compris les mots répétés.
 * @param {Annotations} source Annotations au début du geste.
 * @param {number} offset Décalage de la nouvelle origine dans l'ancien extrait.
 * @param {number} count Nombre d'unités retenues.
 * @returns {Required<Annotations>} Plages locales de la nouvelle sélection.
 */
export function shiftTranslationAnnotations(
	source: Annotations,
	offset: number,
	count: number
): Required<Annotations> {
	return {
		inlineStyleRuns: (source.inlineStyleRuns ?? [])
			.map((run) => ({
				...run,
				startWordIndex: Math.max(0, run.startWordIndex - offset),
				endWordIndex: Math.min(count - 1, run.endWordIndex - offset)
			}))
			.filter((run) => run.startWordIndex <= run.endWordIndex),
		wbwRanges: (source.wbwRanges ?? [])
			.map((run) => ({
				...run,
				startUnitIndex: Math.max(0, run.startUnitIndex - offset),
				endUnitIndex: Math.min(count - 1, run.endUnitIndex - offset)
			}))
			.filter((run) => run.startUnitIndex <= run.endUnitIndex)
	};
}

export class VerseTranslation extends Translation {
	publication = $state<{
		id: string;
		updated: number;
		segment: number;
		reported: boolean;
		start: number;
		end: number;
		arabicStart: number;
		arabicEnd: number;
	}>();
	/** Copie une reprise sans partager les annotations modifiables.
	 * @param {VerseTranslation} previous Traduction précédente.
	 * @returns {void}
	 */
	copySelectionFrom(previous: VerseTranslation): void {
		this.publication = undefined;
		this.manuallyEdited = previous.manuallyEdited;
		this.text = previous.text;
		this.startWordIndex = previous.startWordIndex;
		this.endWordIndex = previous.endWordIndex;
		this.isBruteForce = previous.isBruteForce;
		this.copyInlineStylesFrom(previous);
		this.wbwRanges = previous.wbwRanges.map((r) => ({ ...r }));
	}

	/**
	 * Sélectionne un extrait en préservant ses styles et ses liens valides.
	 * @param {string} source Traduction complète.
	 * @param {number} start Première unité incluse.
	 * @param {number} end Dernière unité incluse.
	 * @returns {void}
	 */
	selectRange(source: string, start: number, end: number): void {
		this.publication = undefined;
		const text = sliceTranslationTrimUnits(source, start, end);
		if (
			!this.isBruteForce &&
			this.text === sliceTranslationTrimUnits(source, this.startWordIndex, this.endWordIndex)
		) {
			Object.assign(
				this,
				shiftTranslationAnnotations(this, start - this.startWordIndex, end - start + 1)
			);
			this.text = text;
		} else this.setTextAndClearInlineStyles(text);
		this.startWordIndex = start;
		this.endWordIndex = end;
		this.isBruteForce = false;
	}

	// Un seul champ observé par borne pour éviter une double entrée dans le journal.
	startWordIndex = $state(0);
	endWordIndex = $state(0);
	isBruteForce = $state(false);

	// Ranges associant les mots arabes aux unités de traduction trim.
	wbwRanges: TranslationWbwRange[] = $state([]);

	constructor(text: string, status: TranslationStatus) {
		super(text, status);

		if (text === undefined) return; // déserialisation

		this.endWordIndex = Math.max(0, getTranslationTrimUnitCount(text) - 1);
		this.type = 'verse';
	}

	/**
	 * Supprime tous les mappings WBW de traduction.
	 *
	 * @returns {void}
	 */
	clearWbwRanges(): void {
		this.wbwRanges = [];
	}

	/**
	 * Supprime le mapping WBW associé à un mot arabe.
	 *
	 * @param {number} arabicWordIndex Index du mot arabe local au sous-titre.
	 * @returns {void}
	 */
	clearWbwRange(arabicWordIndex: number): void {
		this.wbwRanges = (this.wbwRanges ?? []).filter(
			(range) => range.arabicWordIndex !== arabicWordIndex
		);
	}

	/**
	 * Définit la plage de traduction liée à un mot arabe.
	 *
	 * @param {number} arabicWordIndex Index du mot arabe local au sous-titre.
	 * @param {number} startUnitIndex Index inclusif de début dans la traduction trim.
	 * @param {number} endUnitIndex Index inclusif de fin dans la traduction trim.
	 * @returns {void}
	 */
	setWbwRange(arabicWordIndex: number, startUnitIndex: number, endUnitIndex: number): void {
		this.wbwRanges = [
			...(this.wbwRanges ?? []).filter((range) => range.arabicWordIndex !== arabicWordIndex),
			{
				arabicWordIndex,
				startUnitIndex: Math.min(startUnitIndex, endUnitIndex),
				endUnitIndex: Math.max(startUnitIndex, endUnitIndex)
			}
		];
	}

	/**
	 * Ajoute une plage de traduction au mapping d'un mot arabe.
	 *
	 * @param {number} arabicWordIndex Index du mot arabe local au sous-titre.
	 * @param {number} startUnitIndex Index inclusif de début dans la traduction trim.
	 * @param {number} endUnitIndex Index inclusif de fin dans la traduction trim.
	 * @returns {void}
	 */
	addWbwRange(arabicWordIndex: number, startUnitIndex: number, endUnitIndex: number): void {
		this.setWbwUnitRangeSelection(arabicWordIndex, startUnitIndex, endUnitIndex, true);
	}

	/**
	 * Définit l'état sélectionné d'une plage d'unités pour un mot arabe.
	 *
	 * @param {number} arabicWordIndex Index du mot arabe local au sous-titre.
	 * @param {number} startUnitIndex Index inclusif de début dans la traduction trim.
	 * @param {number} endUnitIndex Index inclusif de fin dans la traduction trim.
	 * @param {boolean} isSelected État cible des unités.
	 * @returns {void}
	 */
	setWbwUnitRangeSelection(
		arabicWordIndex: number,
		startUnitIndex: number,
		endUnitIndex: number,
		isSelected: boolean
	): void {
		const normalizedRanges = this.getNormalizedWbwRanges(Number.MAX_SAFE_INTEGER);
		const start = Math.min(startUnitIndex, endUnitIndex);
		const end = Math.max(startUnitIndex, endUnitIndex);
		const selectedUnits = new Set<number>();
		const nextRanges = normalizedRanges.filter((range) => {
			if (range.arabicWordIndex !== arabicWordIndex) return true;
			for (let index = range.startUnitIndex; index <= range.endUnitIndex; index++) {
				selectedUnits.add(index);
			}
			return false;
		});

		for (let index = start; index <= end; index++) {
			if (isSelected) {
				selectedUnits.add(index);
			} else {
				selectedUnits.delete(index);
			}
		}

		const sortedUnits = [...selectedUnits].sort((left, right) => left - right);
		let rangeStart = sortedUnits[0] ?? -1;
		let previous = rangeStart;
		for (let index = 1; index <= sortedUnits.length; index++) {
			const current = sortedUnits[index];
			if (current === previous + 1) {
				previous = current;
				continue;
			}
			if (rangeStart >= 0) {
				nextRanges.push({
					arabicWordIndex,
					startUnitIndex: rangeStart,
					endUnitIndex: previous
				});
			}
			rangeStart = current ?? -1;
			previous = current ?? -1;
		}

		this.wbwRanges = normalizeTranslationWbwRanges(
			nextRanges,
			Number.MAX_SAFE_INTEGER,
			getTranslationWordCount(this.text)
		);
	}

	/**
	 * Active ou désactive une unité de traduction pour un mot arabe.
	 *
	 * @param {number} arabicWordIndex Index du mot arabe local au sous-titre.
	 * @param {number} unitIndex Index de l'unité trim à basculer.
	 * @returns {void}
	 */
	toggleWbwUnit(arabicWordIndex: number, unitIndex: number): void {
		const normalizedRanges = this.getNormalizedWbwRanges(Number.MAX_SAFE_INTEGER);
		const nextRanges: TranslationWbwRange[] = [];
		let removedUnit = false;

		for (const range of normalizedRanges) {
			const isTargetRange =
				range.arabicWordIndex === arabicWordIndex &&
				range.startUnitIndex <= unitIndex &&
				unitIndex <= range.endUnitIndex;
			if (!isTargetRange) {
				nextRanges.push(range);
				continue;
			}

			removedUnit = true;
			if (range.startUnitIndex < unitIndex) {
				nextRanges.push({
					arabicWordIndex,
					startUnitIndex: range.startUnitIndex,
					endUnitIndex: unitIndex - 1
				});
			}
			if (unitIndex < range.endUnitIndex) {
				nextRanges.push({
					arabicWordIndex,
					startUnitIndex: unitIndex + 1,
					endUnitIndex: range.endUnitIndex
				});
			}
		}

		if (!removedUnit) {
			nextRanges.push({
				arabicWordIndex,
				startUnitIndex: unitIndex,
				endUnitIndex: unitIndex
			});
		}

		this.wbwRanges = normalizeTranslationWbwRanges(
			nextRanges,
			Number.MAX_SAFE_INTEGER,
			getTranslationWordCount(this.text)
		);
	}

	/**
	 * Retourne les mappings WBW valides pour le texte courant.
	 *
	 * @param {number} arabicWordCount Nombre de mots arabes du sous-titre.
	 * @returns {TranslationWbwRange[]} Ranges WBW normalisées.
	 */
	getNormalizedWbwRanges(arabicWordCount: number): TranslationWbwRange[] {
		return normalizeTranslationWbwRanges(
			this.wbwRanges ?? [],
			arabicWordCount,
			getTranslationWordCount(this.text)
		);
	}

	/**
	 * Reconciles stored style runs with current text word count.
	 * Useful after import/deserialization or any out-of-band text changes.
	 */
	syncInlineStylesWithText(): void {
		this.inlineStyleRuns = normalizeTranslationInlineStyleRuns(
			this.inlineStyleRuns ?? [],
			getTranslationWordCount(this.text)
		);
		this.wbwRanges = this.getNormalizedWbwRanges(Number.MAX_SAFE_INTEGER);
	}

	/**
	 * Updates text and clears inline style runs.
	 * This avoids invalid ranges when text content changes.
	 */
	setTextAndClearInlineStyles(text: string): void {
		// Ne vide pas les styles si le texte reste strictement identique.
		// Ça évite de perdre les word styles sur certains refresh/sync idempotents.
		if (this.text === text) return;

		this.text = text;
		this.clearInlineStyles();
		this.clearWbwRanges();
	}

	/**
	 * Copies inline style runs from another translation and normalizes them for
	 * this translation's current text length.
	 */
	copyInlineStylesFrom(other: VerseTranslation | null | undefined): void {
		if (!other) {
			this.inlineStyleRuns = [];
			return;
		}

		this.inlineStyleRuns = normalizeTranslationInlineStyleRuns(
			other.inlineStyleRuns ?? [],
			getTranslationWordCount(this.text)
		);
	}

	/**
	 * Toggles one or more inline style flags on the selected word range.
	 */
	toggleInlineStyles(
		startWordIndex: number,
		endWordIndex: number,
		flags: TranslationInlineStyleFlags
	): void {
		this.inlineStyleRuns = toggleTranslationInlineStyleRuns(
			this.inlineStyleRuns ?? [],
			getTranslationWordCount(this.text),
			startWordIndex,
			endWordIndex,
			flags
		);
	}

	/**
	 * Returns render-ready segments with merged text and per-segment style flags.
	 */
	getInlineStyledSegments(): TranslationInlineTextSegment[] {
		return buildTranslationInlineTextSegments(super.getText(), this.inlineStyleRuns ?? []);
	}

	/**
	 * Replaces all existing inline bold on this translation while preserving
	 * italic and underline runs.
	 */
	replaceBoldWordIndexes(boldWordIndexes: number[]): void {
		this.inlineStyleRuns = replaceBoldWordIndexesInInlineStyleRuns(
			this.inlineStyleRuns ?? [],
			getTranslationWordCount(this.text),
			boldWordIndexes
		);
	}

	getFormattedTextParts(
		edition: string,
		subtitle: SubtitleClip,
		time?: number,
		video = projectOf(subtitle)?.content.videoStyle,
		showVerseNumber?: boolean
	): { prefix: string; text: string; suffix: string } {
		const text = super.getText();
		if (!video) return { prefix: '', text, suffix: '' };
		const styles = video.getStylesOfTarget(edition);
		/** Résout la numérotation dans la révision fournie.
		 * @param {Parameters<typeof styles.getEffectiveValue>[0]} id Propriété.
		 * @returns {unknown} Valeur au temps demandé.
		 */
		const value = (id: Parameters<typeof styles.getEffectiveValue>[0]) =>
			time === undefined
				? styles.findStyle(id)?.value
				: styles.getEffectiveValue(id, subtitle.id, time);
		const position = value('verse-number-position');

		if (
			((this.startWordIndex === 0 && position === 'before') ||
				(subtitle.isLastWordsOfVerse && position === 'after')) &&
			(showVerseNumber ?? value('show-verse-number'))
		) {
			const numeralSystem = String(value('verse-number-numeral-system') ?? 'Western Arabic');
			const displayVerseNumber = subtitle.getTranslationVerseNumber(
				position === 'after' ? 'after' : 'before',
				time,
				video.getStylesOfTarget('arabic').getEffectiveValue('riwayah', subtitle.id, time)
			);
			if (displayVerseNumber === null || displayVerseNumber === undefined) {
				return { prefix: '', text, suffix: '' };
			}
			const verseNumber = formatVerseNumberNumerals(displayVerseNumber, numeralSystem);
			const format = resolveQuranTextTags(String(value('verse-number-format')), {
				number: verseNumber
			});

			if (position === 'before') {
				return {
					prefix: format,
					text,
					suffix: ''
				};
			}

			if (position === 'after' && subtitle.isLastWordsOfVerse) {
				return {
					prefix: '',
					text,
					suffix: format
				};
			}
		}

		return {
			prefix: '',
			text,
			suffix: ''
		};
	}

	/**
	 * Retourne le texte de la traduction en ajoutant le numéro de verset si demandé dans les styles
	 * @param edition L'édition de la traduction
	 * @param subtitle Le clip de sous-titre associé à la traduction
	 * @returns Le texte de la traduction avec le numéro de verset si demandé
	 */
	override getText(edition: string, subtitle: SubtitleClip): string {
		const { prefix, text, suffix } = this.getFormattedTextParts(edition, subtitle);
		return `${prefix}${text}${suffix}`;
	}

	/**
	 * Recalcule les indexes de début et de fin de la traduction dans le texte original en fonction du texte actuel.
	 * @param {string} originalTranslationText Verset source de cette édition.
	 * @returns {void}
	 */
	tryRecalculateTranslationIndexes(originalTranslationText: string): void {
		if (!originalTranslationText) return;

		// Normalise un mot pour comparer les contenus sans être sensible à la casse,
		// aux espaces spéciaux, aux variantes de tirets et à la ponctuation de bord.
		const normalizeWord = (w: string) =>
			w
				.replace(/\u00A0/g, ' ')
				.normalize('NFKD')
				.replace(/\p{M}/gu, '')
				.toLowerCase()
				.replace(/[\u2018\u2019\u02BC\uFF07]/g, "'")
				.replace(/[\u2013\u2014]/g, '-')
				.replace(/^([^\p{L}\p{N}]+)|([^\p{L}\p{N}]+)$/gu, '');

		// Découpe robuste en unités lexicales, y compris pour les langues CJK.
		const splitWords = (s: string) => getTranslationTrimUnits(s).map((unit) => unit.text);
		const originalWords = splitWords(originalTranslationText);

		type IndexedToken = { value: string; sourceWordIndex: number };
		type MatchCandidate = {
			tokenStart: number;
			tokenEnd: number;
			similarity: number;
		};

		// Transforme un texte en tokens normalisés tout en conservant l'index
		// du mot source. Les tokens vides (ex: ponctuation seule) sont ignorés.
		const toIndexedTokens = (text: string): IndexedToken[] =>
			splitWords(text)
				.map((word, sourceWordIndex) => ({
					value: normalizeWord(word),
					sourceWordIndex
				}))
				.filter((token) => token.value.length > 0);

		const normalizeTextForFuzzy = (text: string) =>
			text
				.replace(/\u00A0/g, ' ')
				.normalize('NFKD')
				.replace(/\p{M}/gu, '')
				.toLowerCase()
				.replace(/[\u2018\u2019\u02BC\uFF07]/g, "'")
				.replace(/[\u2013\u2014]/g, '-')
				.replace(/\s*-\s*/g, '-')
				.replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
				.replace(/\s+/g, ' ')
				.trim();

		const levenshteinDistance = (left: string, right: string): number => {
			if (left === right) return 0;
			if (left.length === 0) return right.length;
			if (right.length === 0) return left.length;

			const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
			const current = new Array<number>(right.length + 1).fill(0);

			for (let i = 1; i <= left.length; i++) {
				current[0] = i;
				for (let j = 1; j <= right.length; j++) {
					const substitutionCost = left[i - 1] === right[j - 1] ? 0 : 1;
					current[j] = Math.min(
						current[j - 1] + 1,
						previous[j] + 1,
						previous[j - 1] + substitutionCost
					);
				}
				for (let j = 0; j <= right.length; j++) {
					previous[j] = current[j];
				}
			}

			return previous[right.length];
		};

		const getSimilarity = (left: string, right: string): number => {
			const normalizedLeft = normalizeTextForFuzzy(left);
			const normalizedRight = normalizeTextForFuzzy(right);
			if (!normalizedLeft || !normalizedRight) return 0;
			if (normalizedLeft === normalizedRight) return 1;
			const maxLength = Math.max(normalizedLeft.length, normalizedRight.length);
			if (maxLength === 0) return 1;
			return 1 - levenshteinDistance(normalizedLeft, normalizedRight) / maxLength;
		};

		const originalTokens = toIndexedTokens(originalTranslationText);

		/**
		 * Étend l'index de fin vers les ponctuations isolées qui suivent.
		 *
		 * @param {number} tokenEnd Index du dernier token normalisé matché.
		 * @returns {number} Index de fin dans les unités de traduction originales.
		 */
		const getEndWordIndexWithFollowingPunctuation = (tokenEnd: number): number => {
			let endWordIndex = originalTokens[tokenEnd].sourceWordIndex;

			while (
				endWordIndex < originalWords.length - 1 &&
				PUNCTUATION_ONLY_TEXT_REGEX.test(originalWords[endWordIndex + 1].trim()) &&
				!OPENING_PUNCTUATION_ONLY_TEXT_REGEX.test(originalWords[endWordIndex + 1].trim())
			) {
				endWordIndex++;
			}

			return endWordIndex;
		};

		/**
		 * Étend l'index de début vers les ponctuations ouvrantes isolées qui précèdent.
		 *
		 * @param {number} tokenStart Index du premier token normalisé matché.
		 * @returns {number} Index de début dans les unités de traduction originales.
		 */
		const getStartWordIndexWithPreviousOpeningPunctuation = (tokenStart: number): number => {
			let startWordIndex = originalTokens[tokenStart].sourceWordIndex;

			while (
				startWordIndex > 0 &&
				OPENING_PUNCTUATION_ONLY_TEXT_REGEX.test(originalWords[startWordIndex - 1].trim())
			) {
				startWordIndex--;
			}

			return startWordIndex;
		};

		const chooseBestCandidate = (candidates: MatchCandidate[]): MatchCandidate => {
			const previousStart = this.startWordIndex ?? 0;
			let bestCandidate = candidates[0];
			let bestDistance = Math.abs(
				originalTokens[bestCandidate.tokenStart].sourceWordIndex - previousStart
			);

			for (let i = 1; i < candidates.length; i++) {
				const candidate = candidates[i];
				const candidateDistance = Math.abs(
					originalTokens[candidate.tokenStart].sourceWordIndex - previousStart
				);
				if (
					candidate.similarity > bestCandidate.similarity ||
					(candidate.similarity === bestCandidate.similarity && candidateDistance < bestDistance)
				) {
					bestCandidate = candidate;
					bestDistance = candidateDistance;
				}
			}

			return bestCandidate;
		};

		const currentTokens = toIndexedTokens(this.text);

		// Si le texte courant est vide/invalide après normalisation,
		// ou plus long que l'original, aucun alignement fiable n'est possible.
		if (
			currentTokens.length === 0 ||
			originalTokens.length === 0 ||
			currentTokens.length > originalTokens.length
		) {
			this.isBruteForce = true;
			return;
		}

		// Cas simple: contenu identique après normalisation.
		// On force isBruteForce à false pour éviter un état stale à true.
		const sameNormalizedContent =
			originalTokens.length === currentTokens.length &&
			originalTokens.every((token, i) => token.value === currentTokens[i].value);
		if (sameNormalizedContent) {
			this.startWordIndex = getStartWordIndexWithPreviousOpeningPunctuation(0);
			this.endWordIndex = getEndWordIndexWithFollowingPunctuation(originalTokens.length - 1);
			this.isBruteForce = false;
			return;
		}

		// Recherche d'une correspondance contiguë du texte courant dans le texte original.
		const candidates: MatchCandidate[] = [];
		for (let i = 0; i <= originalTokens.length - currentTokens.length; i++) {
			let ok = true;
			for (let j = 0; j < currentTokens.length; j++) {
				if (originalTokens[i + j].value !== currentTokens[j].value) {
					ok = false;
					break;
				}
			}
			if (ok) {
				candidates.push({
					tokenStart: i,
					tokenEnd: i + currentTokens.length - 1,
					similarity: 1
				});
			}
		}

		if (candidates.length === 0) {
			const currentTextForFuzzy = currentTokens.map((token) => token.value).join(' ');
			const fuzzyCandidates: MatchCandidate[] = [];
			const minWindowSize = Math.max(1, currentTokens.length - 2);
			const maxWindowSize = Math.min(originalTokens.length, currentTokens.length + 2);

			for (let windowSize = minWindowSize; windowSize <= maxWindowSize; windowSize++) {
				for (let tokenStart = 0; tokenStart <= originalTokens.length - windowSize; tokenStart++) {
					const tokenEnd = tokenStart + windowSize - 1;
					const candidateText = originalTokens
						.slice(tokenStart, tokenEnd + 1)
						.map((token) => token.value)
						.join(' ');
					const similarity = getSimilarity(currentTextForFuzzy, candidateText);
					if (similarity >= 0.95) {
						fuzzyCandidates.push({
							tokenStart,
							tokenEnd,
							similarity
						});
					}
				}
			}

			if (fuzzyCandidates.length === 0) {
				this.isBruteForce = true;
				return;
			}

			const bestFuzzyCandidate = chooseBestCandidate(fuzzyCandidates);
			this.startWordIndex = getStartWordIndexWithPreviousOpeningPunctuation(
				bestFuzzyCandidate.tokenStart
			);
			this.endWordIndex = getEndWordIndexWithFollowingPunctuation(bestFuzzyCandidate.tokenEnd);
			this.isBruteForce = false;
			return;
		}

		const bestCandidate = chooseBestCandidate(candidates);
		this.startWordIndex = getStartWordIndexWithPreviousOpeningPunctuation(bestCandidate.tokenStart);
		this.endWordIndex = getEndWordIndexWithFollowingPunctuation(bestCandidate.tokenEnd);
		this.isBruteForce = false;
	}
}

export class PredefinedSubtitleTranslation extends Translation {
	constructor(text: string) {
		super(text, 'completed by default');

		if (text === undefined) return; // déserialisation

		if (text.length > 0) {
			this.type = 'predefined';
		} else {
			this.type = 'other';
		}
	}
}
