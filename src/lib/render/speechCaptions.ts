import { absoluteAt, relativeSeconds, timelineMs, toMs } from '$lib/core/time';
import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import {
	formatVerseNumberNumerals,
	getInlineStyleFlagsForWordIndex,
	normalizeTranslationWbwRanges,
	tokenizeTranslationText
} from '$lib/classes/translations/Translation.svelte';
import { speechSeparator, type QuranTranscriptReference } from '$lib/core/speechParts';
import { resolveQuranTextTags } from '$lib/services/quran/QuranTextTagResolver.svelte';
import { isWordByWordVisualEnabled } from '$lib/services/styles/StyleVisualResolver';
import type { TimeRange } from '$lib/services/export/exportRanges';
import { getDecorativeBracketGlyphs } from './decorativeBrackets';
import type { Layer, Run, Values } from './nativeCaptions';
import { verseNumberRun, type SceneSource } from './nativeDecorations';
import { collapseSalawatDisplaySegments } from './salawat';
import { verseMarker, verseMarkerFont } from '$lib/classes/quran/calligraphy';
import { translatedParts, getTranscriptReferenceRenderParts } from './transcriptReferences';

type SpeechSource = Pick<SceneSource, 'project' | 'editWords' | 'preview'> &
	Partial<Pick<SceneSource, 'curve'>>;

type SpeechReferences = {
	first: Map<string, string>;
	continuations: Set<string>;
};

/**
 * Indexe les citations sans reparcourir toute la piste à chaque image.
 * @param {SpeechClip[]} clips Sous-titres ordonnés.
 * @param {TimeRange[]} [ranges] Intervalles conservés dans la vidéo, hors fenêtre de prévisualisation.
 * @param {SpeechSource['project']} [project] Projet pour résoudre le texte et les réglages du calque.
 * @param {string} [id] Calque source ou édition traduite.
 * @returns {SpeechReferences} Premières occurrences et jonctions entre passages coraniques.
 */
export function speechReferences(
	clips: SpeechClip[],
	ranges?: TimeRange[],
	project?: SpeechSource['project'],
	id = 'arabic'
): SpeechReferences {
	const styles = project?.content.videoStyle.getStylesOfTarget(id + '-quran');
	const first = new Map<string, string>();
	const continuations = new Set<string>();
	// Un silence ou un changement de verset ne termine pas la citation.
	let retained: string | undefined;
	let excluded: string | undefined;
	let segment = 0;
	for (const clip of clips) {
		while (ranges && segment < ranges.length && ranges[segment].end <= clip.startTime) {
			segment++;
			excluded = undefined;
		}
		const visible = !ranges || ranges[segment]?.start < clip.endTime;
		// L'aperçu hors sélection ne doit pas modifier les jonctions de l'export.
		let previous = visible ? retained : excluded;
		for (const part of clip.parts) {
			if (part.type !== 'quran') {
				if (/[^\s\p{P}]/u.test(part.text)) previous = undefined;
				continue;
			}
			const key = part.reference.surah + ':' + part.reference.verse;
			if (!first.has(key)) first.set(key, part.id);
			// Une traduction absente ne porte aucun signe. Un verset sans ornements sépare les paires.
			if (project && id !== 'arabic') {
				const tr = clip.translations[id];
				if (!tr || !project.content.projectTranslation.resolveSpeechQuranText(id, tr, part).trim())
					continue;
			}
			if (
				styles &&
				!styles.getEffectiveValue('show-decorative-brackets', clip.id, clip.startTime)
			) {
				previous = undefined;
				continue;
			}
			if (previous) {
				continuations.add(previous + ':end');
				continuations.add(part.id + ':start');
			}
			previous = part.id;
		}
		if (visible) retained = previous;
		excluded = visible ? undefined : previous;
	}
	return { first, continuations };
}

const inlineKeys = [
	'font-family',
	'font-size',
	'font-weight',
	'enable-italic',
	'letter-spacing',
	'word-spacing',
	'text-transform',
	'text-color',
	'text-neon-enable',
	'text-neon-color',
	'text-intensity',
	'text-glow-enable',
	'text-glow-color',
	'text-glow-blur',
	'opacity',
	'effects-enable',
	'blur',
	'contrast',
	'brightness',
	'verse-number-color',
	'show-verse-number',
	'verse-number-style',
	'verse-number-use-text-color',
	'verse-number-numeral-system',
	'verse-number-format',
	'verse-number-position',
	'mushaf-style',
	'show-decorative-brackets',
	'decorative-brackets-font-family'
] as const;

/**
 * Résout une catégorie au temps de la scène, y compris les surcharges du clip.
 * @param {SpeechSource} source Révision explicite.
 * @param {Layer} row Paragraphe original ou traduction.
 * @param {number} clipId Identifiant du sous-titre.
 * @param {number} time Temps absolu en millisecondes.
 * @param {'quran'|'citation'} category Type de contenu.
 * @returns {{prefix:string,values:Values}} Clés pour le cache de rendu et valeurs courantes.
 */
function inlineStyles(
	source: SpeechSource,
	row: Layer,
	clipId: number,
	time: number,
	category: 'quran' | 'citation'
) {
	const prefix = clipId + ':' + category + ':';
	const target = source.project.content.videoStyle.getStylesOfTarget(row.id + '-' + category);
	const values: Values = {};
	for (const key of inlineKeys) {
		if (
			!values['effects-enable'] &&
			(key === 'blur' || key === 'contrast' || key === 'brightness')
		) {
			row.styles[prefix + key] = key === 'blur' ? 0 : 100;
			continue;
		}
		const id =
			key === 'verse-number-color' &&
			category === 'quran' &&
			target.getEffectiveValue(
				row.id === 'arabic' ? 'verse-number-use-text-color' : 'verse-number-use-translation-color',
				clipId,
				time
			)
				? 'text-color'
				: key;
		const style = target.findStyle(id);
		const preview = style && source.preview?.(style, clipId);
		const value = preview ?? target.getEffectiveValue(id, clipId, time);
		if (preview === undefined)
			source.curve?.(row, style, target.getEffectiveKeyframes(id, clipId), prefix + key);
		values[key] = value;
		if (value !== undefined) row.styles[prefix + key] = value;
	}
	return { prefix, values };
}

/**
 * Détermine le numéro d'une première citation traduite.
 * @param {QuranTranscriptReference} reference Ancre du texte original.
 * @param {string} partId Identifiant de l'occurrence.
 * @param {Values} styles Styles Quran de l'édition.
 * @param {SpeechReferences} refs Index de la scène.
 * @returns {string} Numéro formaté, vide pour une continuation.
 */
function translatedNumber(
	reference: QuranTranscriptReference,
	partId: string,
	styles: Values,
	refs: SpeechReferences
): string {
	const { surah, verse, startWord } = reference;
	if (
		!styles['show-verse-number'] ||
		(startWord ?? 1) !== 1 ||
		refs.first.get(surah + ':' + verse) !== partId
	)
		return '';
	const numerals = String(styles['verse-number-numeral-system']);
	const number = resolveQuranTextTags(String(styles['verse-number-format'] ?? '<number>. '), {
		surah: formatVerseNumberNumerals(surah, numerals),
		number: formatVerseNumberNumerals(verse, numerals)
	});
	if (styles['verse-number-position'] === 'after') return number.replace(/^\S/, ' $&');
	return number.replace(/\S$/, '$& ');
}

/**
 * Construit les fragments natifs et les correspondances temporelles de la parole.
 * @param {SpeechSource} source Révision de la scène.
 * @param {Layer} row Paragraphe à remplir.
 * @param {SpeechClip[]} clips Sous-titres du groupe visuel.
 * @param {SpeechReferences} refs Références de la piste.
 * @param {number} time Temps média.
 * @returns {void} Fragments et timings prêts pour le moteur partagé.
 */
export function speechContent(
	source: SpeechSource,
	row: Layer,
	clips: SpeechClip[],
	refs: SpeechReferences,
	time: number
): void {
	const { id, styles } = row;
	const original = id === 'arabic';
	styles.speech = true;
	if (original) styles['text-direction'] = styles['text-orientation'] !== 'ltr';
	const timed =
		!!styles['animation-13'] ||
		isWordByWordVisualEnabled((key) => styles[key] as string | boolean | number);
	const times: number[][] = [];
	const runs: Array<Run & { referenceType?: string }> = [];
	for (const clip of clips) {
		const tr = original ? undefined : clip.translations[id];
		if (!original && !tr) continue;
		const quran = clip.parts.some((part) => part.type === 'quran')
			? inlineStyles(source, row, clip.id, time, 'quran')
			: undefined;
		const q = quran?.values ?? {};
		const parts = tr
			? translatedParts(source.project.content.projectTranslation, clip, id, tr)
			: getTranscriptReferenceRenderParts(
					clip.parts,
					String(q['mushaf-style']),
					String(q['font-family']),
					Boolean(q['show-verse-number'])
				);
		const citation = parts.some((part) => part.isCitation)
			? inlineStyles(source, row, clip.id, time, 'citation')
			: undefined;
		const words = timed ? (clip.alignmentMetadata?.words ?? []) : [];
		const linked = tr && words.length && parts.some((part) => tr.parts[part.id].wbwRanges?.length);
		const start = times.length;
		if (original || linked) {
			for (const i of clip.wordLinks ?? []) {
				if (i > 0 && i < words.length) (row.links ??= []).push(start + i);
			}
			const origin = timelineMs(clip.startTime);
			for (const word of words) {
				times.push([
					toMs(absoluteAt(origin, relativeSeconds(word.start))),
					toMs(absoluteAt(origin, relativeSeconds(word.end)))
				]);
			}
		}
		if (speechSeparator(runs.at(-1)?.text ?? '', parts.find((part) => part.text)?.text ?? ''))
			runs.push({ text: ' ' });
		let current = 0;
		for (const part of parts) {
			const origin = current;
			// Une traduction vide consomme tout de même les mots de sa portion source.
			const count = part.sourceWordCount ?? 0;
			if (linked) current = part.sourceWordCount === null ? words.length : origin + count;
			if (!part.text || (part.isQuran && !part.text.trim())) continue;
			const links =
				linked && tr
					? normalizeTranslationWbwRanges(
							tr.parts[part.id].wbwRanges ?? [],
							Math.min(count, words.length - origin),
							part.styleUnitCount
						)
					: [];
			const prefix = part.isQuran ? quran?.prefix : part.isCitation ? citation?.prefix : undefined;
			const base = {
				part: prefix,
				referenceType: part.isQuran ? 'quran' : part.isCitation ? 'citation' : undefined,
				font: part.font
			};

			const brackets =
				part.isQuran && q['show-decorative-brackets']
					? getDecorativeBracketGlyphs(String(q['decorative-brackets-font-family']))
					: null;
			const rtl = original || styles['text-direction'];
			const number =
				!original && part.quranReference
					? translatedNumber(part.quranReference, part.id, q, refs)
					: '';
			const before = q['verse-number-position'] !== 'after';
			const fragment: Run[] = [];
			const tokens = part.words
				? part.words.map((text, wordIndex) => ({ text, wordIndex }))
				: tokenizeTranslationText(part.text);
			for (const { wordIndex, text } of tokens) {
				if (wordIndex === null) {
					fragment.push({ text });
					continue;
				}
				if (part.words && wordIndex) fragment.push({ text: ' ' });
				const unit = wordIndex;
				const indexes = original
					? current < words.length
						? [start + current]
						: []
					: links
							.filter((r) => unit >= r.startUnitIndex && unit <= r.endUnitIndex)
							.map((r) => start + origin + r.arabicWordIndex);
				fragment.push({
					...base,
					text,
					edit: source.editWords ? JSON.stringify([clip.id, id, part.id, unit]) : undefined,
					...getInlineStyleFlagsForWordIndex(part.inlineStyleRuns ?? [], unit),
					words: indexes
				});
				if (original) current++;
			}
			const first = fragment.find((r) => r.words?.length)?.words;
			const last = fragment.findLast((r) => r.words?.length)?.words;
			if (part.words && /^\s/.test(part.text)) runs.push({ text: ' ' });
			// L’espace entre portions doit précéder le numéro ou la parenthèse ouvrante.
			if (((number && before) || brackets) && fragment[0] && !fragment[0].text.trim())
				runs.push(fragment.shift()!);
			if (brackets && !refs.continuations.has(part.id + ':start'))
				runs.push({
					...base,
					text: rtl ? brackets.closing : brackets.opening,
					font: 'QPC2BSML',
					words: first
				});
			const verse =
				number || part.suffix ? verseNumberRun(clip, id, part.id, source.editWords) : undefined;
			const finalWord = last?.slice(-1);
			if (number && before) runs.push({ ...base, ...verse, text: number, words: finalWord });
			runs.push(...fragment);
			if (number && !before) runs.push({ ...base, ...verse, text: number, words: finalWord });
			if (part.suffix) {
				const marker =
					original &&
					part.quranReference &&
					verseMarker(
						q['verse-number-style'],
						part.quranReference.verse,
						q['verse-number-use-text-color'] === false
					);
				runs.push({
					...base,
					text: marker ? ' ' + marker : part.suffix,
					font: marker
						? verseMarkerFont(q['verse-number-style'])
						: (part.suffixFontFamily ?? 'Hafs'),
					...verse,
					words: finalWord
				});
			}
			if (brackets && !refs.continuations.has(part.id + ':end')) {
				// Un retour manuel après le dernier mot ou numéro doit suivre la parenthèse.
				const tail = runs.at(-1)!;
				const lineBreak = tail.lineBreak;
				if (lineBreak) delete tail.lineBreak;
				runs.push({
					...base,
					text: rtl ? brackets.opening : brackets.closing,
					font: 'QPC2BSML',
					words: last,
					lineBreak
				});
			}
		}
	}
	row.runs =
		original && styles['salawat-as-symbol']
			? collapseSalawatDisplaySegments(runs, (parts, text) => ({
					...parts[0],
					text,
					words: parts.flatMap((part) => part.words ?? [])
				}))
			: runs;
	if (times.length) row.times = times;
}
