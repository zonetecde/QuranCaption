import type { Project } from '$lib/classes/project/Project';
import { SubtitleClip, type Madd } from '$lib/classes/timeline/clips/Clip.svelte';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import { applyTask } from '$lib/editor/session/taskLocks';
import { projectTask } from '$lib/services/providers/projectTask';
import { recitationPlan } from './audio';
import { mixDigest } from './context';
import { runTilawa } from './tilawa';
import { invokeSegmentation } from './operation';

type Word = {
	location: string;
	word: string;
	start: number;
	end: number;
	vowels?: [string, number, number, number?][];
};

/** Associe chaque voyelle longue à une jonction dans l’orthographe Hafs, sans modifier le texte.
 * @param {Word} source Mot aligné avec temps absolus en secondes.
 * @param {number} word Position dans le verset.
 * @param {number} from Début du clip en ms.
 * @param {number} to Fin du clip en ms.
 * @returns {Madd[]} Intervalles relatifs, y compris les voyelles courtes au regard du seuil visuel.
 */
export function maddIntervals(source: Word, word: number, from: number, to: number): Madd[] {
	const result: Madd[] = [];
	const text = source.word?.replaceAll('ـ', '') ?? '';
	const groups = [...text.matchAll(/[ء-غف-يٱ][\p{M}ۥۦ]*/gu)];
	const letters = groups.map((group) => group[0]);
	let cursor = 0;
	for (const [vowel, a, b, index] of source.vowels ?? []) {
		const match = vowel === 'ا' ? /^[اىآ]|ٰ/u : vowel === 'ۦ' ? /^ي|ۦ/u : /^و|ۥ/u;
		// QRTT compte les signes et le tatwîl. Le rendu compte les jonctions entre lettres.
		const offset =
			index == null ? -1 : [...source.word].slice(0, index).join('').replaceAll('ـ', '').length;
		const timed = groups.findIndex(
			(group, n) =>
				n >= cursor &&
				group.index <= offset &&
				offset < group.index + group[0].length &&
				match.test(group[0])
		);
		// Un yā ou wāw avec sukūn peut aussi représenter une semi-voyelle brève.
		if (timed >= 0 && /[ْۡ]/u.test(letters[timed]) && !/ٓ/u.test(letters[timed])) continue;
		const i =
			timed >= 0
				? timed
				: letters.findIndex(
						(l, n) =>
							n >= cursor &&
							match.test(l) &&
							(!/[َُِّْۡ۟]/u.test(l) || /[ٰۥۦ]/u.test(l)) &&
							(n > 0 || /[ٰۥۦ]/u.test(l))
					);
		if (i < 0) continue;
		cursor = i + 1;
		// Le yā se lie à la consonne suivante. L’alif et le wāw s’étirent par la droite.
		const letter =
			/[ٰۥۦ]/u.test(letters[i]) || (vowel === 'ۦ' && i + 1 < letters.length) ? i + 1 : i;
		const start = Math.max(0, Math.round(a * 1000 - from));
		const end = Math.min(to - from, Math.round(b * 1000 - from));
		if (
			letter > 0 &&
			letter < letters.length &&
			/^[بت-خس-غف-هيئ]/u.test(letters[letter - 1]) &&
			end > start
		)
			result.push({ word, letter, start, end });
	}
	return result;
}

/** @param {SubtitleClip} c Occurrence courante.
 * @param {string} digest Empreinte du mix audio.
 * @returns {string} Identité de l’analyse utilisée par le calcul et l’inspecteur.
 */
export function maddKey(c: SubtitleClip, digest: string): string {
	const meta = c.alignmentMetadata;
	// Les repères corrigés départagent les reprises d’un même mot.
	return JSON.stringify([
		digest,
		c.surah,
		c.verse,
		c.startWordIndex,
		c.endWordIndex,
		c.startTime,
		c.endTime,
		meta?.timeFrom,
		meta?.words.map(({ location, start, end }) => [location, start, end])
	]);
}

// Une seule analyse en mémoire. Les repères du montage peuvent changer sans modifier le mix.
let lastAnalysis: { digest: string; occurrences: Map<string, Word[]> } | undefined;

/** Indexe les occurrences en temps absolu, y compris les reprises sans voyelle longue.
 * @param {ReturnType<typeof recitationPlan>} plan Mix audio d’origine.
 * @param {AbortSignal} signal Annulation native.
 * @param {boolean} tilawa Moteur choisi pour les prolongations.
 * @returns {Promise<Map<string, Word[]>>} Occurrences par référence Hafs.
 */
async function detectOccurrences(
	plan: ReturnType<typeof recitationPlan>,
	signal: AbortSignal,
	tilawa: boolean
) {
	const { segments } = tilawa
		? await runTilawa(plan, signal)
		: await invokeSegmentation<{
				segments: { time_from: number; words: Word[] }[];
			}>('segment_quran_audio_local', signal, { plan, madd: true });
	const occurrences = new Map<string, Word[]>();
	for (const { time_from, words } of segments) {
		for (const { location, word, start, end, vowels } of words) {
			const list = occurrences.get(location) ?? [];
			list.push({
				location,
				word,
				start: (time_from + start) * 1000,
				end: (time_from + end) * 1000,
				vowels
			});
			occurrences.set(location, list);
		}
	}
	return occurrences;
}

/** @param {Project} project Document réservé par la pastille.
 * @param {AbortSignal} signal Annulation native.
 * @param {boolean} letters Utiliser un cache distinct pour le moteur avec minutage des lettres.
 * @param {boolean} tilawa Mesurer les voyelles avec Tilawa.
 * @returns {Promise<number>} Nombre de prolongations associées, ou -1 si la cible a changé.
 */
export async function calculateMadd(
	project: Project,
	signal: AbortSignal,
	letters = false,
	tilawa = false
): Promise<number> {
	const track = project.content.timeline.getRecitationTrack();
	const valid = projectTask(project, true);
	const plan = recitationPlan(project);
	const digest = (tilawa ? 'tilawa:' : letters ? 'letters:' : '') + (await mixDigest(plan.audios));
	if (signal.aborted || !valid() || track.isLocked()) return -1;
	const clips = track.clips.filter((c): c is SubtitleClip => c instanceof SubtitleClip);
	const changes = new Map<SubtitleClip, NonNullable<SubtitleClip['madd']>>();
	for (const clip of clips) {
		const key = maddKey(clip, digest);
		if (clip.madd?.key !== key) changes.set(clip, { key, intervals: [] });
	}
	if (changes.size) {
		let analysis = lastAnalysis;
		if (analysis?.digest !== digest) {
			const occurrences = await detectOccurrences(plan, signal, tilawa);
			if (signal.aborted || (tilawa && !occurrences.size)) return -1;
			lastAnalysis = analysis = { digest, occurrences };
		}
		if (!valid() || track.isLocked()) return -1;
		for (const [clip, { intervals }] of changes) {
			const { surah, verse, startTime, endTime, alignmentMetadata: meta } = clip;
			for (let word = clip.startWordIndex; word <= clip.endWordIndex; word++) {
				const location = [surah, verse, word + 1].join(':');
				const timing = meta?.words.find((w) => w.location === location);
				const from = meta && timing ? (meta.timeFrom + timing.start) * 1000 : startTime;
				const to = meta && timing ? (meta.timeFrom + timing.end) * 1000 : endTime;
				// À chaque reprise, conserver l’occurrence qui recouvre le mieux le repère corrigé.
				let best = 0;
				let match: Word | undefined;
				for (const w of analysis.occurrences.get(location) ?? []) {
					const overlap = Math.min(w.end, to, endTime) - Math.max(w.start, from, startTime);
					if (overlap > best) {
						match = w;
						best = overlap;
					}
				}
				if (match) intervals.push(...maddIntervals(match, word, startTime, endTime));
			}
			// Une correction de la timeline prime aussi après une coupe ou un changement du mix.
			for (const saved of clip.madd?.intervals ?? []) {
				if (!saved.manual) continue;
				const i = intervals.findIndex((m) => m.word === saved.word && m.letter === saved.letter);
				if (i < 0) intervals.push({ ...saved });
				else intervals[i] = { ...saved };
			}
			intervals.sort((a, b) => a.start - b.start);
		}
		applyTask(project, () =>
			getProjectSession(project).history.track('Madd Stretch', () => {
				for (const [clip, madd] of changes) clip.madd = madd;
			})
		);
		projectChanged(project, 'clips');
	}
	return clips.reduce((n, c) => n + (c.madd?.intervals.length ?? 0), 0);
}
