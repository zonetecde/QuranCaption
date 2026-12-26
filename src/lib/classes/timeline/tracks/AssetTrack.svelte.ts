import { editDocument } from '$lib/editor/session/projectSession';
import { AssetType, TrackType } from '../../enums.js';
import { AssetClip } from '../clips/Clip.svelte.js';
import type { Asset } from '../../media/Asset.svelte.js';
import { Track } from './Track.svelte.js';

export const DEFAULT_IMAGE_CLIP_DURATION_MS = 10_000;

type TimelineMediaStream = {
	type: 'video' | 'audio';
	startMs: number;
	durationMs: number;
	sourceStartMs?: number;
};

/**
 * Lit les flux disponibles dans l'ordre de la sonde, avec une durée propre à chacun.
 * @param {Asset} asset Média choisi au chutier.
 * @returns {TimelineMediaStream[]} Flux à poser sur la timeline.
 */
export function timelineStreams(asset: Asset): TimelineMediaStream[] {
	const metadata = asset.metadata.timelineStreams;
	if (Array.isArray(metadata)) {
		return (metadata as TimelineMediaStream[]).filter(
			(stream) =>
				stream &&
				(stream.type === 'audio' || stream.type === 'video') &&
				Number.isFinite(stream.startMs) &&
				stream.startMs >= 0 &&
				Number.isFinite(stream.durationMs) &&
				stream.durationMs > 0 &&
				(stream.sourceStartMs == null ||
					(Number.isFinite(stream.sourceStartMs) && stream.sourceStartMs >= 0))
		);
	}
	if (asset.type === AssetType.Image)
		return [{ type: 'video', startMs: 0, durationMs: DEFAULT_IMAGE_CLIP_DURATION_MS }];
	if (asset.duration.ms > 0 && (asset.type === AssetType.Audio || asset.type === AssetType.Video))
		return [
			{
				type: asset.type === AssetType.Video ? 'video' : 'audio',
				startMs: 0,
				durationMs: asset.duration.ms
			}
		];
	return [];
}

/**
 * Recale une coupe sur le cycle vidéo, y compris avant le début de la source.
 * @param {Asset} asset Média vidéo.
 * @param {number} offset Position source en millisecondes.
 * @returns {number} Position dans le flux vidéo.
 */
export function loopSourceTime(asset: Asset, offset: number): number {
	const stream = timelineStreams(asset).find((s) => s.type === 'video');
	if (!stream) return Math.max(0, offset);
	const start = stream.sourceStartMs ?? stream.startMs;
	const duration = stream.durationMs;
	return start + ((((offset - start) % duration) + duration) % duration);
}

export class AssetTrack extends Track {
	volumePercent: number = $state(100);

	/**
	 * Initialise une piste destinée à recevoir des ressources multimédias.
	 * @param {TrackType} type Type de piste multimédia à créer.
	 */
	constructor(type: TrackType) {
		super(type);
	}

	/**
	 * Ajoute une ressource à la piste dans une commande annulable.
	 * @param {Asset} asset Ressource à convertir en clip.
	 * @param {boolean} imageAsFullBackground Étendre une première image à toute la vidéo.
	 * @returns {boolean} `true` lorsque la ressource a été ajoutée.
	 */
	addAsset(asset: Asset, imageAsFullBackground: boolean = true): boolean {
		return editDocument(
			this,
			'add asset clip',
			() => this.addAssetHeadless(asset, imageAsFullBackground) === 'added'
		);
	}

	/**
	 * Insère un clip d'asset sans historique, modal ni effet de preview.
	 * @param {Asset} asset Asset à placer après le dernier clip.
	 * @param {boolean} imageAsFullBackground Étendre une première image à toute la vidéo.
	 * @returns {'added'} Résultat de l'insertion.
	 */
	addAssetHeadless(asset: Asset, imageAsFullBackground: boolean = true): 'added' {
		const lastClip = this.clips.length > 0 ? this.clips[this.clips.length - 1] : null;
		if (lastClip) {
			if (
				this.type === TrackType.Video &&
				this.clips.length === 1 &&
				lastClip instanceof AssetClip &&
				lastClip.endTime === 0
			) {
				lastClip.endTime = DEFAULT_IMAGE_CLIP_DURATION_MS;
				lastClip.duration = DEFAULT_IMAGE_CLIP_DURATION_MS;
			}
			const startTime =
				this.type === TrackType.Audio ? this.getDuration().ms + 1 : lastClip.endTime + 1;
			const duration =
				asset.type === AssetType.Image ? DEFAULT_IMAGE_CLIP_DURATION_MS : asset.duration.ms;
			this.clips.push(new AssetClip(startTime, startTime + duration, asset.id));
		} else {
			const duration =
				asset.type === AssetType.Image && !imageAsFullBackground
					? DEFAULT_IMAGE_CLIP_DURATION_MS
					: asset.duration.ms;
			this.clips.push(new AssetClip(0, duration, asset.id));
		}
		return 'added';
	}
}
