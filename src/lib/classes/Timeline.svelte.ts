import { validateTracks } from '$lib/core/tracks';
import { Asset, AssetClip, Duration, TrackType } from './index.js';
import { SerializableBase } from './misc/SerializableBase.js';
import { Track } from './Track.svelte.js';

export class Timeline extends SerializableBase {
	tracks: Track[] = $state([]);

	constructor(tracks: Track[] = []) {
		super();
		this.tracks = tracks;
	}

	getLongestTrackDuration(): Duration {
		return new Duration(Math.max(0, ...this.tracks.map((track) => track.getDuration().ms)));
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

	/**
	 * Retourne la première piste de la timeline du type spécifié.
	 * @param trackType Le type de piste à rechercher (Audio, Video, etc.)
	 * @returns La première piste trouvée du type spécifié
	 */
	getFirstTrack(trackType: TrackType) {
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
