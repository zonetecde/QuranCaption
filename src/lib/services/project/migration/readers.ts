import { getVerseWordCount, validInclusiveRange, validQuranAlignment } from '$lib/core/quran';
import {
	sliceWordRuns,
	validReference,
	type SpeechPart,
	type TranslationInlineStyleRun
} from '$lib/core/speechParts';
import type { ClipData } from '$lib/core/document';
import { Quran } from '$lib/classes/quran/Quran';
import {
	getTranslationTrimUnitCount,
	sliceTranslationTrimUnits
} from '$lib/classes/translations/Translation.svelte';

type Translation = {
	type: string;
	text: string;
	status: string;
	reviewReason?: string;
	manuallyEdited?: boolean;
	startWordIndex: number;
	endWordIndex: number;
	isBruteForce: boolean;
	inlineStyleRuns?: TranslationInlineStyleRun[];
	wbwRanges?: unknown[];
	quranSegments?: Record<
		string,
		{
			reference: string;
			manualText: string;
			startUnitIndex: number;
			endUnitIndex: number;
			isBruteForce: boolean;
		}
	>;
};
export type LegacyClip = ClipData & {
	text: string;
	translations: Record<string, Translation>;
	surah: number;
	verse: number;
	startWordIndex: number;
	endWordIndex: number;
	arabicInlineStyleRuns?: TranslationInlineStyleRun[];
	alignmentMetadata?: { refFrom: string; refTo: string; words: { start: number; end: number }[] };
};
export type Verses = Record<string, Record<string, string>>;

/** @param {LegacyClip} clip Copie historique. @param {Verses} sources Versets sauvegardés.
 * @param {Set<string>} issues Passages à contrôler. @returns {Promise<void>} Coordonnées inclusives V4. */
export async function readRecitation(clip: LegacyClip, sources: Verses, issues: Set<string>) {
	const { surah, verse, alignmentMetadata: a } = clip;
	const key = surah + ':' + verse;
	if (clip.type === 'Subtitle') {
		clip.type = 'quran-verse';
		const count = getVerseWordCount(surah, verse);
		const words = (await Quran.getVerse(surah, verse))?.words.map((w) => w.arabic);
		const saved = clip.text.trim().split(/\s+/).join(' ');
		if (words && words.slice(clip.startWordIndex, clip.endWordIndex + 1).join(' ') !== saved) {
			const length = saved.split(' ').length;
			const hits = words.flatMap((_, i) =>
				words.slice(i, i + length).join(' ') === saved ? [i] : []
			);
			if (hits.length === 1) {
				clip.startWordIndex = hits[0];
				clip.endWordIndex = hits[0] + length - 1;
				clip.isFullVerse = length === count;
				clip.isLastWordsOfVerse = clip.endWordIndex === count - 1;
			} else issues.add(key + ' #' + clip.id);
		}
		if (!validInclusiveRange(clip.startWordIndex, clip.endWordIndex, count, 0)) {
			// Aucun autre verset ne doit prendre la place d'un passage incertain.
			issues.add(key + ' #' + clip.id);
			clip.type = 'Pre-defined Subtitle';
			clip.predefinedSubtitleType = 'Other';
		}
		if (
			a &&
			(!validQuranAlignment(a.refFrom, a.refTo, a.words) || a.words.some((w) => w.end < w.start))
		) {
			issues.add(key + ' #' + clip.id);
			delete clip.alignmentMetadata;
		}
	}
	for (const [name, tr] of Object.entries(clip.translations)) {
		if (tr.type !== 'verse') continue;
		const full = sources[name]?.[key];
		if (!tr.text && !full) issues.add(name + ' ' + key + ' #' + clip.id);
		if (
			!Number.isSafeInteger(tr.startWordIndex) ||
			tr.startWordIndex < 0 ||
			!Number.isSafeInteger(tr.endWordIndex) ||
			tr.endWordIndex < tr.startWordIndex
		) {
			tr.startWordIndex = tr.endWordIndex = 0;
			tr.isBruteForce = true;
		}
		if (
			!tr.isBruteForce &&
			(!full || sliceTranslationTrimUnits(full, tr.startWordIndex, tr.endWordIndex) !== tr.text)
		) {
			tr.isBruteForce = true;
		}
	}
}

/** @param {LegacyClip} clip Segment Minbar. @param {string[]} names Langues actives.
 * @param {Verses} sources Versets par langue. @param {Set<string>} issues Anomalies locales.
 * @returns {ClipData} Occurrences et traductions liées par identité, même en cas de répétition. */
export function readSpeech(
	clip: LegacyClip,
	names: string[],
	sources: Verses,
	issues: Set<string>
): ClipData {
	const { text, translations, arabicInlineStyleRuns, ...base } = clip;
	const marker = /\{\{([^{}]*)\}\}/g;
	const slots = text.split(marker);
	const parts: SpeechPart[] = [];
	let offset = 0;
	for (const [index, value] of slots.entries()) {
		const id = 'p' + clip.id + '_' + index;
		const match = index % 2 && /^(\d{1,3}):(\d{1,3})(?::(\d+)-(\d+))?$/.exec(value.trim());
		const ref = match
			? {
					surah: +match[1],
					verse: +match[2],
					startWord: match[3] ? +match[3] : null,
					endWord: match[4] ? +match[4] : null
				}
			: null;
		const valid = ref && validReference(ref);
		if ((ref && !valid) || (!value.trim() && index % 2) || /\{\{|\}\}/.test(value))
			issues.add('#' + clip.id);
		const length = valid
			? (ref.endWord ?? getVerseWordCount(ref.surah, ref.verse)) - (ref.startWord ?? 1) + 1
			: (value.match(/\S+/g)?.length ?? 0);
		const inlineStyleRuns = sliceWordRuns(arabicInlineStyleRuns ?? [], offset, offset + length);
		offset += length;
		parts.push(
			valid
				? { id, type: 'quran', reference: ref, inlineStyleRuns }
				: { id, type: index % 2 ? 'citation' : 'text', text: value, inlineStyleRuns }
		);
	}
	const result: ClipData = { ...base, type: 'speech-segment', parts, translations: {} };
	for (const name of names) {
		const tr = translations[name];
		const raw = tr?.text ?? '';
		let values = raw.split(marker);
		// Minbar conserve parfois le marqueur d'avant une coupe. La sélection liée fait foi.
		if (values.length === slots.length) {
			for (const [i, p] of parts.entries()) {
				if (p.type !== 'quran' || values[i].trim() === slots[i].trim()) continue;
				issues.add(name + ' #' + clip.id + ' ' + values[i]);
				if (!/^\d{1,3}:\d{1,3}(?::\d+-\d+)?$/.test(values[i].trim())) {
					values[i - 1] += values[i];
				}
			}
		} else {
			if (raw) issues.add(name + ' #' + clip.id);
			let index = 0;
			values = [
				raw.replace(marker, (literal: string, token: string) => {
					const segment = tr?.quranSegments?.['quran-' + index++];
					if (!/^\d{1,3}:\d{1,3}(?::\d+-\d+)?$/.test(token.trim())) return token;
					if (segment?.reference !== token.trim()) return literal;
					const full = sources[name]?.[token.trim().split(':').slice(0, 2).join(':')];
					if (segment.isBruteForce) return segment.manualText || literal;
					return full
						? sliceTranslationTrimUnits(full, segment.startUnitIndex, segment.endUnitIndex)
						: literal;
				})
			];
		}
		let start = 0;
		const translated = parts.map((p, i) => {
			const value = values[i] ?? '';
			const type = p.type;
			if (type === 'quran') {
				const key = p.reference.surah + ':' + p.reference.verse;
				const full = sources[name]?.[key];
				const segment = tr?.quranSegments?.['quran-' + (i - 1) / 2];
				const selection =
					segment?.reference === slots[i].trim()
						? {
								startUnitIndex: segment.startUnitIndex,
								endUnitIndex: segment.endUnitIndex,
								manualText: segment.manualText ?? '',
								isBruteForce: segment.isBruteForce
							}
						: undefined;
				if (
					(segment && !selection) ||
					(!selection?.manualText && !full) ||
					(!selection && p.reference.startWord !== null)
				)
					issues.add(name + ' ' + key + ' #' + clip.id);
				const displayed = selection?.isBruteForce
					? selection.manualText
					: selection
						? sliceTranslationTrimUnits(
								full ?? '',
								selection.startUnitIndex,
								selection.endUnitIndex
							)
						: (full ?? '');
				const end = start + getTranslationTrimUnitCount(displayed);
				const inlineStyleRuns = sliceWordRuns(tr?.inlineStyleRuns ?? [], start, end);
				start = end;
				return [p.id, { type, selection, inlineStyleRuns }];
			}
			const end = start + getTranslationTrimUnitCount(value);
			const inlineStyleRuns = sliceWordRuns(tr?.inlineStyleRuns ?? [], start, end);
			start = end;
			return [p.id, { type, text: value, inlineStyleRuns }];
		});
		result.translations![name] = {
			type: 'speech',
			status: tr?.status ?? 'to translate',
			reviewReason: tr?.reviewReason,
			manuallyEdited: tr?.manuallyEdited,
			parts: Object.fromEntries(translated)
		};
	}
	return result;
}
