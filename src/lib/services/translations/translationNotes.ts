import { moveClipTo } from '$lib/editor/timeline/timelineClipSlices';
import { readText, saveText } from '$lib/classes/styles/styleDocument';
import type { Project } from '$lib/classes/project/Project';
import { CustomTextClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';

import { CustomTextTrack } from '$lib/classes/timeline/tracks/CustomTextTrack.svelte';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { getVerseWordCount } from '$lib/core/quran';

/** @param {Project} project Projet de récitation. @param {CustomTextTrack[]} tracks Pistes disponibles.
 * @param {string} edition Édition cible. @param {Map<SubtitleClip,string[]>} pending Nouvelles notes par fragment.
 * @returns {void} */
function createNotes(
	project: Project,
	tracks: CustomTextTrack[],
	edition: string,
	pending: Map<SubtitleClip, string[]>
) {
	if (!pending.size) return;
	const dimensions = project.content.videoStyle
		.getStylesOfTarget('global')
		.findStyle('video-dimension')?.value as { height: number };
	const height = dimensions?.height || 1080;
	for (const [source, lines] of pending) {
		const original = lines.join('\n');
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
 * @param {CustomTextTrack} [preferred] Visibilité et verrou à conserver.
 * @returns {CustomTextTrack} Piste libre sur la plage de la note. */
function noteTrack(
	project: Project,
	tracks: CustomTextTrack[],
	edition: string,
	startTime: number,
	endTime: number,
	preferred = tracks.find((t) => t.footnoteEdition === edition)
) {
	const { timeline } = project.content;
	const free = tracks.find(
		(t) =>
			t.footnoteEdition === edition &&
			t.locked === (preferred?.locked ?? false) &&
			t.hidden === (preferred?.hidden ?? false) &&
			!t.clips.some((c) => c.startTime < endTime && startTime < c.endTime)
	);
	const track = free ?? new CustomTextTrack();
	if (!free) {
		track.footnoteEdition = edition;
		track.hidden = preferred?.hidden ?? false;
		track.locked = preferred?.locked ?? false;
		timeline.addTrack(track);
		tracks.push(track);
	}
	return track;
}

const lineBreak = /\n(?=[⁰¹²³⁴⁵⁶⁷⁸⁹]+ )/;

/** @param {SubtitleClip[]} fragments Occurrence du verset. @param {number} position Position relative de la note.
 * @returns {SubtitleClip|undefined} Fragment estimé en l'absence de découpage explicite. */
function estimatedOwner(fragments: SubtitleClip[], position: number) {
	const first = fragments[0];
	const count = getVerseWordCount(first.surah, first.verse);
	const index = Math.min(count - 1, Math.floor(count * position));
	return fragments.find(
		(c) => c.isFullVerse || (c.startWordIndex <= index && c.endWordIndex >= index)
	);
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
 * @param {SubtitleClip[]} group Fragments de la même récitation.
 * @param {string} edition Traduction concernée.
 * @param {string} line Note du fournisseur.
 * @param {string} original Verset officiel.
 * @returns {boolean} Appel explicite absent de tous les fragments renseignés et ajustés.
 */
function omitted(group: SubtitleClip[], edition: string, line: string, original?: string): boolean {
	const marker = line.match(/^[⁰¹²³⁴⁵⁶⁷⁸⁹]+/)?.[0];
	if (!marker || !original?.match(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g)?.includes(marker)) return false;
	return group.every((clip) => {
		const tr = clip.translations[edition];
		return (
			!!tr?.text.trim() &&
			(tr.manuallyEdited || tr.status === 'reviewed' || tr.status === 'automatically trimmed') &&
			!tr.text.match(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g)?.includes(marker)
		);
	});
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

	const { verseNotes, dismissedNotes, versesTranslations } = project.content.projectTranslation;
	const groups = new Map<number, SubtitleClip[]>();
	let group: SubtitleClip[] = [];
	for (const clip of timeline.getRecitationTrack().clips) {
		if (!(clip instanceof SubtitleClip)) {
			group = [];
			continue;
		}
		const previous = group.at(-1);
		if (
			previous &&
			(previous.getVerseKey() !== clip.getVerseKey() ||
				clip.startWordIndex <= previous.endWordIndex)
		)
			group = [];
		group.push(clip);
		groups.set(clip.id, group);
	}
	const removed = new Set<string>();
	const occurrences = new Set(groups.values());
	const previousClips = changes.get(timeline.getRecitationTrack())?.get('clips');
	const previous = new Map<number, SubtitleClip>();
	for (const fields of changes.values())
		for (const old of fields.values()) if (old instanceof SubtitleClip) previous.set(old.id, old);
	if (Array.isArray(previousClips))
		for (const old of previousClips) if (old instanceof SubtitleClip) previous.set(old.id, old);
	/** @param {number} source Identifiant avant découpage. @returns {SubtitleClip|undefined} Remplacement au même endroit du même verset. */
	function replacement(source: number) {
		const old = previous.get(source);
		return (
			old &&
			timeline
				.getRecitationTrack()
				.clips.find(
					(c): c is SubtitleClip =>
						c instanceof SubtitleClip &&
						c.getVerseKey() === old.getVerseKey() &&
						c.startTime < old.endTime &&
						c.endTime > old.startTime &&
						!previous.has(c.id)
				)
		);
	}
	const linked = tracks.flatMap((track) =>
		track.clips.flatMap((clip) =>
			clip instanceof CustomTextClip && clip.translationNote
				? [{ track, clip, link: clip.translationNote }]
				: []
		)
	);
	// Les notes personnalisées sont prioritaires lors du regroupement de répétitions.
	linked.sort(
		(a, b) =>
			Number(a.clip.getText() === a.link.original) - Number(b.clip.getText() === b.link.original)
	);
	const handled = new Map<SubtitleClip[], Map<string, Set<string>>>();
	for (const { track, clip, link } of linked) {
		const source = groups.has(link.source) ? link.source : replacement(link.source)?.id;
		const fragments = source === undefined ? undefined : groups.get(source);
		const available = fragments && verseNotes[link.edition]?.[fragments[0].getVerseKey()];
		if (
			!fragments ||
			!available?.length ||
			!link.original.split(lineBreak).every((line) => available.some((note) => note.text === line))
		) {
			if (clip.getText() !== link.original) {
				clip.translationNote = undefined;
				continue;
			}
			track.clips.splice(track.clips.indexOf(clip), 1);
			removed.add('custom:' + clip.id);
			delete project.content.layerFlags['custom:' + clip.id];
			continue;
		}
		const current = fragments.find((c) => c.id === source)!;
		const byEdition = handled.get(fragments) ?? new Map<string, Set<string>>();
		handled.set(fragments, byEdition);
		const seen = byEdition.get(link.edition) ?? new Set<string>();
		byEdition.set(link.edition, seen);
		const automatic = clip.getText() === link.original;
		const targets = new Map<SubtitleClip, string[]>();
		for (const line of link.original.split(lineBreak)) {
			if (
				automatic &&
				(seen.has(line) ||
					omitted(
						fragments,
						link.edition,
						line,
						versesTranslations[link.edition]?.[current.getVerseKey()]
					))
			)
				continue;
			seen.add(line);
			const marker = line.match(/^[⁰¹²³⁴⁵⁶⁷⁸⁹]+/)?.[0];
			const position = available.find((note) => note.text === line)!.position;
			const fields = changes.get(current);
			const recut =
				source !== link.source || fields?.has('startWordIndex') || fields?.has('endWordIndex');
			const target =
				(marker && owner(fragments, link.edition, marker, changes)) ||
				(recut && estimatedOwner(fragments, position)) ||
				current;
			const lines = targets.get(target) ?? [];
			lines.push(line);
			targets.set(target, lines);
		}
		if (!targets.size) {
			track.clips.splice(track.clips.indexOf(clip), 1);
			removed.add('custom:' + clip.id);
			delete project.content.layerFlags['custom:' + clip.id];
			continue;
		}
		if (!clip.category) continue;
		if (targets.size > 1 && clip.getText() !== link.original) {
			targets.clear();
			targets.set(current, [link.original]);
		}
		// Copier avant le premier déplacement pour ne pas décaler deux fois les courbes.
		const parts = [...targets];
		const [first] = parts;
		for (const [target, lines] of parts.reverse()) {
			const { startTime, endTime } = target;
			const original = lines.join('\n');
			if (
				link.source === target.id &&
				original === link.original &&
				startTime === clip.startTime &&
				endTime === clip.endTime
			)
				continue;
			let moved = clip;
			if (target === first[0]) {
				track.clips.splice(track.clips.indexOf(clip), 1);
				const destination = noteTrack(project, tracks, link.edition, startTime, endTime, track);
				moveClipTo(clip, startTime, endTime);
				destination.clips.push(clip);
				destination.clips.sort((a, b) => a.startTime - b.startTime);
			} else {
				const destination = noteTrack(project, tracks, link.edition, startTime, endTime, track);
				moved = destination.addCustomClip(
					readText(saveText(clip.category), true),
					clip.startTime,
					clip.endTime
				);
				moved.inheritedStyles = clip.inheritedStyles.map((s) => s.clone());
				moved.adjustments = { ...clip.adjustments };
				const flags = project.content.layerFlags['custom:' + clip.id];
				if (flags) project.content.layerFlags['custom:' + moved.id] = { ...flags };
				moveClipTo(moved, startTime, endTime);
				destination.clips.sort((a, b) => a.startTime - b.startTime);
			}
			if (automatic && original !== link.original)
				moved.category!.getStyle('text')!.value = original;
			moved.translationNote = { edition: link.edition, source: target.id, original };
		}
	}
	for (const [edition, notes] of Object.entries(verseNotes)) {
		const pending = new Map<SubtitleClip, string[]>();
		const ignored = dismissedNotes[edition];
		if (ignored)
			for (const source of Object.keys(ignored))
				if (!groups.has(+source)) {
					const next = replacement(+source);
					if (next) ignored[next.id] = [...(ignored[next.id] ?? []), ...ignored[+source]];
					delete ignored[+source];
				}
		for (const fragments of occurrences) {
			const first = fragments[0];
			const entries = notes[first.getVerseKey()];
			if (!entries) continue;
			for (const { text, position } of entries) {
				if (
					handled.get(fragments)?.get(edition)?.has(text) ||
					omitted(fragments, edition, text, versesTranslations[edition]?.[first.getVerseKey()]) ||
					fragments.some((c) =>
						ignored?.[c.id]?.some((value) => value.split(lineBreak).includes(text))
					)
				)
					continue;
				const marker = text.match(/^[⁰¹²³⁴⁵⁶⁷⁸⁹]+/)?.[0];
				const target =
					(marker && owner(fragments, edition, marker, changes)) ||
					estimatedOwner(fragments, position);
				if (!target) continue;
				const lines = pending.get(target) ?? [];
				lines.push(text);
				pending.set(target, lines);
			}
		}
		createNotes(project, tracks, edition, pending);
	}
	for (const track of tracks)
		if (track.footnoteEdition && !verseNotes[track.footnoteEdition] && !track.clips.length) {
			timeline.tracks.splice(timeline.tracks.indexOf(track), 1);
			removed.add('track:' + track.id);
		}
	if (removed.size)
		project.content.overlayLayerOrder = project.content.overlayLayerOrder.filter(
			(id) => !removed.has(id)
		);
}
