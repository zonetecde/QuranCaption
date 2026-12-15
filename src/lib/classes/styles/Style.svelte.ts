import { normalizeTimeMs } from '$lib/core/time';
import { SerializableBase } from '../serialization/SerializableBase';
import type { TimedOverlayRange } from '$lib/services/styles/TimedOverlayRanges';
import { resolveKeyframeVisibilityOpacity, resolvePreviewKeyframeValue } from './styleRuntime';
import type { StyleKeyframe, StyleName, StyleValueType } from './types';

export class Style extends SerializableBase {
	static override __ignoredProperties = ['css', 'tailwind', 'tailwindClass'];
	id: string = $state('');
	name: string = '';
	description: string = '';
	value:
		| string
		| number
		| boolean
		| { width: number; height: number }
		| TimedOverlayRange[]
		| Style[] = $state('');
	valueType: StyleValueType = 'text';
	valueMin?: number = $state(-540);
	valueMax?: number = $state(540);
	step?: number;
	options?: string[];
	icon: string = '';
	keyframes: StyleKeyframe[] = $state([]);

	/**
	 * Initialise un style depuis ses valeurs sérialisées.
	 * @param {Partial<Style>} [init] Valeurs initiales du style.
	 */
	constructor(init?: Partial<Style>) {
		super();
		if (!init) return;
		Object.assign(this, init);
	}

	/**
	 * Ajoute ou remplace l'image clé située au temps demandé.
	 * @param {number} time Position absolue dans la timeline, en millisecondes.
	 * @param {Style['value']} value Valeur active à partir de cette position.
	 * @returns {void}
	 */
	setKeyframe(time: number, value: Style['value']): void {
		const normalizedTime = Math.max(0, normalizeTimeMs(time));
		const existing = this.keyframes.find((keyframe) => keyframe.time === normalizedTime);
		if (existing) existing.value = value;
		else this.keyframes.push({ time: normalizedTime, value });
		this.keyframes.sort((a, b) => a.time - b.time);
	}

	/**
	 * Résout la valeur active à une position de la timeline.
	 * @param {number} time Position absolue dans la timeline, en millisecondes.
	 * @param {number} fadeDuration Durée du fondu entre images clés en millisecondes.
	 * @returns {Style['value']} Valeur de base ou dernière image clé atteinte.
	 */
	getValueAt(time: number, fadeDuration = 0): Style['value'] {
		return resolvePreviewKeyframeValue(this, this.keyframes, time, this.value, fadeDuration);
	}

	/**
	 * Résout les images clés booléennes sous forme d'opacité de visibilité.
	 * @param {number} time Position absolue dans la timeline.
	 * @param {number} fadeDuration Durée du fondu en millisecondes.
	 * @returns {number} Opacité entre zéro et un.
	 */
	getVisibilityOpacityAt(time: number, fadeDuration = 0): number {
		return resolveKeyframeVisibilityOpacity(this.keyframes, time, this.value, fadeDuration);
	}

	/**
	 * Indique si une image clé existe au temps demandé.
	 * @param {number} time Position absolue dans la timeline, en millisecondes.
	 * @returns {boolean} `true` si le temps contient une image clé.
	 */
	hasKeyframeAt(time: number): boolean {
		const normalizedTime = Math.max(0, normalizeTimeMs(time));
		return this.keyframes.some((keyframe) => keyframe.time === normalizedTime);
	}

	/**
	 * Supprime l'image clé située au temps demandé.
	 * @param {number} time Position absolue dans la timeline, en millisecondes.
	 * @returns {void}
	 */
	removeKeyframe(time: number): void {
		const normalizedTime = Math.max(0, normalizeTimeMs(time));
		this.keyframes = this.keyframes.filter((keyframe) => keyframe.time !== normalizedTime);
	}

	/**
	 * Retourne l'image clé précédant strictement la position courante.
	 * @param {number} time Position absolue dans la timeline, en millisecondes.
	 * @returns {number | undefined} Temps précédent, ou `undefined`.
	 */
	getPreviousKeyframeTime(time: number): number | undefined {
		return this.keyframes.findLast((keyframe) => keyframe.time < time)?.time;
	}

	/**
	 * Retourne l'image clé suivant strictement la position courante.
	 * @param {number} time Position absolue dans la timeline, en millisecondes.
	 * @returns {number | undefined} Temps suivant, ou `undefined`.
	 */
	getNextKeyframeTime(time: number): number | undefined {
		return this.keyframes.find((keyframe) => keyframe.time > time)?.time;
	}

	/**
	 * Méthode utile uniquement si valueType est composite.
	 * @param {StyleName} styleId Le nom du style.
	 * @param {string | number | boolean} value La nouvelle valeur à appliquer.
	 * @returns {void}
	 */
	setCompositeStyleValue(styleId: StyleName, value: string | number | boolean) {
		if (this.valueType === 'composite') {
			const style = this.getCompositeStyle(styleId);
			if (style) {
				style.value = value;
			}
		}
	}

	/**
	 * Méthode utile uniquement si valueType est composite.
	 * Récupère un style composite par son ID
	 * @param {StyleName} styleId L'ID du style à récupérer.
	 * @returns {Style | undefined} Style composite correspondant ou `undefined`.
	 */
	getCompositeStyle(styleId: StyleName): Style | undefined {
		if (this.valueType === 'composite' && this.value instanceof Array) {
			const v = (this.value as Style[]).find((s) => s.id === styleId);
			if (v) return v;
		}

		// Le style composite n'a toujours pas été chargé
		return new Style({ id: styleId, value: 0 });
	}
}
