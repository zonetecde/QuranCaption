import { bindAnalyzedSubtitles } from '$lib/editor/subtitles/subtitleBindings';
import type { CustomTextTrack } from './tracks/CustomTextTrack.svelte';
import type { SpeechTrack } from './tracks/SpeechTrack.svelte';
import { lockedTranslation, subtitleTrack, selectTrack, validateTracks } from '$lib/core/tracks';
import type { Asset } from '../media/Asset.svelte';
import { AssetClip, type Clip } from './clips/Clip.svelte';
import { Duration } from './Duration';
import { TrackType } from '../enums';
import { SerializableBase } from '../serialization/SerializableBase.js';
import { Track, type AssetTrack, SubtitleTrack } from './tracks';

export class Timeline extends SerializableBase {
	tracks: Track[] = $state([]);
	analysisTrackId = $state<number | null>(null);
	videoTrackId = $state<number | null>(null);
	translations = $state<
		Record<
			string,
			{ hidden?: boolean; locked?: boolean; height?: number; name?: string; collapsed?: boolean }
		>
	>({});
	markers = $state<{ time: number; name: string }[]>([]);

	constructor(tracks: Track[] = []) {
		super();
		this.tracks = tracks;
	}

	getLongestTrackDuration(): Duration {
		return new Duration(Math.max(0, ...this.tracks.map((track) => track.getDuration().ms)));
	}

	/** @returns {Duration} Fin de la zone navigable, dont deux minutes libres après le dernier clip. */
	getPlaybackDuration(): Duration {
		return new Duration(this.getLongestTrackDuration().ms + 120_000);
	}

	getLongestTrackDurationIgnoringLoopedVideo(): Duration {
		return new Duration(
			Math.max(
				0,
				...this.tracks.map((track) => {
					if (track.type === TrackType.Video) {
						const nonLoopedClips = track.clips.filter(
							(clip) => !(clip instanceof AssetClip && clip.loopUntilAudioEnd)
						);
						if (nonLoopedClips.length === 0) return 0;
						return Math.max(...nonLoopedClips.map((clip) => clip.endTime));
					}
					return track.getDuration().ms;
				})
			)
		);
	}

	/**
	 * Retire les occurrences du média et leurs sous-titres sans déplacer les autres clips.
	 * @param {Asset} asset Média retiré du projet.
	 * @returns {boolean} Suppression autorisée sur toutes les pistes concernées.
	 */
	removeAssetFromTracks(asset: Asset): boolean {
		const removed = new Set<number>();
		const groupIds = new Set<number>();
		for (const track of this.tracks) {
			for (const clip of track.clips) {
				if (!(clip instanceof AssetClip) || clip.assetId !== asset.id) continue;
				removed.add(clip.id);
				if (clip.linkId != null) groupIds.add(clip.linkId);
			}
		}
		const survivors = new Map<number, { track: Track; clip: Clip }[]>();
		for (const track of this.tracks) {
			for (const clip of track.clips) {
				if (removed.has(clip.id)) continue;
				if (clip.audioClipId != null && removed.has(clip.audioClipId)) removed.add(clip.id);
				if (clip.linkId == null || !groupIds.has(clip.linkId)) continue;
				const group = survivors.get(clip.linkId) ?? [];
				group.push({ track, clip });
				survivors.set(clip.linkId, group);
			}
		}
		const clear = [...survivors.values()].filter((group) => group.length === 1).flat();
		if (
			clear.some(({ track }) => track.locked) ||
			this.tracks.some(
				(track) =>
					(track.locked || (track.type === TrackType.Subtitle && this.hasLockedTranslation())) &&
					track.clips.some((clip) => removed.has(clip.id))
			)
		)
			return false;
		for (const { clip } of clear) clip.linkId = null;
		for (const track of this.tracks) {
			const clips = track.clips.filter((clip) => !removed.has(clip.id));
			if (clips.length !== track.clips.length) {
				track.clips = clips;
				if (track.transitions.length)
					track.transitions = track.transitions.filter(
						({ outgoingId, incomingId }) => !removed.has(outgoingId) && !removed.has(incomingId)
					);
			}
		}
		return true;
	}

	/** @returns {boolean} Une modification de la source toucherait une traduction verrouillée. */
	hasLockedTranslation(): boolean {
		return lockedTranslation(this.translations) !== undefined;
	}

	/** @returns {SubtitleTrack | SpeechTrack} Piste source des deux éditeurs. */
	getSubtitleTrack(): SubtitleTrack | SpeechTrack {
		return subtitleTrack(this.tracks) as SubtitleTrack | SpeechTrack;
	}

	/** @returns {SubtitleTrack} Source unique de la récitation et des traductions. */
	getRecitationTrack(): SubtitleTrack {
		const track = this.getSubtitleTrack();
		if (!(track instanceof SubtitleTrack)) throw new TypeError('Expected recitation track');
		return track;
	}

	/**
	 * @param {TrackType.Audio | TrackType.Video | TrackType.CustomClip} type Type sélectionné.
	 * @param {number} [id] Identifiant si le montage contient plusieurs pistes de ce type.
	 * @returns {Track} Piste ciblée par la commande.
	 */
	getTrack(type: TrackType.Audio | TrackType.Video | TrackType.CustomClip, id?: number): Track {
		return selectTrack(this.tracks, type, id);
	}

	/**
	 * Résout la piste des outils qui travaillent sur une seule source.
	 * @param {TrackType.Audio | TrackType.Video} type Type de média.
	 * @param {number} [id] Identifiant de la source choisie pour cette opération.
	 * @returns {AssetTrack} Piste explicitement choisie ou première piste utile depuis le séparateur.
	 */
	getMediaTrack(type: TrackType.Audio | TrackType.Video, id?: number): AssetTrack {
		if (id !== undefined) return this.getTrack(type, id) as AssetTrack;
		const tracks = this.tracks.filter((track) => track.type === type);
		if (type === TrackType.Video) tracks.reverse();
		const selected = type === TrackType.Audio ? this.analysisTrackId : this.videoTrackId;
		return (tracks.find((track) => track.id === selected) ??
			tracks.find((track) => track.clips.length) ??
			this.getTrack(type, tracks[0]?.id)) as AssetTrack;
	}

	/**
	 * Reprend le meilleur chevauchement audio au moment de la saisie manuelle.
	 * @param {readonly Clip[]} clips Segments nouvellement saisis.
	 * @returns {void}
	 */
	bindNewSubtitles(clips: readonly Clip[]): void {
		const audio = this.tracks.filter(
			(track) =>
				track.type === TrackType.Audio &&
				(this.analysisTrackId == null || track.id === this.analysisTrackId)
		);
		bindAnalyzedSubtitles(
			clips,
			audio.flatMap((track) =>
				track.clips.filter((clip): clip is AssetClip => clip instanceof AssetClip)
			)
		);
	}

	/**
	 * Sélectionne une piste d'éléments visuels, en écartant les sous-titres libres.
	 * @param {boolean} [requireUnique=false] Refuse d'écrire un préréglage si plusieurs cibles existent.
	 * @returns {CustomTextTrack | undefined} Piste réservée aux éléments du préréglage vidéo.
	 */
	getCustomClipTrack(requireUnique = false): CustomTextTrack | undefined {
		const tracks = this.tracks.filter(
			(track) =>
				track.type === TrackType.CustomClip && !track.freeSubtitle && !track.footnoteEdition
		) as CustomTextTrack[];
		return requireUnique && tracks.length ? selectTrack(tracks, TrackType.CustomClip) : tracks[0];
	}

	/**
	 * Retourne la première piste de la timeline du type spécifié.
	 * @param trackType Le type de piste à rechercher (Audio, Video, etc.)
	 * @returns La première piste trouvée du type spécifié
	 */
	getFirstTrack(trackType: TrackType) {
		if (trackType === TrackType.Subtitle) return this.getSubtitleTrack();
		const track = this.tracks.find((t) => t.type === trackType);
		if (!track) throw new Error('Track not found.');
		return track;
	}

	doesTrackExist(trackType: TrackType): boolean {
		return this.tracks.some((track) => track.type === trackType);
	}

	/**
	 * Ajoute une nouvelle piste à la timeline.
	 * @param track La piste à ajouter
	 */
	addTrack(track: Track) {
		validateTracks([track, ...this.tracks]);
		this.tracks.unshift(track);
	}
}

// Enregistre les classes enfants pour la désérialisation automatique
SerializableBase.registerChildClass(Timeline, 'tracks', Track);
