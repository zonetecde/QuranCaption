import type { Project } from '$lib/classes/project/Project';
import { SubtitleClip, type Madd } from '$lib/classes/timeline/clips/Clip.svelte';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import { applyTask } from '$lib/editor/session/taskLocks';
import { projectTask } from '$lib/services/providers/projectTask';
import { recitationPlan } from './audio';
import { mixDigest } from './context';
import { invokeSegmentation } from './operation';

type Word = {
	location: string;
	word: string;
	start: number;
	end: number;
	vowels?: [string, number, number][];
};

/** Associe chaque voyelle longue à une jonction dans l’orthographe Hafs, sans modifier le texte.
 * @param {Word} source Mot QRTT avec temps absolus en secondes.
 * @param {number} word Position dans le verset.
 * @param {number} from Début du clip en ms.
 * @param {number} to Fin du clip en ms.
 * @returns {Madd[]} Intervalles relatifs, y compris les voyelles courtes au regard du seuil visuel.
 */
export function maddIntervals(source: Word, word: number, from: number, to: number): Madd[] {
	const result: Madd[] = [];
	const letters = source.word?.replaceAll('ـ', '').match(/[ء-غف-يٱ][\p{M}ۥۦ]*/gu) ?? [];
	let cursor = 0;
	for (const [vowel, a, b] of source.vowels ?? []) {
		const match = vowel === 'ا' ? /^[اىآ]|ٰ/u : vowel === 'ۦ' ? /^ي|ۦ/u : /^و|ۥ/u;
		const i = letters.findIndex(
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

/** @param {Project} project Document réservé par la pastille.
 * @param {AbortSignal} signal Annulation native.
 * @returns {Promise<number>} Nombre de prolongations associées, ou -1 si la cible a changé.
 */
export async function calculateMadd(project: Project, signal: AbortSignal): Promise<number> {
	const track = project.content.timeline.getRecitationTrack();
	const valid = projectTask(project, true);
	const plan = recitationPlan(project);
	const digest = await mixDigest(plan.audios);
	const clips = track.clips.filter((c): c is SubtitleClip => c instanceof SubtitleClip);
	if (!valid() || track.isLocked()) return -1;
	if (clips.some((c) => c.madd?.key !== maddKey(c, digest))) {
		const { segments } = await invokeSegmentation<{
			segments: { time_from: number; words: Word[] }[];
		}>('segment_quran_audio_local', signal, { plan, madd: true });
		const occurrences = new Map<string, Word[]>();
		for (const segment of segments) {
			for (const w of segment.words) {
				const list = occurrences.get(w.location) ?? [];
				list.push({
					...w,
					start: (segment.time_from + w.start) * 1000,
					end: (segment.time_from + w.end) * 1000
				});
				occurrences.set(w.location, list);
			}
		}
		const changes = new Map<SubtitleClip, Madd[]>();
		for (const clip of clips) {
			if (clip.madd?.key === maddKey(clip, digest)) continue;
			const intervals: Madd[] = [];
			const { surah, verse, startTime, endTime } = clip;
			for (let word = clip.startWordIndex; word <= clip.endWordIndex; word++) {
				const location = [surah, verse, word + 1].join(':');
				const meta = clip.alignmentMetadata;
				const timing = meta?.words.find((w) => w.location === location);
				const from = meta && timing ? (meta.timeFrom + timing.start) * 1000 : startTime;
				const to = meta && timing ? (meta.timeFrom + timing.end) * 1000 : endTime;
				// À chaque reprise, conserver l’occurrence qui recouvre le mieux le repère corrigé.
				let best = 0;
				let match: Word | undefined;
				for (const w of occurrences.get(location) ?? []) {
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
			changes.set(
				clip,
				intervals.sort((a, b) => a.start - b.start)
			);
		}
		if (!valid() || signal.aborted || track.isLocked()) return -1;
		applyTask(project, () =>
			getProjectSession(project).history.track('Madd Stretch', () => {
				for (const [clip, intervals] of changes)
					clip.madd = { key: maddKey(clip, digest), intervals };
			})
		);
		projectChanged(project, 'clips');
	}
	return clips.reduce((n, c) => n + (c.madd?.intervals.length ?? 0), 0);
}
