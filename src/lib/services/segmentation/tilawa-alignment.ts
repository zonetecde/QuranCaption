import type { PhonemeEvidence, PositionCandidate, ReferenceIndex, WordRef } from '@tilawa/core';
import type { SegmentationSegment, SegmentationWordTimestamp } from './types';

export type TilawaWord = SegmentationWordTimestamp & {
	word: string;
	score: number;
	vowels: [string, number, number][];
};
export type Anchor = { candidate: PositionCandidate; time: number };
type Mark = { index: number; time: number };
const vowels: Record<string, string> = { ā: 'ا', ī: 'ۦ', ū: 'ۥ' };

/** @param {WordRef} ref Mot de la référence Tanzil.
 * @returns {string} Coordonnées Hafs de l’éditeur.
 */
function locationOf({ surah, ayah, word }: WordRef): string {
	// « بعد ما » forme un seul mot dans le corpus de Quran Caption pour ces deux versets.
	const joined = surah === 2 && ayah === 181 ? 3 : surah === 13 && ayah === 37 ? 8 : Infinity;
	return [surah, ayah, word > joined ? word - 1 : word].join(':');
}

/** Aligne les phonèmes par Viterbi CTC, avec un état vide entre symboles répétés.
 * @param {Float32Array[]} rows Log-probabilités par trame de 40 ms.
 * @param {number[]} tokens Phonèmes à retrouver dans l’ordre.
 * @param {number} from Première trame de la fenêtre.
 * @param {number} to Fin exclusive.
 * @returns {number[]} Bornes successives des phonèmes, en trames absolues.
 */
function boundaries(rows: Float32Array[], tokens: number[], from: number, to: number): number[] {
	if (!tokens.length || to - from < tokens.length) return [];
	const states = 2 * tokens.length + 1;
	const back = new Uint8Array((to - from) * states);
	const scores = new Float64Array(states).fill(-Infinity);
	scores[0] = 0;
	for (let t = from; t < to; t++) {
		for (let s = states - 1; s >= 0; s--) {
			const i = s >> 1;
			const token = s % 2 ? tokens[i] : 0;
			let best = s;
			if (s > 0 && scores[s - 1] > scores[best]) best = s - 1;
			if (token && i > 0 && token !== tokens[i - 1] && scores[s - 2] > scores[best]) best = s - 2;
			scores[s] = scores[best] + rows[t][token];
			back[(t - from) * states + s] = s - best;
		}
	}
	let state = scores[states - 1] > scores[states - 2] ? states - 1 : states - 2;
	if (!Number.isFinite(scores[state])) return [];
	const spans: number[] = [];
	for (let t = to - 1; t >= from; t--) {
		if (state % 2) {
			spans[state - 1] = t;
			spans[state] ??= t + 1;
		}
		state -= back[(t - from) * states + state];
	}
	return spans;
}

/** Conserve les reprises et récupère le début du passage avant le premier verrouillage.
 * @param {Anchor[]} anchors Positions confirmées.
 * @param {Map<string,number>} ids Indices des mots dans la référence.
 * @returns {Mark[]} Occurrences ordonnées, y compris les mots du premier intervalle.
 */
function occurrences(anchors: Anchor[], ids: Map<string, number>): Mark[] {
	const marks: Mark[] = [];
	for (const { candidate, time } of anchors) {
		const index = ids.get(locationOf(candidate.word));
		const last = marks.at(-1);
		if (index == null || index === last?.index || time < (last?.time ?? 0)) continue;
		let first = ids.get(locationOf(candidate.span.start)) ?? index;
		if (last && index > last.index && index - last.index <= 3) first = last.index + 1;
		else if ((last && first <= last.index) || index - first > 24 || first > index) first = index;
		if (!last && candidate.prefix === 'basmala' && candidate.word.surah !== 1) {
			for (let i = 0; i < 4; i++) marks.push({ index: i, time });
		}
		for (let i = first; i <= index; i++) marks.push({ index: i, time });
	}
	return marks;
}

/** @param {ReferenceIndex} ref Index du SDK.
 * @returns {object} Références de l’éditeur partagées entre tous les extraits du worker.
 */
export function tilawaIndex(ref: ReferenceIndex) {
	const ids = new Map<string, number>();
	const words: { location: string; word: string; phones: string }[] = [];
	for (const [i, w] of ref.words.entries()) {
		const location = locationOf(w);
		const phones = ref.phonemes.slice(w.start, w.end);
		const word = ref.wordText?.[i] ?? '';
		if (ids.has(location)) {
			words.at(-1)!.phones += phones;
			words.at(-1)!.word += word;
		} else {
			ids.set(location, words.length);
			words.push({ location, word, phones });
		}
	}
	return { ids, words, alphabet: [...ref.tokens] };
}

/** Recale les mots libres ou imposés et mesure les voyelles longues pour Madd Stretch.
 * @param {ReturnType<typeof tilawaIndex>} index Référence de l’éditeur.
 * @param {PhonemeEvidence[]} evidence Sorties acoustiques du modèle.
 * @param {Anchor[]} anchors Positions pendant la récitation libre.
 * @param {number} duration Durée exacte du mix en secondes.
 * @param {number} shift Décalage du modèle en secondes.
 * @param {string[]} [requested] Mots de l’extrait pour un recalage ciblé.
 * @returns {TilawaWord[]} Repères absolus sur l’audio traité.
 */
export function alignTilawa(
	{ ids, words, alphabet }: ReturnType<typeof tilawaIndex>,
	evidence: PhonemeEvidence[],
	anchors: Anchor[],
	duration: number,
	shift: number,
	requested?: string[]
): TilawaWord[] {
	const marks = requested
		? requested.map((location) => ({ index: ids.get(location) ?? -1, time: 0 }))
		: occurrences(anchors, ids);
	if (!marks.length || marks.some((m) => m.index < 0)) return [];
	const rows: Float32Array[] = [];
	for (const { posteriors: p } of evidence) {
		if (!p || p.startFrame !== rows.length) return [];
		for (let t = 0; t < p.nFrames; t++) {
			const row = new Float32Array(alphabet.length + 1).fill(Math.log(1e-6));
			for (let i = t * p.k; i < (t + 1) * p.k; i++)
				row[p.ids[i]] = Math.log(Math.max(1e-6, p.probs[i]));
			rows.push(row);
		}
	}
	const result: TilawaWord[] = [];
	// Recouvrement des fenêtres pour ne pas couper un mot à l’instant où le suivi le signale.
	for (let base = 0; base < marks.length; ) {
		let end = base + 1;
		while (
			end < marks.length &&
			(requested || (end - base < 48 && marks[end].time - marks[base].time < 30))
		)
			end++;
		const left = Math.max(0, base - 2),
			right = Math.min(marks.length, end + 2);
		const from = Math.max(0, Math.floor((marks[left].time - (left ? 3 : 30)) * 25));
		const to = Math.min(
			rows.length,
			Math.ceil(((requested ? duration : marks[right - 1].time) + 10) * 25)
		);
		const group = marks.slice(left, right).map((m) => words[m.index]);
		const tokens = group.flatMap((w) => [...w.phones].map((c) => alphabet.indexOf(c) + 1));
		const spans = boundaries(rows, tokens, from, to);
		let offset = 0;
		for (const [n, w] of group.entries()) {
			const lo = offset;
			offset += w.phones.length;
			if (!spans.length || left + n < base || left + n >= end) continue;
			const start = Math.max(result.at(-1)?.end ?? 0, spans[2 * lo] * 0.04 + shift);
			const finish = Math.min(duration, spans[2 * offset - 1] * 0.04 + shift);
			const long: TilawaWord['vowels'] = [];
			let matched = 0;
			for (let i = lo; i < offset; i++) {
				const a = spans[2 * i],
					b = spans[2 * i + 1];
				if (rows[a][tokens[i]] > Math.log(0.01)) matched++;
				const vowel = vowels[alphabet[tokens[i] - 1]];
				if (vowel)
					long.push([vowel, Math.max(start, a * 0.04 + shift), Math.min(finish, b * 0.04 + shift)]);
			}
			// Proportion de phonèmes soutenus par le signal. Écarter les mots forcés dans un silence.
			const score = matched / (offset - lo);
			if (finish <= start || score < 0.25) continue;
			result.push({ location: w.location, word: w.word, start, end: finish, score, vowels: long });
		}
		base = end;
	}
	if (
		requested &&
		(result.length !== requested.length ||
			result.reduce((s, w) => s + w.score, 0) < 0.6 * requested.length)
	)
		return [];
	return result;
}

/** @param {TilawaWord[]} words Mots alignés sur le mix.
 * @returns {SegmentationSegment[]} Intervalles par verset et par reprise, mots relatifs et voyelles absolues.
 */
export function tilawaSegments(words: TilawaWord[]): SegmentationSegment[] {
	const segments: SegmentationSegment[] = [];
	for (let i = 0; i < words.length; ) {
		const first = words[i];
		const [s, a, n] = first.location.split(':').map(Number);
		let j = i + 1;
		// Comme QRTT, conserver le verset même si les repères acoustiques sont espacés.
		while (j < words.length && words[j].location === [s, a, n + j - i].join(':')) j++;
		const block = words.slice(i, j);
		segments.push({
			ref_from: first.location,
			ref_to: block.at(-1)!.location,
			special_type:
				s === 1 && a === 1 && words[j] && !words[j].location.startsWith('1:')
					? 'Basmala'
					: undefined,
			time_from: first.start,
			time_to: block.at(-1)!.end,
			matched_text: block.map((w) => w.word).join(' '),
			confidence: block.reduce((sum, w) => sum + w.score, 0) / block.length,
			words: block.map((w) => ({ ...w, start: w.start - first.start, end: w.end - first.start }))
		});
		i = j;
	}
	return segments;
}
