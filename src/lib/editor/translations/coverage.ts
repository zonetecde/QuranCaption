import {
	SubtitleClip,
	PredefinedSubtitleClip,
	type Clip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { Edition } from '$lib/classes/translations/Edition';
import {
	getTranslationTrimUnits,
	sliceTranslationTrimUnits,
	VerseTranslation
} from '$lib/classes/translations/Translation.svelte';

export type Passage = SubtitleClip | PredefinedSubtitleClip | SpeechClip;
export type Row = {
	clip: Passage;
	index: number;
	group: { size: number };
	position: number;
	parts: SubtitleClip[];
	part: number;
	overlap: number | null;
	reference: string;
};

/**
 * Sépare les reprises de lecture et les extraits discontinus avant tout filtrage.
 * @param {Clip[]} clips Sous-titres dans l'ordre de la piste.
 * @returns {Row[]} Contexte stable de chaque passage.
 */
export function translationRows(track: Clip[]): Row[] {
	const clips = track.filter(
		(c): c is Passage =>
			c instanceof SubtitleClip || c instanceof PredefinedSubtitleClip || c instanceof SpeechClip
	);
	let group = { size: 0 };
	let parts: SubtitleClip[] = [];
	return clips.map((clip, index) => {
		const previous = clips[index - 1];
		const same =
			clip instanceof SubtitleClip &&
			previous instanceof SubtitleClip &&
			previous.getVerseKey() === clip.getVerseKey();
		// Les reprises restent dans le même verset à l’écran, mais pas dans la même analyse de couverture.
		if (!same) group = { size: 0 };
		const overlap =
			same &&
			clip.startWordIndex >= previous.startWordIndex &&
			clip.startWordIndex <= previous.endWordIndex &&
			(clip.startWordIndex !== previous.startWordIndex ||
				clip.endWordIndex !== previous.endWordIndex)
				? previous.endWordIndex
				: null;
		if (!same || !continues(previous, clip)) parts = [];
		if (clip instanceof SubtitleClip) parts.push(clip);
		return {
			clip,
			index,
			group,
			position: ++group.size,
			parts,
			part: parts.length,
			overlap,
			reference: clip instanceof SubtitleClip ? clip.getVerseKey() : '#' + (index + 1)
		};
	});
}

type Problem = {
	kind: 'gap' | 'duplicate' | 'mismatch';
	indices: number[];
	start?: number;
	end?: number;
};

/**
 * @param {SubtitleClip} left Passage précédent.
 * @param {SubtitleClip} right Passage suivant du même verset.
 * @returns {boolean} La récitation avance sans saut ni reprise intégrale.
 */
function continues(left: SubtitleClip, right: SubtitleClip): boolean {
	return (
		!left.isLastWordsOfVerse &&
		right.startWordIndex >= left.startWordIndex &&
		right.startWordIndex <= left.endWordIndex + 1 &&
		right.endWordIndex > left.endWordIndex
	);
}

/**
 * Compare les positions, même lorsque le même mot apparaît plusieurs fois.
 * @param {SubtitleClip[]} parts Extraits ordonnés du verset.
 * @param {(VerseTranslation | null)[]} ranges Traductions comparables.
 * @returns {Problem[]} Chevauchements incohérents dans les deux sens.
 */
function overlapProblems(parts: SubtitleClip[], ranges: (VerseTranslation | null)[]): Problem[] {
	const problems: Problem[] = [];
	for (let i = 0; i < parts.length; i++) {
		const left = ranges[i];
		if (!left || left.isBruteForce) continue;
		for (let j = i + 1; j < parts.length; j++) {
			if (!continues(parts[j - 1], parts[j])) break;
			const right = ranges[j];
			if (!right || right.isBruteForce) continue;
			const arabic = parts[j].startWordIndex <= parts[i].endWordIndex;
			const start = Math.max(left.startWordIndex, right.startWordIndex);
			const end = Math.min(left.endWordIndex, right.endWordIndex);
			if (arabic && start > end) problems.push({ kind: 'mismatch', indices: [i, j] });
			if (!arabic && start <= end)
				problems.push({ kind: 'duplicate', start, end, indices: [i, j] });
		}
	}
	return problems;
}

/**
 * @param {VerseTranslation | undefined | null} t Passage à vérifier.
 * @param {string} source Traduction de référence.
 * @param {number} count Nombre d'unités de la source.
 * @returns {boolean} Les bornes désignent exactement le texte enregistré.
 */
export function comparableRange(
	t: VerseTranslation | undefined | null,
	source: string,
	count: number
): boolean {
	return (
		!!t &&
		!t.isBruteForce &&
		Number.isInteger(t.startWordIndex) &&
		Number.isInteger(t.endWordIndex) &&
		t.startWordIndex >= 0 &&
		t.endWordIndex >= t.startWordIndex &&
		t.endWordIndex < count &&
		t.text.trim().replace(/\s+/g, ' ') ===
			sliceTranslationTrimUnits(source, t.startWordIndex, t.endWordIndex)
	);
}

/**
 * Ne compare que des extraits vérifiables de la même édition. Les bords non récités sont exclus.
 * @param {SubtitleClip[]} parts Occurrence continue.
 * @param {Edition} edition Édition examinée.
 * @param {string} source Texte intégral.
 * @returns {Problem[]} Diagnostic par position dans la source.
 */
export function coverage(parts: SubtitleClip[], edition: Edition, source: string) {
	const units = getTranslationTrimUnits(source);
	const ranges = parts.map((clip) => {
		const t = clip.translations[edition.name];
		return t instanceof VerseTranslation && comparableRange(t, source, units.length) ? t : null;
	});
	return rangeProblems(parts, ranges, units.length);
}

/**
 * @param {SubtitleClip[]} parts Occurrence continue.
 * @param {(VerseTranslation | null)[]} ranges Plages comparables, sans les textes personnalisés.
 * @param {number} count Nombre d'unités de la source.
 * @returns {Problem[]} Anomalies dans les limites récitées.
 */
export function rangeProblems(
	parts: SubtitleClip[],
	ranges: (VerseTranslation | null)[],
	count: number
): Problem[] {
	const problems = overlapProblems(parts, ranges);
	if ((parts.length > 1 || parts[0]?.isFullVerse) && ranges.every(Boolean)) {
		const owners = new Uint8Array(count);
		for (const range of ranges) owners.fill(1, range!.startWordIndex, range!.endWordIndex + 1);
		const first = parts[0].startWordIndex === 0 ? 0 : owners.indexOf(1);
		const last = parts.at(-1)!.isLastWordsOfVerse
			? count - 1
			: Math.max(...ranges.map((r) => r!.endWordIndex));
		for (let i = first; i <= last; i++) {
			if (owners[i]) continue;
			const start = i;
			while (i < last && !owners[i + 1]) i++;
			const indices = ranges.flatMap((r, index) =>
				r!.startWordIndex === i + 1 || r!.endWordIndex === start - 1 ? [index] : []
			);
			problems.push({ kind: 'gap', start, end: i, indices });
		}
	}
	return problems;
}
