import { editDocument } from '$lib/editor/projectSession';
import { AssetType, TrackType } from '../enums.js';
import { AssetClip } from '../Clip.svelte.js';
import type { Asset } from '../Asset.svelte.js';
import { Track } from './Track.svelte.js';

export const DEFAULT_IMAGE_CLIP_DURATION_MS = 10_000;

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
	 * @returns {'added' | 'looped'} Résultat de l'insertion.
	 */
	addAssetHeadless(asset: Asset, imageAsFullBackground: boolean = true): 'added' | 'looped' {
		const lastClip = this.clips.length > 0 ? this.clips[this.clips.length - 1] : null;
		if (lastClip) {
			if (this.clips.some((clip) => clip instanceof AssetClip && clip.loopUntilAudioEnd)) {
				return 'looped';
			}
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
