import { Quran } from '$lib/classes/Quran';
import { getTranscriptReferenceLogicalParts } from '$lib/services/TranscriptMarkup';
import {
	VerseTranslation,
	getTranslationTrimUnits,
	getTranslationWordCount,
	type TranslationInlineStyleRun
} from '$lib/classes/Translation.svelte';
import type { SpeechClip } from '$lib/classes/SpeechClip.svelte';
import {
	getStructuredTranslationDraft,
	serializeStructuredTranslation,
	unwrapConvertedTranslationQuotations
} from '$lib/services/StructuredTranslationService';

/**
 * Recompose un texte de transcription marque apres une coupe entre deux mots.
 *
 * @param {string} text Texte source contenant des marqueurs Quran ou citation.
 * @param {number} leftWordCount Nombre de mots conserves dans la partie gauche.
 * @param {number} totalWordCount Nombre total de mots alignes du clip.
 * @returns {Promise<[string, string] | null>} Textes gauche et droit, ou `null` si le decoupage ne peut pas etre resolu.
 */
export async function splitTranscriptTextAtWordBoundary(
	text: string,
	leftWordCount: number,
	totalWordCount: number
): Promise<[string, string] | null> {
	const logicalParts = getTranscriptReferenceLogicalParts(text);
	if (leftWordCount <= 0 || leftWordCount >= totalWordCount) return null;
	if (!logicalParts) {
		const tokens = text.trim().split(/\s+/).filter(Boolean);
		if (tokens.length !== totalWordCount) return null;
		return [tokens.slice(0, leftWordCount).join(' '), tokens.slice(leftWordCount).join(' ')];
	}

	const counts = logicalParts.map((part) => part.wordCount);
	const unknownIndexes = counts.flatMap((count, index) => (count === null ? [index] : []));
	const knownCount = counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);

	if (unknownIndexes.length === 1) {
		const inferredCount = totalWordCount - knownCount;
		if (inferredCount < 0) return null;
		counts[unknownIndexes[0]] = inferredCount;
	} else if (unknownIndexes.length > 1) {
		try {
			await Quran.load();
			for (const index of unknownIndexes) {
				const reference = logicalParts[index].quranReference;
				if (!reference) return null;
				const verse = await Quran.getVerse(reference.surah, reference.verse);
				if (!verse) return null;
				counts[index] = verse.words.length;
			}
		} catch {
			return null;
		}
	}

	const resolvedCounts = counts.map((count) => count ?? -1);
	if (resolvedCounts.some((count) => count < 0)) return null;
	if (resolvedCounts.reduce((sum, count) => sum + count, 0) !== totalWordCount) return null;

	const leftParts: string[] = [];
	const rightParts: string[] = [];
	let wordCursor = 0;
	for (const [index, part] of logicalParts.entries()) {
		const wordCount = resolvedCounts[index];
		if (wordCount === 0) continue;

		const leftCount = Math.max(0, Math.min(wordCount, leftWordCount - wordCursor));
		const rightCount = wordCount - leftCount;
		const words = part.text.trim().split(/\s+/).filter(Boolean);

		/**
		 * Ajoute la portion d'un marqueur qui appartient a un cote du split.
		 * @param {string[]} target Tableau de sortie a completer.
		 * @param {number} start Index local de debut.
		 * @param {number} count Nombre de mots a ajouter.
		 * @returns {boolean} `true` si la portion a ete reconstruite.
		 */
		const appendSlice = (target: string[], start: number, count: number): boolean => {
			if (count === 0) return true;
			if (part.referenceType === 'quran') {
				const reference = part.quranReference;
				if (!reference) return false;
				if (count === wordCount) {
					target.push(`{{${part.text}}}`);
					return true;
				}
				const referenceStart = reference.startWord ?? 1;
				const rangeStart = referenceStart + start;
				const rangeEnd = rangeStart + count - 1;
				target.push(`{{${reference.surah}:${reference.verse}:${rangeStart}-${rangeEnd}}}`);
				return true;
			}

			if (words.length !== wordCount) return false;
			const slice = words.slice(start, start + count).join(' ');
			target.push(part.referenceType === 'citation' ? `{{${slice}}}` : slice);
			return true;
		};

		if (!appendSlice(leftParts, 0, leftCount)) return null;
		if (!appendSlice(rightParts, leftCount, rightCount)) return null;
		wordCursor += wordCount;
	}

	const leftText = leftParts.join(' ').trim();
	const rightText = rightParts.join(' ').trim();
	return leftText && rightText ? [leftText, rightText] : null;
}

/**
 * Réattribue les plages officielles selon leur référence, même après l'insertion d'une citation.
 * @param {SpeechClip} clip Segment en cours de modification.
 * @param {string} nextSource Texte source après saisie.
 * @returns {void} Met à jour les traductions dans la commande appelante.
 */
export function alignSpeechTranslations(clip: SpeechClip, nextSource: string): void {
	for (const translation of Object.values(clip.translations)) {
		if (!(translation instanceof VerseTranslation) || !translation.isStructuredTranslation)
			continue;
		const draft =
			unwrapConvertedTranslationQuotations(clip.text, nextSource, translation.text) ??
			getStructuredTranslationDraft(nextSource, translation.text);
		const old = getStructuredTranslationDraft(clip.text, translation.text);
		// Un changement de texte libre ne modifie ni les blocs, ni les réglages optionnels des occurrences répétées.
		if (
			old.anchors.length === draft.anchors.length &&
			old.anchors.every(
				(anchor, index) =>
					anchor.type === draft.anchors[index].type &&
					(anchor.type === 'citation' || anchor.sourceValue === draft.anchors[index].sourceValue)
			)
		)
			continue;
		const unmatched = old.anchors.filter((anchor) => anchor.type === 'quran');
		const segments: typeof translation.quranSegments = {};
		for (const [index, anchor] of draft.anchors.entries()) {
			if (anchor.type !== 'quran') continue;
			const found = unmatched.findIndex((previous) => previous.sourceValue === anchor.sourceValue);
			if (found < 0) continue;
			const previous = unmatched.splice(found, 1)[0];
			const settings = translation.quranSegments[previous.id];
			if (settings?.reference === anchor.sourceValue) segments['quran-' + index] = settings;
		}
		translation.text = serializeStructuredTranslation(draft);
		translation.quranSegments = segments;
	}
}

/**
 * Conserve les styles des mots d'un intervalle et les ramène à sa première position.
 * @param {TranslationInlineStyleRun[]} runs Styles du texte d'origine.
 * @param {number} start Premier mot inclus.
 * @param {number} end Premier mot exclu.
 * @returns {TranslationInlineStyleRun[]} Styles de la portion.
 */
export function sliceSpeechRuns(
	runs: TranslationInlineStyleRun[],
	start: number,
	end: number
): TranslationInlineStyleRun[] {
	return runs
		.filter((run) => run.endWordIndex >= start && run.startWordIndex < end)
		.map((run) => ({
			...run,
			startWordIndex: Math.max(run.startWordIndex, start) - start,
			endWordIndex: Math.min(end - 1, run.endWordIndex) - start
		}));
}

type SpeechContent = Pick<SpeechClip, 'text' | 'translations' | 'arabicInlineStyleRuns'>;

/**
 * Découpe une zone libre de la traduction aux limites des unités affichées.
 * La coupe au prorata reste une estimation à revoir si la zone chevauche la frontière.
 * @param {string} value Zone traduite.
 * @param {string} left Texte source conservé avant la coupe.
 * @param {string} right Texte source conservé après la coupe.
 * @returns {[string,string]} Portions disjointes de la traduction.
 */
function divideText(value: string, left: string, right: string): [string, string] {
	if (!right.trim()) return [value, ''];
	if (!left.trim()) return ['', value];
	const units = getTranslationTrimUnits(value);
	const leftSize = getTranslationWordCount(left);
	const index = Math.round((units.length * leftSize) / (leftSize + getTranslationWordCount(right)));
	const at = units[index]?.startIndex ?? value.length;
	return [value.slice(0, at), value.slice(at)];
}

/**
 * Découpe le contenu en utilisant l'ordre des ancres, y compris si un même verset revient plusieurs fois.
 * @param {SpeechContent} source Contenu avant découpage.
 * @param {[string,string]} parts Textes source déjà découpés à la frontière des mots.
 * @returns {[SpeechContent,SpeechContent]} Deux contenus éditables sans dictionnaire partagé.
 */
export function splitSpeechContent(
	source: SpeechContent,
	parts: [string, string]
): [SpeechContent, SpeechContent] {
	const total = getTranslationWordCount(source.text);
	const cut = getTranslationWordCount(parts[0]);
	const remaining = getTranslationWordCount(parts[1]);
	const result: [SpeechContent, SpeechContent] = [
		{
			text: parts[0],
			translations: {},
			arabicInlineStyleRuns: sliceSpeechRuns(source.arabicInlineStyleRuns, 0, cut)
		},
		{
			text: parts[1],
			translations: {},
			arabicInlineStyleRuns: sliceSpeechRuns(
				source.arabicInlineStyleRuns,
				Math.max(0, total - remaining),
				total
			)
		}
	];
	for (const [edition, original] of Object.entries(source.translations)) {
		const old = getStructuredTranslationDraft(source.text, original.text);
		const left = getStructuredTranslationDraft(parts[0], '');
		const right = getStructuredTranslationDraft(parts[1], '');
		const offset = old.anchors.length - right.anchors.length;
		const shared = left.anchors.length > offset;
		left.freeTexts = old.freeTexts.slice(0, left.anchors.length + 1);
		right.freeTexts = old.freeTexts.slice(offset);
		if (shared) {
			// Une ancre fractionnée ne doit emporter ni le texte précédent ni le texte suivant.
			left.freeTexts[left.anchors.length] = '';
			right.freeTexts[0] = '';
		} else {
			[left.freeTexts[offset], right.freeTexts[0]] = divideText(
				old.freeTexts[offset],
				left.sourceFreeTexts[offset],
				right.sourceFreeTexts[0]
			);
		}
		for (const [side, draft] of [left, right].entries()) {
			const translation = new VerseTranslation('', original.text ? 'to review' : 'to translate');
			translation.isStructuredTranslation = true;
			translation.isBruteForce = true;
			for (const anchor of draft.anchors) {
				const index = anchor.index + (side ? offset : 0);
				const previous = old.anchors[index];
				if (anchor.type === 'citation') {
					anchor.value =
						shared && index === offset
							? divideText(
									previous.value,
									left.anchors[offset].sourceValue,
									right.anchors[0].sourceValue
								)[side]
							: previous.value;
				} else if (original instanceof VerseTranslation) {
					// La traduction officielle ne se découpe pas automatiquement selon les mots arabes.
					const segment = original.quranSegments[previous.id];
					if (segment)
						translation.quranSegments[anchor.id] = { ...segment, reference: anchor.sourceValue };
				}
			}
			translation.text = serializeStructuredTranslation(draft).trim();
			if (original instanceof VerseTranslation) {
				const count = getTranslationWordCount(translation.text);
				const start = side ? Math.max(0, getTranslationWordCount(original.text) - count) : 0;
				translation.inlineStyleRuns = sliceSpeechRuns(
					original.inlineStyleRuns,
					start,
					start + count
				);
			}
			result[side].translations[edition] = translation;
		}
	}
	return result;
}

/**
 * Rattache les styles et les réglages des références à leur nouvelle position après une fusion.
 * @param {SpeechContent[]} clips Contenus dans l'ordre de la piste.
 * @returns {SpeechContent} Contenu fusionné sans modification des originaux.
 */
export function joinSpeechContent(clips: SpeechContent[]): SpeechContent {
	const sourceTexts = clips.map((clip) => clip.text.trim());
	const merged: SpeechContent = {
		text: sourceTexts.join(' '),
		translations: {},
		arabicInlineStyleRuns: []
	};
	let wordOffset = 0;
	for (const clip of clips) {
		for (const run of clip.arabicInlineStyleRuns)
			merged.arabicInlineStyleRuns.push({
				...run,
				startWordIndex: run.startWordIndex + wordOffset,
				endWordIndex: run.endWordIndex + wordOffset
			});
		wordOffset += getTranslationWordCount(clip.text);
	}
	const editions = new Set(clips.flatMap((clip) => Object.keys(clip.translations)));
	for (const edition of editions) {
		const translations = clips.map((clip) => clip.translations[edition]);
		const translation = new VerseTranslation(
			'',
			translations.every((value) => value?.isStatusComplete())
				? 'reviewed'
				: translations.every((value) => value?.status === 'ai translated')
					? 'ai translated'
					: translations.some((value) => value?.status === 'to review')
						? 'to review'
						: 'to translate'
		);
		let anchorOffset = 0;
		let styleOffset = 0;
		const texts: string[] = [];
		for (const index of clips.keys()) {
			const original = translations[index];
			const draft = getStructuredTranslationDraft(sourceTexts[index], original?.text ?? '');
			if (original instanceof VerseTranslation) {
				for (const anchor of draft.anchors) {
					const settings = original.quranSegments[anchor.id];
					if (anchor.type === 'quran' && settings)
						translation.quranSegments['quran-' + (anchorOffset + anchor.index)] = { ...settings };
				}
				for (const run of original.inlineStyleRuns)
					translation.inlineStyleRuns.push({
						...run,
						startWordIndex: run.startWordIndex + styleOffset,
						endWordIndex: run.endWordIndex + styleOffset
					});
			}
			const text = serializeStructuredTranslation(draft).trim();
			texts.push(text);
			styleOffset += getTranslationWordCount(text);
			anchorOffset += draft.anchors.length;
		}
		translation.text = texts.filter(Boolean).join(' ');
		translation.isStructuredTranslation = true;
		translation.isBruteForce = true;
		merged.translations[edition] = translation;
	}
	return merged;
}

/**
 * Résout les mots affichés dans le compositeur, sans charger de données pendant la saisie.
 * Les références non chargées conservent leur identité pour éviter une fausse correspondance.
 * @param {string} text Texte annoté.
 * @returns {string[]} Suite de mots comparables, accents et vocalisation compris.
 */
function displayedWords(text: string): string[] {
	const parts = getTranscriptReferenceLogicalParts(text);
	if (!parts) return text.trim().split(/\s+/u).filter(Boolean);
	return parts.flatMap((part) => {
		const ref = part.quranReference;
		if (!ref) return part.text.trim().split(/\s+/u).filter(Boolean);
		const verse = Quran.getSurahs()
			.find((surah) => surah.id === ref.surah)
			?.verses.find((verse) => verse.id === ref.verse);
		const first = (ref.startWord ?? 1) - 1;
		const last = ref.endWord ?? verse?.words.length ?? 0;
		if (!verse || first < 0 || last <= first || last > verse.words.length)
			return ['{{' + part.text + '}}'];
		return verse.words.slice(first, last).map((word) => word.arabic);
	});
}

/**
 * Vérifie qu'une modification de balisage conserve chaque mot à sa place.
 * @param {string} before Ancien contenu.
 * @param {string} after Nouveau contenu.
 * @returns {boolean} Identité du texte prononcé, espaces et délimiteurs exclus.
 */
export function hasSameSpeechWords(before: string, after: string): boolean {
	const original = displayedWords(before);
	const next = displayedWords(after);
	return (
		original.length === next.length &&
		original.every((word, index) => word.normalize('NFC') === next[index].normalize('NFC'))
	);
}
