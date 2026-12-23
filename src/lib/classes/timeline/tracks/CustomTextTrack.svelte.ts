import { TrackType } from '../../enums.js';
import { CustomClip, CustomTextClip } from '../clips/Clip.svelte.js';
import type { Category } from '../../styles';
import { Track } from './Track.svelte.js';

export class CustomTextTrack extends Track {
	/** Initialise une piste de textes personnalisés. */
	constructor() {
		super(TrackType.CustomClip);
	}

	/**
	 * Crée un clip personnalisé associé à une catégorie de style.
	 * @param {Category} customClipCategory Catégorie qui configure l'apparence du clip.
	 * @param {number} [startTime] Début du clip en millisecondes.
	 * @param {number} [endTime] Fin du clip en millisecondes.
	 * @returns {CustomTextClip} Clip ajouté dans la commande appelante.
	 */
	addCustomClip(
		customClipCategory: Category,
		startTime?: number,
		endTime?: number
	): CustomTextClip {
		const clip = new CustomTextClip(customClipCategory, startTime, endTime);
		this.clips.push(clip);
		this.clips.sort((a, b) => a.startTime - b.startTime);
		return clip;
	}

	/** @param {number} time Position en millisecondes. @returns {CustomTextClip | null} Premier texte actif. */
	override getCurrentClip(time: number): CustomTextClip | null {
		return this.getCurrentClips(time)[0] ?? null;
	}

	/**
	 * @param {number} currentTime Position sur la piste en millisecondes.
	 * @returns {CustomTextClip[]} Textes visibles, sans doubler une coupe à la même position.
	 */
	override getCurrentClips(currentTime: number): CustomTextClip[] {
		return this.clips.filter(
			(clip): clip is CustomTextClip =>
				clip instanceof CustomTextClip &&
				currentTime >= clip.startTime &&
				currentTime < clip.endTime
		);
	}

	/**
	 * Recherche le clip texte rattaché à une catégorie.
	 * @param {string} categoryId Identifiant de la catégorie recherchée.
	 * @returns {CustomTextClip | undefined} Clip texte correspondant, s'il existe.
	 */
	getCustomTextWithId(categoryId: string) {
		return this.clips.find(
			(clip) => clip instanceof CustomTextClip && clip.category?.id === categoryId
		) as CustomTextClip | undefined;
	}

	/**
	 * Recherche un clip personnalisé rattaché à une catégorie.
	 * @param {string} categoryId Identifiant de la catégorie recherchée.
	 * @returns {CustomClip | undefined} Clip correspondant, s'il existe.
	 */
	getCustomClipWithId(categoryId: string) {
		return this.clips.find(
			(clip) => clip instanceof CustomClip && clip.category?.id === categoryId
		) as CustomClip | undefined;
	}
}
