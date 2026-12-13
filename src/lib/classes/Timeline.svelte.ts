import type { SpeechTrack } from './tracks/SpeechTrack.svelte';
import { renderTrack, subtitleTrack, selectTrack, validateTracks } from '$lib/core/tracks';
import type { Asset } from './Asset.svelte';
import { AssetClip } from './Clip.svelte';
import { Duration } from './Duration';
import { TrackType } from './enums';
import { SerializableBase } from './misc/SerializableBase.js';
import { Track, type AssetTrack, SubtitleTrack } from './Track.svelte.js';

export class Timeline extends SerializableBase {
	tracks: Track[] = $state([]);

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

	removeAssetFromTracks(asset: Asset) {
		this.tracks.forEach((track) => {
			if (track.type === TrackType.Audio || track.type === TrackType.Video) {
				for (let i = track.clips.length - 1; i >= 0; i--) {
					const clip = track.clips[i];

					if (clip && (clip as AssetClip).assetId === asset.id) {
						track.removeClip(clip.id);
					}
				}
			}
		});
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
	 * Lit les médias utilisés par le rendu, ou une source désignée pour l'analyse.
	 * @param {TrackType.Audio | TrackType.Video} type Type de média.
	 * @param {number} [id] Identifiant de la source choisie.
	 * @returns {AssetTrack} Piste à lire.
	 */
	getMediaTrack(type: TrackType.Audio | TrackType.Video, id?: number): AssetTrack {
		return (
			id === undefined ? renderTrack(this.tracks, type) : this.getTrack(type, id)
		) as AssetTrack;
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
