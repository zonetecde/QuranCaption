import { preserveShiftedWordTimings } from '$lib/services/segmentation/auto-realign.svelte';
import { overlaps } from '$lib/core/tracks';
import { isClipLocked } from '$lib/services/styles/OverlayLayerService';
import type { Asset } from '$lib/classes/media/Asset.svelte';
import {
	AssetClip,
	CustomTextClip,
	SubtitleClip,
	type Clip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetType, TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import {
	captureStyles,
	materializeClipboard,
	type ClipStyles,
	type TimelineClipboard
} from './timelineClipboard';
import {
	AssetTrack,
	DEFAULT_IMAGE_CLIP_DURATION_MS,
	timelineStreams
} from '$lib/classes/timeline/tracks/AssetTrack.svelte';
import { CustomTextTrack } from '$lib/classes/timeline/tracks/CustomTextTrack.svelte';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { SubtitleTrack } from '$lib/classes/timeline/tracks/SubtitleTrack.svelte';
import type { Track } from '$lib/classes/timeline/tracks/Track.svelte';
import { Utilities } from '$lib/core/Utilities';
import {
	durationBetweenMs,
	normalizeTimeMs,
	timelineMs,
	timelineMsToSeconds,
	timelineSeconds
} from '$lib/core/time';
import { transitionCutTime, type TrackTransition } from '$lib/core/transitions';
import { projectTask } from '$lib/services/providers/projectTask';
import { refreshSegmentationContextFromTrack } from '$lib/services/segmentation/context';
import { getProjectSession, projectChanged } from '../session/projectSession';
import { applyLocalKeys } from './timelineStyles';
import { moveClipTo, sliceTimelineClip } from './timelineClipSlices';
import {
	planTransition,
	sameTransitionCut,
	transitionCuts,
	type TransitionCut
} from './transitionPlan';

export const MINIMUM_CLIP_MS = 100;
const MAXIMUM_TIME_MS = Math.floor(Number.MAX_SAFE_INTEGER / 1000);

type Span = { startTime: number; endTime: number };
type LocatedClip = Span & { track: Track; clip: Clip; effectiveEnd: number };
type TrackEdge = { type: TrackType; edge: 'above' | 'below'; track?: Track };
type DropTarget = Track | TrackEdge;
export type TimelinePlacement = Span & {
	previewAsset?: Asset;
	clip: Clip;
	id: number;
	track: Track;
	linkId: number | null;
	audioClipId: number | null;
	sourceStart: number;
	slice?: Span;
	hidden?: boolean;
	styles?: ClipStyles[];
};

export type TimelineEditPlan = {
	project: Project;
	tracks: readonly Track[];
	clips: ReadonlyMap<Track, readonly TimelinePlacement[]>;
	movingIds: readonly number[];
	targetTrack?: Track;
	overlap?: TrackTransition;
	pastedSegments?: TimelineClipboard['segments'];
	current: () => boolean;
};

/**
 * Décale les sous-titres temporaires selon le flux audio réellement positionné, après aimantation.
 * @param {TimelineEditPlan} plan Dépôt proposé.
 * @param {readonly Clip[]} clips Sous-titres relatifs au début du flux.
 * @returns {TimelinePlacement[] | undefined} Projection visuelle séparée de la commande de dépôt.
 */
export function projectedRecitation(plan: TimelineEditPlan, clips: readonly Clip[]) {
	const lane = plan.targetTrack;
	if (lane?.type !== TrackType.Audio || !clips.length) return;
	const audio = plan.clips.get(lane)?.find((item) => plan.movingIds.includes(item.id));
	if (!audio) return;
	const track = plan.project.content.timeline.getRecitationTrack();
	if (track.locked || plan.project.content.timeline.hasLockedTranslation()) return;
	const incoming = clips.map((clip) => {
		const { startTime, endTime } = clip;
		const entry = { track, clip, startTime, endTime, effectiveEnd: endTime };
		const placement = position(entry, track, audio.startTime);
		placement.audioClipId = audio.id;
		return placement;
	});
	// Partir des éventuels fragments conservés après la coupe d’un audio lié.
	const existing =
		plan.clips.get(track) ??
		track.clips.map((clip) =>
			position({
				track,
				clip,
				startTime: clip.startTime,
				endTime: clip.endTime,
				effectiveEnd: clip.endTime
			})
		);
	// Les deux listes sont triées. Conserver aussi les sous-titres dans les silences.
	let index = 0;
	const kept = existing.filter((item) => {
		while (index < incoming.length && incoming[index].endTime <= item.startTime) index++;
		return index === incoming.length || !overlaps(item, incoming[index]);
	});
	return [...kept, ...incoming].sort((a, b) => a.startTime - b.startTime);
}

export type ProjectedTransition = TransitionCut & { item: TrackTransition };

/**
 * Projects existing cuts onto the draft lanes without editing the project.
 * @param {TimelineEditPlan} plan Current clip placements, including provisional tracks.
 * @returns {Map<Track, ProjectedTransition[]>} Visible transitions per affected track.
 */
export function projectedTransitions(plan: TimelineEditPlan): Map<Track, ProjectedTransition[]> {
	const lanes = new Map<Track, ProjectedTransition[]>();
	const positions = new Map<number, TimelinePlacement>();
	for (const [track, placements] of plan.clips) {
		lanes.set(track, []);
		for (const placement of placements) positions.set(placement.id, placement);
	}
	for (const track of plan.clips.keys()) {
		if (!track.transitions.length) continue;
		const cuts = new Map(transitionCuts(plan.project, track).map((cut) => [cut.outgoingId, cut]));
		for (const item of track.transitions) {
			const cut = cuts.get(item.outgoingId);
			const left = positions.get(item.outgoingId);
			const right = positions.get(item.incomingId);
			if (
				!cut ||
				!sameTransitionCut(cut, item) ||
				!left ||
				!right ||
				left.track !== right.track ||
				transitionCutTime(left, right) === undefined
			)
				continue;
			const time = right.startTime;
			lanes.get(left.track)!.push({ ...cut, time, item });
		}
	}
	return lanes;
}

type Edit = {
	project: Project;
	tracks: Track[];
	originals: Map<number, LocatedClip>;
	replacements: Map<number, TimelinePlacement[]>;
	insertions: TimelinePlacement[];
	previewIds: Map<string, number>;
};

const previews = new WeakMap<Project, { mutation: number; ids: Map<string, number> }>();

/**
 * Indexe les instances et les temps visibles sans copier le projet.
 * @param {Project} project Projet monté.
 * @returns {Edit} Contexte jetable du plan.
 */
function timelineEdit(project: Project): Edit {
	const { timeline } = project.content;
	const tracks = [...timeline.tracks];
	const originals = new Map<number, LocatedClip>();
	const contentEnd = timeline.getLongestTrackDuration().ms;
	for (const track of tracks) {
		for (const clip of track.clips) {
			const { startTime, endTime } = clip;
			const full =
				clip instanceof AssetClip && track.type === TrackType.Video && clip.endTime === 0;
			const effectiveEnd = full ? contentEnd || DEFAULT_IMAGE_CLIP_DURATION_MS : endTime;
			originals.set(clip.id, { track, clip, startTime, endTime, effectiveEnd });
		}
	}

	const mutation = getProjectSession(project).history.mutation;
	let preview = previews.get(project);
	if (!preview || preview.mutation !== mutation) {
		preview = { mutation, ids: new Map() };
		previews.set(project, preview);
	}
	return {
		project,
		tracks,
		originals,
		replacements: new Map(),
		insertions: [],
		previewIds: preview.ids
	};
}

/**
 * Donne la même identité à une piste ou un fragment pendant la prévisualisation d'une édition.
 * @param {Edit} edit Projet et révision du geste.
 * @param {string} key Origine du fragment et rang dans le résultat.
 * @returns {number} Identifiant stable pour cette révision.
 */
function previewId(edit: Edit, key: string): number {
	const id = edit.previewIds.get(key) ?? Utilities.randomId();
	edit.previewIds.set(key, id);
	return id;
}

/**
 * Étend une sélection aux groupes média et, selon la commande, aux sous-titres dépendants.
 * @param {Edit} edit Projet indexé pour cette commande.
 * @param {readonly number[]} ids Identifiants dans l'ordre de sélection.
 * @param {boolean|'move'} subtitles Inclure les sous-titres liés aux audios et, en déplacement, leurs notes.
 * @param {boolean} links Inclure tous les membres des liens média.
 * @returns {LocatedClip[]} Clips dans l'ordre des cibles puis des dépendances.
 */
function selectedClips(
	edit: Edit,
	ids: readonly number[],
	subtitles: boolean | 'move' = false,
	links = true
): LocatedClip[] {
	const selected = new Map<number, LocatedClip>();
	const groups = new Set<number>();
	for (const id of ids) {
		const entry = edit.originals.get(id);
		if (!entry) return [];
		selected.set(id, entry);
		if (
			subtitles === 'move' &&
			entry.clip instanceof CustomTextClip &&
			entry.clip.translationNote
		) {
			const source = edit.originals.get(entry.clip.translationNote.source);
			if (source) selected.set(source.clip.id, source);
		}
		if (links && entry.clip.linkId != null) groups.add(entry.clip.linkId);
	}
	for (const entry of edit.originals.values()) {
		if (entry.clip.linkId != null && groups.has(entry.clip.linkId))
			selected.set(entry.clip.id, entry);
	}
	if (subtitles) {
		for (const entry of edit.originals.values()) {
			if (entry.clip.audioClipId != null && selected.has(entry.clip.audioClipId)) {
				selected.set(entry.clip.id, entry);
			}
		}
	}
	// L'audio peut avoir ajouté le sous-titre après le passage sur sa note.
	if (subtitles === 'move') {
		for (const entry of edit.originals.values()) {
			const { clip } = entry;
			if (
				clip instanceof CustomTextClip &&
				clip.translationNote &&
				selected.has(clip.translationNote.source)
			)
				selected.set(clip.id, entry);
		}
	}
	return [...selected.values()];
}

/** @param {Project} project Document de la sélection.
 * @param {readonly number[]} ids Clips demandés, avant extension aux médias liés.
 * @returns {boolean} La sélection touche la structure verrouillée des sous-titres. */
export function selectionTouchesLockedSubtitles(project: Project, ids: readonly number[]): boolean {
	const source = project.content.timeline.getSubtitleTrack();
	return (
		source.isLocked() &&
		selectedClips(timelineEdit(project), ids, 'move').some(({ track }) => track === source)
	);
}

/** @param {Project} project Document cible. @param {LocatedClip[]} entries Sélection et dépendances.
 * @returns {boolean} Une commande groupée doit pouvoir modifier toute la sélection. */
function canEditClips(project: Project, entries: LocatedClip[]): boolean {
	return (
		entries.length > 0 &&
		entries.every(({ track, clip }) => !isClipLocked(project.content, track, clip.id))
	);
}

/**
 * Prépare les bords visuels une fois par geste, sans les occurrences qui suivent la sélection.
 * @param {Project} project Projet propriétaire.
 * @param {number|undefined} clipId Clip pris par le pointeur, absent depuis le chutier.
 * @param {readonly number[]} ids Sélection du geste.
 * @returns {number[]} Instants éligibles au magnétisme.
 */
export function timelineSnapPoints(
	project: Project,
	clipId: number | undefined,
	ids: readonly number[]
): number[] {
	const edit = timelineEdit(project);
	const excluded = new Set(
		clipId === undefined
			? []
			: selectedClips(edit, [clipId, ...ids], 'move').map((item) => item.clip.id)
	);
	const points: number[] = [0];
	for (const { clip, startTime, effectiveEnd } of edit.originals.values())
		if (!excluded.has(clip.id)) points.push(startTime, effectiveEnd);
	return points;
}

/**
 * Projette une occurrence à une nouvelle position ou sur une autre piste.
 * @param {LocatedClip} entry Emplacement de départ.
 * @param {Track} [track] Piste de destination.
 * @param {number} [delta] Décalage en millisecondes.
 * @returns {TimelinePlacement} Géométrie finale proposée.
 */
function position(entry: LocatedClip, track = entry.track, delta = 0): TimelinePlacement {
	return {
		track,
		clip: entry.clip,
		id: entry.clip.id,
		// Les voisins immobiles doivent garder leurs bornes exactes pour éviter un faux recalage.
		startTime: delta === 0 ? entry.startTime : normalizeTimeMs(entry.startTime + delta),
		endTime: delta === 0 ? entry.endTime : normalizeTimeMs(entry.endTime + delta),
		sourceStart: entry.startTime,
		linkId: entry.clip.linkId,
		audioClipId: entry.clip.audioClipId
	};
}

/**
 * Décrit un fragment en conservant ses coordonnées avant les ajustements visuels.
 * @param {LocatedClip} entry Clip et temps visibles avant découpage.
 * @param {Span} span Segment conservé en millisecondes.
 * @param {number} id Identité du fragment.
 * @param {Track} [track] Destination du fragment.
 * @returns {TimelinePlacement} Fragment à préparer lors de la validation.
 */
function slice(entry: LocatedClip, span: Span, id: number, track = entry.track): TimelinePlacement {
	const offset = entry.clip.startTime - entry.startTime;
	return {
		...position(entry, track),
		...span,
		id,
		slice: {
			startTime: normalizeTimeMs(span.startTime + offset),
			endTime: normalizeTimeMs(span.endTime + offset)
		}
	};
}

/**
 * Compare la famille des pistes. Une piste de sous-titres libres est une famille de texte.
 * @param {Track} left Piste de départ.
 * @param {Track} right Piste visée.
 * @returns {boolean} Transport autorisé entre les pistes.
 */
function compatible(left: Track, right: Track): boolean {
	return (
		left.type === right.type &&
		(left.type !== TrackType.CustomClip ||
			(!!left.freeSubtitle === !!right.freeSubtitle &&
				left.footnoteEdition === right.footnoteEdition))
	);
}

/**
 * Classe les familles dans l'ordre vertical des deux volets.
 * @param {TrackType} type Famille à ranger.
 * @returns {number} Index à partir du haut.
 */
function trackRank(type: TrackType): number {
	return [TrackType.Subtitle, TrackType.CustomClip, TrackType.Video, TrackType.Audio].indexOf(type);
}

/**
 * Réserve une piste provisoire, dans la famille adaptée au bord demandé.
 * @param {Edit} edit Plan auquel ajouter la piste.
 * @param {TrackType} type Type de piste.
 * @param {'above'|'below'} edge Côté de la famille.
 * @param {Track} [draft] Piste préallouée pendant le geste.
 * @returns {Track|null} Piste prête pour la prévisualisation.
 */
function addTrack(
	edit: Edit,
	type: TrackType,
	edge: 'above' | 'below',
	draft?: Track
): Track | null {
	if (type !== TrackType.Audio && type !== TrackType.Video && type !== TrackType.CustomClip)
		return null;
	const track =
		draft ?? (type === TrackType.CustomClip ? new CustomTextTrack() : new AssetTrack(type));
	if (track.type !== type || track.locked || edit.tracks.includes(track)) return null;
	if (!draft)
		track.id = previewId(
			edit,
			`track:${type}:${edge}:${edit.tracks.filter((candidate) => candidate.type === type).length}`
		);
	const peers = edit.tracks.filter((other) => compatible(track, other));
	const index = peers.length
		? edge === 'above'
			? edit.tracks.indexOf(peers[0])
			: edit.tracks.indexOf(peers.at(-1)!) + 1
		: edit.tracks.findIndex((other) => trackRank(other.type) > trackRank(type));
	edit.tracks.splice(index < 0 ? edit.tracks.length : index, 0, track);
	return track;
}

/**
 * Résout une piste existante ou le bord compatible d'une famille.
 * @param {Edit} edit Plan en cours.
 * @param {DropTarget} target Piste ou bord fourni par le geste.
 * @param {Track} [from] Piste d'origine du clip.
 * @returns {Track|null} Piste accessible.
 */
function resolveTarget(edit: Edit, target: DropTarget, from?: Track): Track | null {
	if (!('edge' in target)) return edit.tracks.includes(target) && !target.locked ? target : null;
	if (from && from.type !== target.type) return null;
	const draft = target.track ?? (from?.freeSubtitle ? new CustomTextTrack() : undefined);
	if (draft && from?.freeSubtitle && !edit.tracks.includes(draft)) draft.freeSubtitle = true;
	return addTrack(edit, target.type, target.edge, draft);
}

/**
 * Cherche une piste libre pour un flux secondaire, un collage ou une prolongation.
 * @param {Edit} edit Plan avec ses pistes provisoires.
 * @param {TrackType} type Type de piste.
 * @param {Span} span Position du clip.
 * @param {Track} [preferred] Piste à conserver en priorité.
 * @param {ReadonlySet<number>} [ignored] Clips déjà remplacés par le même geste.
 * @returns {Track|null} Piste libre ou piste créée.
 */
function freeTrack(
	edit: Edit,
	type: TrackType,
	span: Span,
	preferred?: Track,
	ignored: ReadonlySet<number> = new Set()
): Track | null {
	const occupied = new Set<Track>();
	for (const [id, entry] of edit.originals) {
		if (
			entry.track.type === type &&
			!ignored.has(id) &&
			overlaps(span, { ...entry, endTime: entry.effectiveEnd })
		)
			occupied.add(entry.track);
	}
	for (const item of [...edit.insertions, ...Array.from(edit.replacements.values()).flat()]) {
		if (item.track.type === type && overlaps(span, item)) occupied.add(item.track);
	}
	const candidates = edit.tracks.filter(
		(track) =>
			track.type === type &&
			!track.locked &&
			!occupied.has(track) &&
			(!preferred || compatible(preferred, track))
	);
	if (preferred && candidates.includes(preferred)) return preferred;
	if (type === TrackType.Subtitle) return null;
	const bottomFirst = type === TrackType.Video;
	const existing = bottomFirst ? candidates.at(-1) : candidates[0];
	if (existing) return existing;
	const draft = preferred?.freeSubtitle ? new CustomTextTrack() : undefined;
	if (draft) draft.freeSubtitle = true;
	return addTrack(edit, type, bottomFirst ? 'above' : 'below', draft);
}

/**
 * Vérifie la protection directe et celle d'un lien média touché.
 * @param {Edit} edit Projet indexé.
 * @param {LocatedClip} entry Clip que l'écrasement pourrait affecter.
 * @returns {boolean} Présence d'une piste protégée dans le lien.
 */
function protectedClip(edit: Edit, entry: LocatedClip): boolean {
	return (
		isClipLocked(edit.project.content, entry.track, entry.clip.id) ||
		(entry.clip.linkId != null &&
			[...edit.originals.values()].some(
				(other) =>
					other.clip.linkId === entry.clip.linkId &&
					isClipLocked(edit.project.content, other.track, other.clip.id)
			))
	);
}

/**
 * Retire les seuls intervalles couverts par un dépôt ciblé.
 * @param {Edit} edit Plan en cours, déplacements déjà inscrits.
 * @param {readonly TimelinePlacement[]} destinations Positions qui écrasent leur piste.
 * @returns {boolean} Plan possible compte tenu des protections.
 */
function overwrite(edit: Edit, destinations: readonly TimelinePlacement[]): boolean {
	const spans = new Map<Track, Span[]>();
	for (const placement of destinations) {
		const ranges = spans.get(placement.track) ?? [];
		ranges.push(placement);
		spans.set(placement.track, ranges);
	}
	for (const ranges of spans.values())
		ranges.sort((left, right) => left.startTime - right.startTime);
	for (const [id, entry] of edit.originals) {
		const ranges = spans.get(entry.track);
		if (!ranges || edit.replacements.has(id)) continue;
		const endTime = entry.effectiveEnd;
		if (!ranges.some((range) => overlaps(range, { startTime: entry.startTime, endTime }))) continue;
		if (
			protectedClip(edit, entry) ||
			(entry.clip instanceof CustomTextClip && entry.clip.translationNote)
		)
			return false;
		// Une note entraînée par son sous-titre ne doit pas écraser un texte indépendant.
		if (
			destinations.some(
				(item) =>
					item.track === entry.track &&
					item.clip instanceof CustomTextClip &&
					item.clip.translationNote &&
					overlaps(item, { startTime: entry.startTime, endTime })
			)
		)
			return false;
		const remaining: Span[] = [];
		const minimum = entry.clip instanceof AssetClip ? MINIMUM_CLIP_MS : 0.001;
		let start = entry.startTime;
		for (const range of ranges) {
			if (range.endTime <= start) continue;
			if (range.startTime >= endTime) break;
			if (durationBetweenMs(start, range.startTime) >= minimum)
				remaining.push({ startTime: start, endTime: range.startTime });
			start = range.endTime;
		}
		if (durationBetweenMs(start, endTime) >= minimum) remaining.push({ startTime: start, endTime });
		edit.replacements.set(
			id,
			remaining.map((span, index) => {
				const fragment = slice(
					entry,
					span,
					index ? previewId(edit, `overwrite:${id}:${index}`) : id
				);
				if (index && entry.clip instanceof AssetClip && entry.clip.streamPair)
					fragment.linkId = null;
				return fragment;
			})
		);
	}
	return true;
}

/**
 * Recale les sous-titres d'un extrait audio dont les bounds ont changé.
 * @param {Edit} edit Plan incluant les rognages et suppressions des sources.
 * @returns {boolean} Vrai si les dépendances peuvent être modifiées.
 */
function applyAudioCuts(edit: Edit): boolean {
	for (const [id, entry] of edit.originals) {
		const audioId = entry.clip.audioClipId;
		if (audioId == null) continue;
		const audio = edit.originals.get(audioId);
		const replacement = edit.replacements.get(audioId);
		if (!audio || !replacement || audio.track.type !== TrackType.Audio) continue;
		if (replacement.length === 1 && !replacement[0].slice) continue;

		const previous = edit.replacements.get(id) ?? [position(entry)];
		const fragments: TimelinePlacement[] = [];
		for (const cue of previous) {
			for (const source of replacement) {
				const kept = source.slice ?? source;
				const startTime =
					kept.startTime > audio.startTime
						? Math.max(cue.startTime, kept.startTime)
						: cue.startTime;
				const endTime =
					kept.endTime < audio.effectiveEnd ? Math.min(cue.endTime, kept.endTime) : cue.endTime;
				if (endTime <= startTime) continue;
				const fragmentId = fragments.length
					? previewId(edit, `bound:${id}:${fragments.length}`)
					: id;
				const fragment =
					startTime === entry.startTime && endTime === entry.endTime
						? position(entry, cue.track)
						: slice(entry, { startTime, endTime }, fragmentId, cue.track);
				fragment.audioClipId = source.id;
				fragments.push(fragment);
			}
		}
		if (
			fragments.length === 1 &&
			!fragments[0].slice &&
			fragments[0].audioClipId === audioId &&
			!edit.replacements.has(id)
		)
			continue;
		if (entry.track.isLocked()) return false;
		edit.replacements.set(id, fragments);
	}
	return true;
}

/**
 * Élimine les liens dont il ne reste qu'un membre après une commande.
 * @param {Edit} edit Déplacements et fragments du plan.
 * @returns {boolean} La mise à jour des liens respecte les pistes verrouillées.
 */
function cleanMediaLinks(edit: Edit): boolean {
	const groups = new Map<number, TimelinePlacement[]>();
	for (const entry of edit.originals.values()) {
		if (entry.clip.linkId == null && !edit.replacements.has(entry.clip.id)) continue;
		for (const candidate of edit.replacements.get(entry.clip.id) ?? [position(entry)]) {
			if (candidate.linkId == null) continue;
			const group = groups.get(candidate.linkId) ?? [];
			group.push(candidate);
			groups.set(candidate.linkId, group);
		}
	}
	const pairs = new Map<number, TimelinePlacement[][]>();
	for (const { clip } of edit.originals.values()) {
		if (!(clip instanceof AssetClip) || !clip.streamPair || clip.linkId == null) continue;
		const suffixes = edit.replacements
			.get(clip.id)
			?.filter((item) => item.id !== clip.id && item.linkId == null);
		if (!suffixes?.length) continue;
		const siblings = pairs.get(clip.linkId) ?? [];
		siblings.push(suffixes);
		pairs.set(clip.linkId, siblings);
	}
	for (const [linkId, siblings] of pairs) {
		if (siblings.length !== 2) continue;
		const [left, right] = siblings;
		let a = 0;
		let b = 0;
		while (a < left.length && b < right.length) {
			if (left[a].endTime <= right[b].startTime) a++;
			else if (right[b].endTime <= left[a].startTime) b++;
			else {
				const group = previewId(edit, `pair:${linkId}:${a}:${b}`);
				left[a++].linkId = group;
				right[b++].linkId = group;
			}
		}
	}
	for (const group of groups.values()) {
		if (group.length !== 1) continue;
		const candidate = group[0];
		if (candidate.track.isLocked()) return false;
		candidate.linkId = null;
		if (!edit.replacements.has(candidate.clip.id)) edit.replacements.set(candidate.clip.id, group);
	}
	return true;
}

/**
 * Assemble la liste finale des clips de chaque piste affectée.
 * @param {Edit} edit Plan avec les remplacements et les ajouts validés.
 * @param {readonly number[]} movingIds Clips à présenter pendant le geste.
 * @param {Track} [targetTrack] Piste visée par le pointeur.
 * @param {boolean} [withinGesture] Suppression synchrone dans la transaction du chutier.
 * @returns {TimelineEditPlan|null} Plan et garde de révision.
 */
function finishPlan(
	edit: Edit,
	movingIds: readonly number[],
	targetTrack?: Track,
	withinGesture = false
): TimelineEditPlan | null {
	if (!applyAudioCuts(edit) || !cleanMediaLinks(edit)) return null;
	const affected = new Set<Track>();
	for (const [id, replacement] of edit.replacements) {
		const { track } = edit.originals.get(id)!;
		if (isClipLocked(edit.project.content, track, id)) return null;
		affected.add(track);
		for (const item of replacement) affected.add(item.track);
	}
	for (const item of edit.insertions) affected.add(item.track);
	const lists = new Map([...affected].map((track) => [track, [] as TimelinePlacement[]]));
	for (const [id, entry] of edit.originals) {
		const changed = edit.replacements.get(id);
		if (changed) {
			for (const item of changed) lists.get(item.track)!.push(item);
		} else if (lists.has(entry.track)) {
			lists.get(entry.track)!.push(position(entry));
		}
	}
	for (const item of edit.insertions) lists.get(item.track)!.push(item);
	for (const [track, items] of lists) {
		items.sort((left, right) => left.startTime - right.startTime);
		// La fin implicite d'un fond n'est valable que tant qu'il reste seul sur sa piste.
		if (
			track.type === TrackType.Video &&
			track.clips.length === 1 &&
			items.length > 1 &&
			items[0].clip === track.clips[0] &&
			items[0].endTime === 0
		)
			items[0].endTime = edit.originals.get(items[0].id)!.effectiveEnd;
	}
	return {
		project: edit.project,
		tracks: edit.tracks,
		clips: lists,
		movingIds,
		targetTrack,
		current: projectTask(edit.project, false, withinGesture)
	};
}

/**
 * Prépare un déplacement, avec un décalage identique pour la sélection et ses dépendances.
 * @param {Project} project Projet monté.
 * @param {number} clipId Clip pris avant de glisser.
 * @param {readonly number[]} ids Sélection du geste.
 * @param {number} startTime Début demandé en millisecondes.
 * @param {DropTarget} [target] Piste ou bord visé.
 * @returns {TimelineEditPlan|null} Montage proposé.
 */
export function planTimelineMove(
	project: Project,
	clipId: number,
	ids: readonly number[],
	startTime: number,
	target?: DropTarget
): TimelineEditPlan | null {
	if (!Number.isFinite(startTime)) return null;
	const edit = timelineEdit(project);
	const anchor = edit.originals.get(clipId);
	if (!anchor) return null;
	// Les notes protégées suivent le parent à la clôture de la commande.
	const entries = selectedClips(edit, [clipId, ...ids], 'move').filter(
		(entry) =>
			entry === anchor ||
			!(entry.clip instanceof CustomTextClip && entry.clip.translationNote) ||
			canEditClips(project, [entry])
	);
	if (!canEditClips(project, entries)) return null;
	const destination = target ? resolveTarget(edit, target, anchor.track) : anchor.track;
	if (!destination || destination.type !== anchor.track.type) return null;
	const peers = edit.tracks.filter((track) => track.type === anchor.track.type);
	const trackDelta = peers.indexOf(destination) - peers.indexOf(anchor.track);
	const delta = normalizeTimeMs(
		Math.max(
			-Math.min(...entries.map((item) => item.startTime)),
			Math.min(
				startTime - anchor.startTime,
				MAXIMUM_TIME_MS - Math.max(...entries.map((item) => item.effectiveEnd))
			)
		)
	);
	const moving: TimelinePlacement[] = [];
	for (const entry of entries) {
		const index = peers.indexOf(entry.track);
		const track = index < 0 ? entry.track : peers[index + trackDelta];
		if (!track || track.locked) return null;
		if (
			track !== entry.track &&
			(track.footnoteEdition ||
				(entry.clip instanceof CustomTextClip && entry.clip.translationNote))
		)
			return null;
		if (
			track.type === TrackType.CustomClip &&
			!track.freeSubtitle &&
			entry.clip.audioClipId != null
		)
			return null;
		if (track === entry.track && delta === 0) continue;
		const placement = position(entry, track, delta);
		if (
			entry !== anchor &&
			entry.clip instanceof CustomTextClip &&
			entry.clip.translationNote &&
			track.clips.some(
				(c) =>
					c.startTime < placement.endTime &&
					c.endTime > placement.startTime &&
					!entries.some((e) => e.clip === c)
			)
		)
			continue;
		if (placement.endTime <= placement.startTime && entry.clip instanceof AssetClip)
			placement.endTime = normalizeTimeMs(entry.effectiveEnd + delta);
		moving.push(placement);
		edit.replacements.set(entry.clip.id, [placement]);
	}
	return moving.length && overwrite(edit, moving)
		? finishPlan(
				edit,
				entries.map(({ clip }) => clip.id),
				destination
			)
		: null;
}

/**
 * Prépare l'insertion des flux vidéo et audio d'un média du chutier.
 * @param {Project} project Projet destinataire.
 * @param {Asset} asset Ressource du projet et flux préparés.
 * @param {number} time Origine du média en millisecondes.
 * @param {DropTarget | {preferred: Track | undefined, preview?: boolean}} [target] Piste visée ou dépôt externe sans écrasement.
 * @param {readonly ('video'|'audio')[]} [kinds] Flux explicitement choisis dans le menu du chutier.
 * @returns {TimelineEditPlan|null} Plan de dépôt avec les clips liés.
 */
export function planTimelineDrop(
	project: Project,
	asset: Asset,
	time: number,
	target?: DropTarget | { preferred: Track | undefined; preview?: boolean },
	kinds: readonly ('video' | 'audio')[] = ['video', 'audio']
): TimelineEditPlan | null {
	const external = target && 'preferred' in target ? target : undefined;
	if (!Number.isFinite(time) || time < 0) return null;
	if (!external?.preview && !project.content.getAssetById(asset.id)) return null;
	const edit = timelineEdit(project);
	const preferred = external?.preferred;
	const destination = target && !('preferred' in target) ? resolveTarget(edit, target) : null;
	if (target && !external && !destination) return null;
	const streams = timelineStreams(asset);
	const placed: TimelinePlacement[] = [];
	const overwritten: TimelinePlacement[] = [];
	const selection = [...new Set(kinds)].flatMap(
		(kind) => streams.find((stream) => stream.type === kind) ?? []
	);
	const linkId = selection.length > 1 ? previewId(edit, `bin-link:${asset.id}`) : null;
	for (const stream of selection) {
		const type = stream.type === 'audio' ? TrackType.Audio : TrackType.Video;
		if (time + stream.startMs + stream.durationMs > MAXIMUM_TIME_MS) return null;
		const startTime = normalizeTimeMs(time + stream.startMs);
		const endTime = normalizeTimeMs(startTime + stream.durationMs);
		const targeted = destination?.type === type;
		const track = targeted
			? destination
			: freeTrack(
					edit,
					type,
					{ startTime, endTime },
					preferred?.type === type ? preferred : undefined
				);
		if (!track) return null;
		const clip = new AssetClip(startTime, endTime, asset.id);
		clip.id = previewId(edit, `bin:${asset.id}:${stream.type}`);
		clip.sourceStartTime = normalizeTimeMs(stream.sourceStartMs ?? stream.startMs);
		clip.linkId = linkId;
		clip.streamPair = linkId != null;
		const entry = position({ track, clip, startTime, endTime, effectiveEnd: endTime });
		if (external?.preview) entry.previewAsset = asset;
		placed.push(entry);
		if (targeted) overwritten.push(entry);
	}
	if (!placed.length || (destination && !overwritten.length) || !overwrite(edit, overwritten))
		return null;
	edit.insertions.push(...placed);
	const plan = finishPlan(
		edit,
		placed.map(({ id }) => id),
		destination ?? placed[0].track
	);
	// Un fichier survolé n’appartient pas encore au projet. Seul le dépôt peut créer les clips.
	if (plan && external?.preview) plan.current = () => false;
	return plan;
}

/**
 * Calcule les bornes communes d'un rognage, y compris les décalages de flux et les images.
 * @param {Edit} edit Projet indexé pour le geste.
 * @param {LocatedClip} entry Clip à rogner.
 * @param {'start'|'end'} edge Bord manipulé.
 * @returns {[number,number]} Deltas minimum et maximum autorisés.
 */
function trimDeltas(edit: Edit, entry: LocatedClip, edge: 'start' | 'end'): [number, number] {
	const { clip, startTime, effectiveEnd, track } = entry;
	const duration = durationBetweenMs(startTime, effectiveEnd);
	if (clip instanceof AssetClip) {
		const media = edit.project.content.getAssetById(clip.assetId);
		const unlimited = media?.type === AssetType.Image || clip.loopToClipEnd;
		const stream =
			media &&
			timelineStreams(media).find(
				(candidate) => candidate.type === (track.type === TrackType.Audio ? 'audio' : 'video')
			);
		const sourceStart = stream?.sourceStartMs ?? stream?.startMs ?? 0;
		const sourceEnd = stream ? sourceStart + stream.durationMs : (media?.duration.ms ?? 0);
		if (edge === 'start') {
			const available = unlimited
				? startTime
				: Math.min(startTime, clip.sourceStartTime - sourceStart);
			return [-available, duration - MINIMUM_CLIP_MS];
		}
		return [
			MINIMUM_CLIP_MS - duration,
			unlimited
				? MAXIMUM_TIME_MS - effectiveEnd
				: Math.min(MAXIMUM_TIME_MS - effectiveEnd, sourceEnd - clip.sourceStartTime - duration)
		];
	}
	let lower = edge === 'start' ? -startTime : MINIMUM_CLIP_MS - duration;
	let upper = edge === 'start' ? duration - MINIMUM_CLIP_MS : MAXIMUM_TIME_MS - effectiveEnd;
	for (const other of edit.originals.values()) {
		if (other.track !== track || other.clip === clip) continue;
		if (edge === 'start' && other.effectiveEnd <= startTime)
			lower = Math.max(lower, other.effectiveEnd - startTime);
		if (edge === 'end' && other.startTime >= effectiveEnd)
			upper = Math.min(upper, other.startTime - effectiveEnd);
	}
	return [lower, upper];
}

/**
 * Prépare le rognage d'un bord et son effet sur les sous-titres dépendants.
 * @param {Project} project Projet du geste.
 * @param {number} clipId Clip ancre.
 * @param {readonly number[]} ids Sélection du geste.
 * @param {'start'|'end'} edge Bord déplacé.
 * @param {number} time Nouvelle position en millisecondes.
 * @returns {TimelineEditPlan|null} Plan respectant les bornes de tous les membres.
 */
export function planTimelineTrim(
	project: Project,
	clipId: number,
	ids: readonly number[],
	edge: 'start' | 'end',
	time: number
): TimelineEditPlan | null {
	if (!Number.isFinite(time)) return null;
	const edit = timelineEdit(project);
	const anchorClip = edit.originals.get(clipId)?.clip;
	// La boucle vidéo étend uniquement la piste visuelle, même si le son est lié.
	const loop = anchorClip instanceof AssetClip && anchorClip.loopToClipEnd;
	const entries = selectedClips(edit, [clipId, ...ids], false, !loop);
	if (!canEditClips(project, entries)) return null;
	const targetIds = new Set(entries.map(({ clip }) => clip.id));
	const groupEnds = new Map<number, number>();
	const targets = entries.filter(({ clip, effectiveEnd }) => {
		if (clip.id !== clipId && clip.audioClipId != null && targetIds.has(clip.audioClipId))
			return false;
		// Après collage, le son lié figure aussi dans la sélection explicite.
		if (loop && clip.id !== clipId && clip.linkId != null && clip.linkId === anchorClip.linkId)
			return false;
		if (edge === 'start' || clip.linkId == null) return true;
		if (!groupEnds.has(clip.linkId)) groupEnds.set(clip.linkId, effectiveEnd);
		return groupEnds.get(clip.linkId) === effectiveEnd;
	});
	const bounds = targets.map((entry) => trimDeltas(edit, entry, edge));
	const lower = Math.max(...bounds.map((bound) => bound[0]));
	const upper = Math.min(...bounds.map((bound) => bound[1]));
	if (upper < lower) return null;
	const anchor = targets[0];
	const original = edge === 'start' ? anchor.startTime : anchor.effectiveEnd;
	const delta = normalizeTimeMs(Math.max(lower, Math.min(upper, time - original)));
	if (delta === 0) return null;
	const expanding = edge === 'start' ? delta < 0 : delta > 0;
	const ignored = new Set(targets.map(({ clip }) => clip.id));
	for (const entry of targets) {
		const span = {
			startTime: edge === 'start' ? normalizeTimeMs(entry.startTime + delta) : entry.startTime,
			endTime: edge === 'end' ? normalizeTimeMs(entry.effectiveEnd + delta) : entry.effectiveEnd
		};
		const track =
			expanding && entry.clip instanceof AssetClip
				? freeTrack(edit, entry.track.type, span, entry.track, ignored)
				: entry.track;
		if (!track) return null;
		edit.replacements.set(entry.clip.id, [slice(entry, span, entry.clip.id, track)]);
	}
	return finishPlan(edit, [...ignored], anchor.track);
}

/**
 * Recale les mots bruts de Minbar lorsqu'une occurrence de leur audio est déplacée ou coupée.
 * @param {TimelineEditPlan} plan Déplacements et fragments audio et sous-titres.
 * @returns {void}
 */
function retimeRawSpeech(plan: TimelineEditPlan): void {
	const audioReplacements = new Map<number, TimelinePlacement[]>();
	for (const [track] of plan.clips) {
		if (track.type !== TrackType.Audio) continue;
		for (const clip of track.clips) audioReplacements.set(clip.id, []);
	}
	for (const [track, placements] of plan.clips) {
		if (track.type !== TrackType.Audio) continue;
		for (const item of placements) audioReplacements.get(item.clip.id)?.push(item);
	}
	for (const [track, placements] of plan.clips) {
		if (!(track instanceof SpeechTrack) || !track.rawTranscription) continue;
		let changed = false;
		const cues = new Map(track.clips.map((clip) => [clip.id, clip]));
		const segments = track.rawTranscription.segments.flatMap((original) => {
			const cue = original.clipId == null ? undefined : cues.get(original.clipId);
			const audio = cue?.audioClipId != null ? audioReplacements.get(cue.audioClipId) : undefined;
			if (
				!audio ||
				(audio.length === 1 && !audio[0].slice && audio[0].startTime === audio[0].sourceStart)
			)
				return [original];
			changed = true;
			return audio.flatMap((source) => {
				const delta = source.slice ? 0 : timelineMsToSeconds(source.startTime - source.sourceStart);
				const from = source.slice
					? Math.max(original.start, timelineMsToSeconds(source.slice.startTime))
					: original.start;
				const to = source.slice
					? Math.min(original.end, timelineMsToSeconds(source.slice.endTime))
					: original.end;
				const start = timelineSeconds(from);
				const end = timelineSeconds(to);
				if (start >= end) return [];
				const kept = original.words.filter(
					(word) => timelineSeconds(word.start) < end && timelineSeconds(word.end) > start
				);
				let owner = placements.find((item) => item.clip === cue && item.audioClipId === source.id);
				// Après plusieurs coupes du texte, le premier mot conservé repère le sous-titre
				// qui rattache le segment brut au nouvel extrait audio.
				if (!owner && source.slice) {
					const anchor = Math.max(start, timelineSeconds(kept[0]?.start ?? from));
					const matches = placements.filter(
						(item) =>
							item.audioClipId === source.id &&
							timelineMs(item.startTime) <= anchor &&
							anchor < timelineMs(item.endTime)
					);
					if (matches.length === 1) owner = matches[0];
				}
				const words = kept.map((word) => ({
					...word,
					start: Math.max(from, word.start) + delta,
					end: Math.min(to, word.end) + delta
				}));
				return [
					{
						...original,
						clipId: owner?.id,
						start: from + delta,
						end: to + delta,
						text: source.slice ? words.map((word) => word.word).join(' ') : original.text,
						words
					}
				];
			});
		});
		if (plan.pastedSegments?.length) segments.push(...plan.pastedSegments);
		if (changed || plan.pastedSegments?.length) {
			segments.sort((left, right) => left.start - right.start);
			track.rawTranscription = { ...track.rawTranscription, segments };
		}
	}
}

/**
 * Applique la géométrie et les styles d'un seul plan dans l'historique du projet.
 * @param {Project} project Destinataire de la commande.
 * @param {TimelineEditPlan} plan Plan prévisualisé et encore valide.
 * @param {ReadonlyMap<TimelinePlacement, Clip>} [prepared] Fragments déjà préparés.
 * @param {string} [label] Libellé de la commande.
 * @param {readonly TrackTransition[]} [pastedTransitions] Transitions déjà réindexées après collage.
 * @param {() => void} [onCommit] Modification liée à enregistrer dans la même action.
 * @returns {boolean} Plan effectivement publié.
 */
function commitPlan(
	project: Project,
	plan: TimelineEditPlan,
	prepared: ReadonlyMap<TimelinePlacement, Clip> = new Map(),
	label = 'edit timeline',
	pastedTransitions: readonly TrackTransition[] = [],
	onCommit?: () => void
): boolean {
	if (
		plan.project !== project ||
		!plan.current() ||
		[...plan.clips.keys()].some((track) => track.isLocked())
	)
		return false;
	const { history } = getProjectSession(project);
	const { timeline, videoStyle } = project.content;
	const placements = [...plan.clips.values()].flat();
	const retained = new Set(placements.map(({ id }) => id));
	const removed = new Set(
		[...plan.clips.keys()].flatMap((track) =>
			track.clips.filter((clip) => !retained.has(clip.id)).map((clip) => clip.id)
		)
	);
	const editedTracks = [...plan.clips.keys()];
	const oldTransitions = editedTracks.flatMap((track) => [...track.transitions]);
	const transitions = [...oldTransitions, ...pastedTransitions];
	if (plan.overlap) transitions.push(plan.overlap);
	const byOriginal = new Map<number, TimelinePlacement[]>();
	if (transitions.length) {
		for (const item of placements) {
			const key = item.clip.id;
			const fragments = byOriginal.get(key) ?? [];
			fragments.push(item);
			byOriginal.set(key, fragments);
		}
	}
	const subtitleTrack = timeline.tracks.find((track) => track.type === TrackType.Subtitle);
	const touchesSubtitles = !!subtitleTrack && plan.clips.has(subtitleTrack);
	// Seules les translations intégrales conservent le même extrait audio sous les mots.
	const audioShifts = new Map<number, number>();
	const shifted: SubtitleClip[] = [];
	if (touchesSubtitles && project.kind === 'recitation') {
		for (const item of placements) {
			if (item.track.type !== TrackType.Audio || item.slice || item.id !== item.clip.id) continue;
			const delta = normalizeTimeMs(item.startTime - item.sourceStart);
			if (delta && delta === normalizeTimeMs(item.endTime - item.clip.endTime))
				audioShifts.set(item.id, delta);
		}
		for (const item of plan.clips.get(subtitleTrack)!) {
			const { clip, audioClipId } = item;
			if (
				!(clip instanceof SubtitleClip) ||
				item.slice ||
				audioClipId == null ||
				clip.audioClipId !== audioClipId
			)
				continue;
			const delta = audioShifts.get(audioClipId);
			if (
				delta &&
				delta === normalizeTimeMs(item.startTime - clip.startTime) &&
				delta === normalizeTimeMs(item.endTime - clip.endTime)
			)
				shifted.push(clip);
		}
	}
	const styles = placements.flatMap((item) => {
		const delta = item.startTime - (item.slice?.startTime ?? item.sourceStart);
		if (!item.styles && !item.slice && item.id === item.clip.id && delta === 0) return [];
		return [{ item, delta, styles: item.styles ?? captureStyles(project, item.clip.id) }];
	});
	history.track(label, () => {
		onCommit?.();
		for (const track of editedTracks)
			if (track.footnoteEdition)
				for (const clip of track.clips)
					if (
						removed.has(clip.id) &&
						clip instanceof CustomTextClip &&
						clip.translationNote &&
						!removed.has(clip.translationNote.source)
					)
						project.content.projectTranslation.dismissNote(clip.translationNote);
		if (
			touchesSubtitles &&
			(subtitleTrack instanceof SubtitleTrack || subtitleTrack instanceof SpeechTrack)
		) {
			const sliced = new Set(
				plan.clips
					.get(subtitleTrack)
					?.filter((item) => item.slice)
					.map(({ clip }) => clip.id)
			);
			for (const clip of subtitleTrack.clips)
				if (sliced.has(clip.id) && (clip instanceof SubtitleClip || clip instanceof SpeechClip))
					clip.clearVisualMerge();
		}
		retimeRawSpeech(plan);
		const content = project.content;
		for (const { clip, id, hidden } of placements) {
			if (
				clip instanceof CustomTextClip &&
				(hidden || (id !== clip.id && content.layerFlags['custom:' + clip.id]?.hidden))
			)
				content.layerFlags['custom:' + id] = { hidden: true };
		}
		for (const id of removed) delete content.layerFlags['custom:' + id];
		if (
			content.overlayLayerOrder.length &&
			(removed.size || timeline.tracks.length !== plan.tracks.length)
		) {
			const tracks = new Set(plan.tracks.map((t) => 'track:' + t.id));
			content.overlayLayerOrder = content.overlayLayerOrder.filter((id) =>
				id.startsWith('track:')
					? tracks.has(id)
					: !id.startsWith('custom:') || !removed.has(Number(id.slice(7)))
			);
		}
		for (const [track, items] of plan.clips) {
			track.clips = items.map((item) => {
				const clip = prepared.get(item) ?? item.clip;
				moveClipTo(clip, item.startTime, item.endTime);
				clip.linkId = item.linkId;
				clip.audioClipId = item.audioClipId;
				if (clip instanceof AssetClip && clip.linkId == null) clip.streamPair = false;
				return clip;
			});
			if (track instanceof SubtitleTrack || track instanceof SpeechTrack)
				track.normalizeVisualMerges();
		}
		if (
			timeline.tracks.length !== plan.tracks.length ||
			timeline.tracks.some((track, index) => track !== plan.tracks[index])
		)
			timeline.tracks = [...plan.tracks];
		if (!timeline.tracks.some((track) => track.id === timeline.analysisTrackId))
			timeline.analysisTrackId = null;
		if (!timeline.tracks.some((track) => track.id === timeline.videoTrackId))
			timeline.videoTrackId = null;

		if (transitions.length) {
			for (const track of editedTracks) if (track.transitions.length) track.transitions = [];
			for (const transition of transitions) {
				const outgoing = byOriginal.get(transition.outgoingId)?.at(-1);
				const incoming = byOriginal.get(transition.incomingId)?.[0];
				if (!outgoing || !incoming || outgoing.track !== incoming.track) continue;
				const cut = { outgoingId: outgoing.id, incomingId: incoming.id };
				const next = planTransition(
					project,
					outgoing.track,
					cut,
					transition,
					transition.duration,
					transition.alignment
				);
				if (next) outgoing.track.transitions.push(next.transition);
			}
		}

		// Annuler aussi le déplacement si une transition ne tient plus après le chevauchement.
		if (
			plan.overlap &&
			editedTracks.reduce((n, track) => n + track.transitions.length, 0) !== transitions.length
		)
			throw new Error('Invalid transition overlap');

		if (shifted.length) preserveShiftedWordTimings(project, shifted);
		if (touchesSubtitles && subtitleTrack instanceof SubtitleTrack && project.kind === 'recitation')
			refreshSegmentationContextFromTrack(true, project);
		if (
			subtitleTrack &&
			timeline.tracks.some((track) => track.type === TrackType.Audio) &&
			(touchesSubtitles || [...plan.clips.keys()].some((track) => track.type === TrackType.Audio))
		)
			project.detail.updateVideoDetailAttributes(timeline);

		for (const target of videoStyle.styles) {
			for (const id of removed) {
				delete target.quickPresets[id];
				delete target.overrides[id];
				delete target.overrideKeyframes[id];
			}
			for (const edit of styles) {
				const values = edit.styles.find((style) => style.target === target.target);
				if (values?.effects) target.quickPresets[edit.item.id] = values.effects;
				if (values?.overrides) target.overrides[edit.item.id] = values.overrides;
				if (values?.keyframes) applyLocalKeys(target, values.keyframes, edit.item, edit.delta);
			}
		}
	});
	projectChanged(project, 'clips');
	return true;
}

/**
 * Prépare les textes des fragments, puis publie le plan en une commande annulable.
 * @param {Project} project Projet propriétaire.
 * @param {TimelineEditPlan|null} plan Résultat calculé avec le geste.
 * @returns {Promise<boolean>} Vrai si le projet est toujours sur la révision du plan.
 */
export async function applyTimelineEdit(
	project: Project,
	plan: TimelineEditPlan | null
): Promise<boolean> {
	if (!plan || plan.project !== project || !plan.current()) return false;
	const fragments = [...plan.clips.values()].flat().filter((item) => item.slice);
	try {
		const prepared = await Promise.all(
			fragments.map(async (item) => {
				const span = item.slice!;
				const clip = await sliceTimelineClip(
					project,
					item.clip,
					item.id,
					span.startTime,
					span.endTime
				);
				return [item, clip] as const;
			})
		);
		return commitPlan(project, plan, new Map(prepared));
	} catch (error) {
		console.error('Timeline edit preparation failed', error);
		return false;
	}
}

/**
 * Calcule une seule fois la plage commune aux clips sélectionnés et liés.
 * @param {Project} project Projet actif.
 * @param {readonly number[]} ids Sélection explicite.
 * @returns {{startTime: number; endTime: number} | null} Intervalle modifiable ou sélection protégée.
 */
export function editableSelectionRange(project: Project, ids: readonly number[]) {
	if (!ids.length) return null;
	const entries = selectedClips(timelineEdit(project), ids);
	if (!canEditClips(project, entries)) return null;
	const affected = new Set(entries.map(({ clip }) => clip.id));
	let startTime = 0;
	let endTime = Infinity;
	for (const entry of entries) {
		if (entry.clip.audioClipId != null && affected.has(entry.clip.audioClipId)) continue;
		startTime = Math.max(startTime, entry.startTime);
		endTime = Math.min(endTime, entry.effectiveEnd);
	}
	return { startTime, endTime };
}

/**
 * Coupe une sélection au curseur, en conservant les liens de ses deux côtés.
 * @param {Project} project Projet à modifier.
 * @param {readonly number[]} ids Identifiants sélectionnés.
 * @param {number} time Curseur en millisecondes.
 * @returns {Promise<boolean>} Coupe appliquée à tous les membres ou refusée.
 */
export async function splitTimelineClips(
	project: Project,
	ids: readonly number[],
	time: number
): Promise<boolean> {
	if (!Number.isFinite(time) || time < 0 || time > MAXIMUM_TIME_MS) return false;
	const edit = timelineEdit(project);
	const entries = selectedClips(edit, ids);
	const affected = new Set(entries.map(({ clip }) => clip.id));
	const at = normalizeTimeMs(time);
	const rightLinks = new Map<number, number>();
	for (const entry of entries) {
		const { clip, track, startTime, effectiveEnd } = entry;
		if (clip.audioClipId != null && affected.has(clip.audioClipId)) continue;
		if (
			track.isLocked() ||
			durationBetweenMs(startTime, at) < MINIMUM_CLIP_MS ||
			durationBetweenMs(at, effectiveEnd) < MINIMUM_CLIP_MS
		)
			return false;
		const left = slice(entry, { startTime, endTime: at }, clip.id);
		const right = slice(entry, { startTime: at, endTime: effectiveEnd }, Utilities.randomId());
		if (clip.linkId != null) {
			if (!rightLinks.has(clip.linkId)) rightLinks.set(clip.linkId, Utilities.randomId());
			right.linkId = rightLinks.get(clip.linkId)!;
		}
		edit.replacements.set(clip.id, [left, right]);
	}
	return edit.replacements.size > 0 && (await applyTimelineEdit(project, finishPlan(edit, ids)));
}

/**
 * Supprime des occurrences sans faire glisser les clips qui suivent.
 * @param {Project} project Projet à modifier.
 * @param {readonly number[]} ids Clips ciblés.
 * @param {boolean} [expandLinks] Étendre la suppression à leurs liens média.
 * @param {boolean} [withinGesture] L'appelant possède la transaction de suppression.
 * @returns {boolean} Suppression appliquée avec ses sous-titres dépendants.
 */
export function deleteTimelineClips(
	project: Project,
	ids: readonly number[],
	expandLinks = true,
	withinGesture = false
): boolean {
	const edit = timelineEdit(project);
	const entries = selectedClips(edit, ids, false, expandLinks);
	if (!canEditClips(project, entries)) return false;
	for (const { clip } of entries) edit.replacements.set(clip.id, []);
	const plan = finishPlan(edit, ids, undefined, withinGesture);
	return !!plan && commitPlan(project, plan, new Map(), 'remove timeline clips');
}

/**
 * Supprime une piste et son contenu, en nettoyant les dépendances des clips supprimés.
 * @param {Project} project Projet propriétaire.
 * @param {Track} track Piste à retirer.
 * @param {() => void} [disableOverlays] Désactive les calques affichés sur la piste.
 * @returns {boolean} Suppression possible et appliquée.
 */
export function deleteTimelineTrack(
	project: Project,
	track: Track,
	disableOverlays?: () => void
): boolean {
	const edit = timelineEdit(project);
	if (track.locked || track.type === TrackType.Subtitle || !edit.tracks.includes(track))
		return false;
	if (
		!edit.tracks.some(
			(other) =>
				other !== track && other.type === track.type && (track.freeSubtitle || !other.freeSubtitle)
		)
	)
		return false;
	for (const clip of track.clips) edit.replacements.set(clip.id, []);
	edit.tracks = edit.tracks.filter((candidate) => candidate !== track);
	const plan = finishPlan(edit, []);
	return (
		!!plan && commitPlan(project, plan, new Map(), 'remove timeline track', [], disableOverlays)
	);
}

/**
 * Ferme l'espace vide qui contient le curseur en déplaçant les clips qui le suivent.
 * @param {Project} project Projet propriétaire.
 * @param {Track} track Piste où se trouve l'espace.
 * @param {number} time Position de l'espace en millisecondes.
 * @returns {Promise<boolean>} Vrai si le groupe suivant a pu être déplacé.
 */
export async function closeTimelineGap(
	project: Project,
	track: Track,
	time: number
): Promise<boolean> {
	if (!Number.isFinite(time) || track.locked || !project.content.timeline.tracks.includes(track))
		return false;
	const entries = [...timelineEdit(project).originals.values()].filter(
		(item) => item.track === track
	);
	if (entries.some((item) => item.startTime <= time && time < item.effectiveEnd)) return false;
	const following = entries
		.filter((item) => item.startTime > time)
		.sort((left, right) => left.startTime - right.startTime);
	if (!following.length) return false;
	const previousEnd = Math.max(
		0,
		...entries.filter((item) => item.effectiveEnd <= time).map((item) => item.effectiveEnd)
	);
	const [first] = following;
	const plan = planTimelineMove(
		project,
		first.clip.id,
		following.map(({ clip }) => clip.id),
		previousEnd,
		track
	);
	// Un groupe lié ne doit ni entraîner les clips précédents ni rogner une piste voisine.
	if (plan)
		for (const [lane, items] of plan.clips) {
			if (items.length !== lane.clips.length || items.some((item) => item.slice)) return false;
			if (
				lane === track &&
				items.some((item) => item.sourceStart < time && item.startTime !== item.sourceStart)
			)
				return false;
		}
	return applyTimelineEdit(project, plan);
}

/**
 * Copie les clips sélectionnés, leurs groupes média et leurs sous-titres associés.
 * @param {Project} project Projet d'origine.
 * @param {readonly number[]} ids Identifiants choisis.
 * @param {boolean} [duplicating] Refuser toute sélection verrouillée pour une duplication.
 * @returns {TimelineClipboard|null} Presse-papiers indépendant du prochain changement.
 */
export function copyTimelineClips(
	project: Project,
	ids: readonly number[],
	duplicating = false
): TimelineClipboard | null {
	const edit = timelineEdit(project);
	const entries = selectedClips(edit, ids, true);
	if (!entries.length || (duplicating && !canEditClips(project, entries))) return null;
	const copied = new Set(entries.map(({ clip }) => clip.id));
	const speech = edit.tracks.find((track) => track instanceof SpeechTrack);
	const segments = speech?.rawTranscription?.segments.filter(({ clipId }) => {
		if (clipId == null || !copied.has(clipId)) return false;
		const audio = edit.originals.get(clipId)?.clip.audioClipId;
		return audio != null && copied.has(audio);
	});
	return {
		project,
		editions: new Map(
			project.content.projectTranslation.addedTranslationEditions.map((e) => [
				e.name,
				{ key: e.key, quranKey: e.quranEdition?.key }
			])
		),
		segments: segments?.map((segment) => ({
			...segment,
			words: segment.words.map((word) => ({ ...word }))
		})),
		transitions: edit.tracks.flatMap(({ transitions }) =>
			transitions
				.filter(({ outgoingId, incomingId }) => copied.has(outgoingId) && copied.has(incomingId))
				.map(
					(transition): TrackTransition => ({
						...transition,
						curve: [...transition.curve],
						settings: { ...transition.settings }
					})
				)
		),
		clips: entries.map(({ track, clip, startTime, effectiveEnd }) => ({
			track,
			trackIndex: edit.tracks.filter((candidate) => compatible(candidate, track)).indexOf(track),
			clip: clip.clone(),
			hidden: project.content.layerFlags['custom:' + clip.id]?.hidden,
			startTime,
			endTime: effectiveEnd > startTime ? effectiveEnd : startTime + DEFAULT_IMAGE_CLIP_DURATION_MS,
			styles: captureStyles(project, clip.id)
		}))
	};
}

/**
 * Trouve un bloc de pistes sans modifier les écarts verticaux de la sélection copiée.
 * @param {Edit} edit Projet indexé pour le collage.
 * @param {TimelineClipboard} clipboard Clips et rangs de piste copiés.
 * @param {number} delta Décalage de collage en millisecondes.
 * @param {Track} [target] Piste préférée du premier clip.
 * @returns {Map<Track,Track>|null} Pistes à réserver pour la sélection.
 */
function pasteDestinations(
	edit: Edit,
	clipboard: TimelineClipboard,
	delta: number,
	target?: Track
): Map<Track, Track> | null {
	const destinations = new Map<Track, Track>();
	const occupied = new Map<Track, Span[]>();
	for (const item of edit.originals.values()) {
		const spans = occupied.get(item.track) ?? [];
		spans.push({ startTime: item.startTime, endTime: item.effectiveEnd });
		occupied.set(item.track, spans);
	}
	const anchor = clipboard.clips[0].track;
	if (target && (!edit.tracks.includes(target) || !compatible(anchor, target) || target.locked))
		return null;

	for (const first of clipboard.clips) {
		if (destinations.has(first.track)) continue;
		const members = clipboard.clips.filter((item) => compatible(item.track, first.track));
		const min = Math.min(...members.map(({ trackIndex }) => trackIndex));
		const width = Math.max(...members.map(({ trackIndex }) => trackIndex)) - min + 1;
		const peers = edit.tracks.filter((track) => compatible(track, first.track));
		const preferred = target && first.track === anchor ? target : first.track;
		const index = peers.indexOf(preferred);
		const expected = index < 0 ? 0 : index - (first.trackIndex - min);
		const spans = members.map(({ startTime, endTime, trackIndex }) => ({
			row: trackIndex - min,
			startTime: normalizeTimeMs(startTime + delta),
			endTime: normalizeTimeMs(endTime + delta)
		}));
		const candidates = [];
		for (let offset = -width; offset <= peers.length; offset++) {
			const above = Math.max(0, -offset);
			const below = Math.max(0, offset + width - peers.length);
			if (first.track.type === TrackType.Subtitle && above + below > 0) continue;
			if (
				spans.some((span) => {
					const track = peers[offset + span.row];
					return (
						track && (track.locked || occupied.get(track)?.some((other) => overlaps(span, other)))
					);
				})
			)
				continue;
			candidates.push({ offset, above, below });
		}
		candidates.sort(
			(left, right) =>
				left.above + left.below - (right.above + right.below) ||
				Math.abs(left.offset - expected) - Math.abs(right.offset - expected)
		);
		const best = candidates[0];
		if (!best) return null;
		for (const edge of ['above', 'below'] as const) {
			for (let added = 0; added < best[edge]; added++) {
				const draft = first.track.freeSubtitle ? new CustomTextTrack() : undefined;
				if (draft) draft.freeSubtitle = true;
				const track = addTrack(edit, first.track.type, edge, draft);
				if (!track) return null;
				if (edge === 'above') peers.unshift(track);
				else peers.push(track);
			}
		}
		for (const entry of members)
			destinations.set(entry.track, peers[entry.trackIndex - min + best.offset + best.above]);
	}
	return destinations;
}

/**
 * Colle des copies autonomes aux mêmes écarts temporels, avec des liaisons propres.
 * @param {Project} project Projet destinataire.
 * @param {TimelineClipboard} clipboard Contenu du même projet.
 * @param {number} time Position demandée pour le premier clip en millisecondes.
 * @param {Track} [target] Piste compatible préférée pour le clip ancre.
 * @returns {number[]|null} Identifiants des copies insérées.
 */
export function pasteTimelineClips(
	project: Project,
	clipboard: TimelineClipboard,
	time: number,
	target?: Track
): number[] | null {
	if (project !== clipboard.project || !clipboard.clips.length || !Number.isFinite(time))
		return null;
	const edit = timelineEdit(project);
	const first = Math.min(...clipboard.clips.map(({ startTime }) => startTime));
	const last = Math.max(...clipboard.clips.map(({ endTime }) => endTime));
	const delta = normalizeTimeMs(
		Math.max(0, Math.min(time, MAXIMUM_TIME_MS - (last - first))) - first
	);
	const destinations = pasteDestinations(edit, clipboard, delta, target);
	if (!destinations) return null;
	const copies = materializeClipboard(clipboard);
	if (!copies) return null;
	for (const { item, clip } of copies.clips) {
		const span = {
			startTime: normalizeTimeMs(item.startTime + delta),
			endTime: normalizeTimeMs(item.endTime + delta)
		};
		const track = destinations.get(item.track)!;
		edit.insertions.push({
			...position({ ...span, track, clip, effectiveEnd: span.endTime }),
			sourceStart: item.startTime,
			hidden: item.hidden,
			styles: JSON.parse(JSON.stringify(item.styles)) as ClipStyles[]
		});
	}
	const inserted = copies.clips.map(({ clip }) => clip.id);
	const plan = finishPlan(edit, inserted, target);
	if (plan && clipboard.segments?.length) {
		const offset = timelineMsToSeconds(delta);
		plan.pastedSegments = clipboard.segments.map((segment) => ({
			...segment,
			clipId: copies.ids.get(segment.clipId!),
			start: segment.start + offset,
			end: segment.end + offset,
			words: segment.words.map((word) => ({
				...word,
				start: word.start + offset,
				end: word.end + offset
			}))
		}));
	}
	return plan && commitPlan(project, plan, new Map(), 'paste timeline clips', copies.transitions)
		? inserted
		: null;
}

/**
 * Duplique une sélection au curseur sans modifier le contenu du presse-papiers.
 * @param {Project} project Projet à modifier.
 * @param {readonly number[]} ids Clips à dupliquer.
 * @param {number} time Position du premier clip.
 * @param {Track} [target] Piste de destination.
 * @returns {number[]|null} Copies insérées ou refus.
 */
export function duplicateTimelineClips(
	project: Project,
	ids: readonly number[],
	time: number,
	target?: Track
): number[] | null {
	const clipboard = copyTimelineClips(project, ids, true);
	if (!clipboard) return null;
	return pasteTimelineClips(project, clipboard, time, target);
}

/**
 * Réunit plusieurs clips média et les liens qu'ils représentaient déjà.
 * @param {Project} project Projet du montage.
 * @param {readonly number[]} ids Sélection média à relier.
 * @returns {boolean} Lien créé.
 */
export function linkTimelineClips(project: Project, ids: readonly number[]): boolean {
	const entries = selectedClips(timelineEdit(project), ids);
	if (
		entries.length < 2 ||
		entries.some(({ track, clip }) => track.locked || !(clip instanceof AssetClip))
	)
		return false;
	const group = entries[0].clip.linkId;
	if (group != null && entries.every(({ clip }) => clip.linkId === group)) return false;
	const groupId = Utilities.randomId();
	getProjectSession(project).history.track('link timeline media', () => {
		for (const { clip } of entries) {
			clip.linkId = groupId;
			if (clip instanceof AssetClip) clip.streamPair = false;
		}
	});
	return true;
}

/**
 * Détache les groupes média visés en une seule commande.
 * @param {Project} project Projet du montage.
 * @param {readonly number[]} ids Clips qui représentent les groupes.
 * @returns {boolean} Liaisons supprimées.
 */
export function unlinkTimelineClips(project: Project, ids: readonly number[]): boolean {
	const entries = selectedClips(timelineEdit(project), ids).filter(
		({ clip }) => clip.linkId != null
	);
	if (!canEditClips(project, entries)) return false;
	getProjectSession(project).history.track('unlink timeline media', () => {
		for (const { clip } of entries) {
			clip.linkId = null;
			if (clip instanceof AssetClip) clip.streamPair = false;
		}
	});
	return true;
}

/**
 * Cherche l'unique occurrence audio qui peut recevoir les sous-titres choisis.
 * @param {Edit} edit Projet indexé pour la commande.
 * @param {readonly number[]} ids Sélection audio et sous-titres.
 * @returns {{ id: number; clips: Clip[] }|null} Association possible.
 */
function bindingTarget(edit: Edit, ids: readonly number[]): { id: number; clips: Clip[] } | null {
	const entries = selectedClips(edit, ids, false, false);
	if (entries.some(({ track }) => track.isLocked())) return null;
	const audios = entries.filter(
		({ track, clip }) => track.type === TrackType.Audio && clip instanceof AssetClip
	);
	if (audios.length !== 1) return null;
	const id = audios[0].clip.id;
	const clips: Clip[] = [];
	for (const { clip, track } of entries) {
		if (clip.id === id) continue;
		const subtitle =
			track.type === TrackType.Subtitle || (track.freeSubtitle && clip instanceof CustomTextClip);
		if (!subtitle || (clip.audioClipId != null && clip.audioClipId !== id)) return null;
		if (clip.audioClipId == null) clips.push(clip);
	}
	return clips.length ? { id, clips } : null;
}

/**
 * Contrôle si la commande de rattachement est disponible.
 * @param {Project} project Projet propriétaire.
 * @param {readonly number[]} ids Sélection à tester.
 * @returns {boolean} Rattachement possible.
 */
export function canBindTimelineSubtitles(project: Project, ids: readonly number[]): boolean {
	return bindingTarget(timelineEdit(project), ids) !== null;
}

/**
 * Rattache des sous-titres à une occurrence audio précise.
 * @param {Project} project Projet propriétaire.
 * @param {readonly number[]} ids Sélection mixte valide.
 * @returns {boolean} Association enregistrée.
 */
export function bindTimelineSubtitles(project: Project, ids: readonly number[]): boolean {
	const target = bindingTarget(timelineEdit(project), ids);
	if (!target) return false;
	getProjectSession(project).history.track('bind timeline subtitles', () => {
		for (const clip of target.clips) clip.audioClipId = target.id;
	});
	return true;
}

/**
 * Liste les sous-titres de l'occurrence ciblée depuis un clip audio ou l'un de ses sous-titres.
 * @param {Project} project Projet du montage.
 * @param {number} id Clip du menu contextuel.
 * @returns {LocatedClip[]} Sous-titres rattachés, avec leurs pistes respectives.
 */
function associatedSubtitles(project: Project, id: number): LocatedClip[] {
	const edit = timelineEdit(project);
	const clip = edit.originals.get(id)?.clip;
	const audioId = clip?.audioClipId ?? id;
	return [...edit.originals.values()].filter((entry) => entry.clip.audioClipId === audioId);
}

/**
 * Vérifie la présence de sous-titres détachables sur les pistes non verrouillées.
 * @param {Project} project Projet propriétaire.
 * @param {number} id Clip audio ou sous-titre rattaché.
 * @returns {boolean} Commande disponible.
 */
export function canUnbindTimelineSubtitles(project: Project, id: number): boolean {
	const entries = associatedSubtitles(project, id);
	return canEditClips(project, entries);
}

/**
 * Détache les sous-titres de la seule occurrence audio ciblée.
 * @param {Project} project Projet propriétaire.
 * @param {number} id Clip audio ou sous-titre rattaché.
 * @returns {boolean} Associations retirées sans déplacer les clips.
 */
export function unbindTimelineSubtitles(project: Project, id: number): boolean {
	const entries = associatedSubtitles(project, id);
	if (!canEditClips(project, entries)) return false;
	getProjectSession(project).history.track('unbind timeline subtitles', () => {
		for (const { clip } of entries) clip.audioClipId = null;
	});
	return true;
}

/**
 * @param {Project} project Projet propriétaire.
 * @param {number} id Note ou sous-titre ciblé.
 * @param {string} [edition] Limite le détachement à la traduction ciblée.
 * @returns {LocatedClip[]} Notes détachables ensemble sur les pistes modifiables.
 */
export function detachableFootnotes(project: Project, id: number, edition?: string): LocatedClip[] {
	const notes = [...timelineEdit(project).originals.values()].filter(
		({ clip }) =>
			clip instanceof CustomTextClip &&
			clip.translationNote &&
			(clip.id === id ||
				(clip.translationNote.source === id && clip.translationNote.edition === edition))
	);
	return canEditClips(project, notes) ? notes : [];
}

/**
 * @param {Project} project Projet propriétaire.
 * @param {number} id Note ou sous-titre ciblé.
 * @param {string} [edition] Traduction ciblée.
 * @returns {boolean} Liens retirés sans modifier les clips ni leurs liens audio.
 */
export function unbindTimelineFootnotes(project: Project, id: number, edition?: string): boolean {
	const notes = detachableFootnotes(project, id, edition);
	if (!notes.length) return false;
	getProjectSession(project).history.track('unbind translation footnotes', () => {
		for (const { clip } of notes)
			if (clip instanceof CustomTextClip) {
				project.content.projectTranslation.dismissNote(clip.translationNote);
				clip.translationNote = undefined;
			}
	});
	return true;
}
