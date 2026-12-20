import { durationBetweenMs } from '$lib/core/time';
import { readText, saveText } from '$lib/classes/styles/styleDocument';
import type { Project } from '$lib/classes/project/Project';
import { CustomTextClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { CustomTextTrack } from '$lib/classes/timeline/tracks/CustomTextTrack.svelte';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { getVerseWordCount } from '$lib/core/quran';
import type { EditionNotes } from './footnotes';

/**
 * Regroupe les notes d'une édition par sous-titre dans la commande d'ajout.
 * Une note déjà modifiée ou verrouillée reste sous le contrôle de l'utilisateur.
 * @param {Project} project Projet cible.
 * @param {string} edition Identifiant de piste.
 * @param {EditionNotes} notes Notes à placer par verset.
 * @returns {void}
 */
export function syncTranslationNotes(project: Project, edition: string, notes: EditionNotes) {
	const { timeline } = project.content;
	const tracks = timeline.tracks.filter(
		(track): track is CustomTextTrack => track instanceof CustomTextTrack
	);
	const pending = new Map<number, string>();
	if (Object.keys(notes).length) {
		for (const source of timeline.getSubtitleTrack().clips) {
			const lines: string[] = [];
			/** Sans alignement bilingue, répartit les appels au prorata des mots récités.
			 * @param {number} s Sourate. @param {number} v Verset. @param {number} [start] Premier mot.
			 * @param {number} [end] Dernier mot. @returns {void} */
			function collect(s: number, v: number, start = 0, end = Infinity) {
				const count = getVerseWordCount(s, v);
				for (const note of notes[s + ':' + v] ?? []) {
					const index = Math.min(count - 1, Math.floor(count * note.position));
					if (index >= start && index <= end) lines.push(note.text);
				}
			}
			if (source instanceof SubtitleClip) {
				if (source.isFullVerse) collect(source.surah, source.verse);
				else collect(source.surah, source.verse, source.startWordIndex, source.endWordIndex);
			} else if (source instanceof SpeechClip) {
				for (const part of source.parts)
					if (part.type === 'quran') {
						const r = part.reference;
						collect(r.surah, r.verse, (r.startWord ?? 1) - 1, (r.endWord ?? Infinity) - 1);
					}
			}
			if (!lines.length) continue;
			pending.set(source.id, lines.join('\n'));
		}
	}

	const removed = new Set<string>();
	for (const track of tracks) {
		for (const clip of [...track.clips]) {
			if (!(clip instanceof CustomTextClip) || clip.translationNote?.edition !== edition) continue;
			const source = clip.translationNote.source;
			const text = pending.get(source);
			pending.delete(source);
			if (track.locked || clip.getText() !== clip.translationNote.original) continue;
			if (text && clip.category) {
				clip.category.getStyle('text')!.value = text;
				clip.translationNote = { edition, source, original: text };
				continue;
			}
			if (clip.category) removed.add(clip.category.id);
			track.clips.splice(track.clips.indexOf(clip), 1);
		}
	}
	if (removed.size)
		project.content.overlayLayerOrder = project.content.overlayLayerOrder.filter(
			(id) => !removed.has(id)
		);
	if (!pending.size) {
		for (const track of tracks)
			if (track.footnoteEdition === edition && !track.locked && !track.clips.length)
				timeline.tracks.splice(timeline.tracks.indexOf(track), 1);
		return;
	}
	const dimensions = project.content.videoStyle
		.getStylesOfTarget('global')
		.findStyle('video-dimension')?.value as { height: number };
	const height = dimensions?.height || 1080;
	for (const source of timeline.getSubtitleTrack().clips) {
		const original = pending.get(source.id);
		if (!original) continue;
		const { startTime, endTime } = source;
		const track = noteTrack(project, tracks, edition, startTime, endTime);
		const level = tracks.filter((t) =>
			t.clips.some(
				(c) =>
					c instanceof CustomTextClip &&
					c.translationNote &&
					c.startTime < endTime &&
					startTime < c.endTime
			)
		).length;

		const category = VideoStyleFactory.createCustomCategory();
		category.getStyle('text')!.value = original;
		category.getStyle('width')!.value = 90;
		category.getStyle('vertical-position')!.value = Math.round(height * (0.4 - level * 0.14));
		category.getStyle('max-height')!.value = Math.round(height * 0.13);
		category.getStyle('fit-text-to-box')!.value = true;
		category
			.getCompositeStyle()!
			.setCompositeStyleValue('font-size', Math.max(14, Math.round(height * 0.026)));
		const clip = track.addCustomClip(category, startTime, endTime);
		clip.translationNote = { edition, source: source.id, original };
		clip.adjustments = { fadeIn: 0, fadeOut: 0 };
	}
}

/** @param {Project} project Projet cible. @param {CustomTextTrack[]} tracks Pistes disponibles.
 * @param {string} edition Traduction propriétaire.
 * @param {number} startTime Début. @param {number} endTime Fin.
 * @returns {CustomTextTrack} Piste libre sur la plage de la note. */
function noteTrack(
	project: Project,
	tracks: CustomTextTrack[],
	edition: string,
	startTime: number,
	endTime: number
) {
	const { timeline } = project.content;
	const free = tracks.find(
		(t) =>
			t.footnoteEdition === edition &&
			!t.locked &&
			!t.hidden &&
			!t.clips.some((c) => c.startTime < endTime && startTime < c.endTime)
	);
	const track = free ?? new CustomTextTrack();
	if (!free) {
		track.footnoteEdition = edition;
		timeline.addTrack(track);
		tracks.push(track);
	}
	return track;
}

type Changes = ReadonlyMap<object, ReadonlyMap<PropertyKey, unknown>>;

/**
 * @param {SubtitleClip[]} group Fragments d'une même récitation du verset.
 * @param {string} edition Traduction concernée.
 * @param {string} marker Exposant complet, par exemple ¹².
 * @param {Changes} changes Champs touchés dans la commande.
 * @returns {SubtitleClip|undefined} Le choix explicite prime sur le texte intégral encore présent par défaut.
 */
function owner(group: SubtitleClip[], edition: string, marker: string, changes: Changes) {
	let best: SubtitleClip | undefined;
	let score = 0;
	for (const clip of group) {
		const tr = clip.translations[edition];
		if (!tr?.text.match(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g)?.includes(marker)) continue;
		const edited = tr.manuallyEdited || tr.status === 'reviewed';
		const rank =
			(edited ? 4 : tr.status === 'automatically trimmed' ? 2 : 0) + (changes.has(tr) ? 2 : 1);
		if (rank > score) {
			best = clip;
			score = rank;
		} else if (rank === score) best = undefined;
	}
	return best;
}

/**
 * @param {Project} project Projet de récitation.
 * @param {Changes} changes Modifications de texte ou de temps, avant clôture de la commande.
 * @returns {void} Conserve le clip et son style lors du déplacement. Un appel ambigu garde sa position.
 */
export function alignTranslationNotes(project: Project, changes: Changes) {
	const timeline = project.content.timeline;
	const tracks = timeline.tracks.filter(
		(track): track is CustomTextTrack => track instanceof CustomTextTrack
	);
	const linked = tracks.flatMap((track) =>
		track.locked
			? []
			: track.clips.flatMap((clip) =>
					clip instanceof CustomTextClip && clip.translationNote
						? [{ track, clip, link: clip.translationNote }]
						: []
				)
	);
	if (!linked.length) return;
	const groups = new Map<number, SubtitleClip[]>();
	let group: SubtitleClip[] = [];
	for (const clip of timeline.getRecitationTrack().clips) {
		if (!(clip instanceof SubtitleClip)) continue;
		const previous = group.at(-1);
		if (
			previous &&
			(previous.getVerseKey() !== clip.getVerseKey() ||
				clip.startWordIndex <= previous.startWordIndex)
		)
			group = [];
		group.push(clip);
		groups.set(clip.id, group);
	}
	for (const { track, clip, link } of linked) {
		const fragments = groups.get(link.source);
		if (!fragments || !clip.category || timeline.translations[link.edition]?.locked) continue;
		const current = fragments.find((c) => c.id === link.source)!;
		const relevant = fragments.some(
			(c) => changes.has(c.translations[link.edition]) || changes.has(c)
		);
		if (!relevant) continue;
		const targets = new Map<SubtitleClip, string[]>();
		for (const line of link.original.split(/\n(?=[⁰¹²³⁴⁵⁶⁷⁸⁹]+ )/)) {
			const marker = line.match(/^[⁰¹²³⁴⁵⁶⁷⁸⁹]+/)?.[0];
			const target = (marker && owner(fragments, link.edition, marker, changes)) || current;
			const lines = targets.get(target) ?? [];
			lines.push(line);
			targets.set(target, lines);
		}
		const split = targets.size > 1;
		// Une note réécrite à la main ne doit pas être reconstruite à partir du fournisseur.
		if (split && clip.getText() !== link.original) continue;
		let first = true;
		for (const [target, lines] of targets) {
			const { startTime, endTime } = target;
			if (!split && target === current && startTime === clip.startTime && endTime === clip.endTime)
				continue;
			let moved = clip;
			if (first) {
				track.clips.splice(track.clips.indexOf(clip), 1);
				const destination = noteTrack(
					project,
					[track, ...tracks.filter((t) => t !== track)],
					link.edition,
					startTime,
					endTime
				);
				if (!tracks.includes(destination)) tracks.push(destination);
				clip.startTime = startTime;
				clip.endTime = endTime;
				clip.duration = durationBetweenMs(startTime, endTime);
				destination.clips.push(clip);
				destination.clips.sort((a, b) => a.startTime - b.startTime);
				first = false;
			} else {
				const destination = noteTrack(project, tracks, link.edition, startTime, endTime);
				moved = destination.addCustomClip(
					readText(saveText(clip.category), true),
					startTime,
					endTime
				);
				moved.adjustments = { ...clip.adjustments };
			}
			const original = lines.join('\n');
			if (split) moved.category!.getStyle('text')!.value = original;
			moved.translationNote = { edition: link.edition, source: target.id, original };
		}
	}
}
