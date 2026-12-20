import { SubtitleClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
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
 * @param {Passage[]} clips Sous-titres dans l'ordre de la piste.
 * @returns {Row[]} Contexte stable de chaque passage.
 */
export function translationRows(clips: Passage[]): Row[] {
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
		if (!same || previous.isLastWordsOfVerse || previous.endWordIndex + 1 !== clip.startWordIndex)
			parts = [];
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

type Problem = { kind: 'gap' | 'duplicate'; start: number; end: number; indices: number[] };

/**
 * Ne compare que des extraits vérifiables de la même édition. Les bords non récités sont exclus.
 * @param {SubtitleClip[]} parts Occurrence continue.
 * @param {Edition} edition Édition examinée.
 * @param {string} source Texte intégral.
 * @returns {Problem[]} Diagnostic par position dans la source.
 */
export function coverage(parts: SubtitleClip[], edition: Edition, source: string) {
	const units = getTranslationTrimUnits(source);
	const problems: Problem[] = [];
	const ranges = parts.map((clip) => {
		const t = clip.translations[edition.name];
		return t instanceof VerseTranslation &&
			!t.isBruteForce &&
			t.startWordIndex >= 0 &&
			t.endWordIndex >= t.startWordIndex &&
			t.endWordIndex < units.length &&
			t.text.trim().replace(/\s+/g, ' ') ===
				sliceTranslationTrimUnits(source, t.startWordIndex, t.endWordIndex)
			? t
			: null;
	});
	if (parts.length > 1 && ranges.every(Boolean)) {
		const owners = units.map(() => [] as number[]);
		ranges.forEach((range, index) => {
			for (let i = range!.startWordIndex; i <= range!.endWordIndex; i++) owners[i].push(index);
		});
		const first = parts[0].startWordIndex === 0 ? 0 : owners.findIndex((o) => o.length > 0);
		const last = parts.at(-1)!.isLastWordsOfVerse
			? units.length - 1
			: Math.max(...ranges.map((r) => r!.endWordIndex));
		for (let i = first; i <= last; i++) {
			if (owners[i].length === 1) continue;
			const kind = owners[i].length ? 'duplicate' : 'gap';
			const prev = problems.at(-1);
			if (prev?.kind === kind && prev.end === i - 1) {
				prev.end = i;
				continue;
			}
			problems.push({ kind, start: i, end: i, indices: [] });
		}
		for (const p of problems) {
			p.indices = ranges.flatMap((r, i) =>
				r!.startWordIndex <= p.end + (p.kind === 'gap' ? 1 : 0) &&
				r!.endWordIndex >= p.start - (p.kind === 'gap' ? 1 : 0)
					? [i]
					: []
			);
		}
	}
	return problems;
}
