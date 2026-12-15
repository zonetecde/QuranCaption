import { relativeMs, relativeSeconds, toMs, toSeconds } from '$lib/core/time';
/**
 * Convertit une position ou une durée de la timeline en pixels CSS.
 * @param {number} ms Temps en millisecondes.
 * @param {number} zoom Pixels par seconde.
 * @param {number} [origin] Origine de la piste en pixels.
 * @returns {number} Abscisse ou distance.
 */
export function timeToPixels(ms: number, zoom: number, origin = 0): number {
	return origin + toSeconds(relativeMs(ms)) * zoom;
}

/**
 * Convertit une abscisse ou un delta de déplacement en millisecondes.
 * @param {number} px Position ou delta en pixels CSS.
 * @param {number} zoom Pixels par seconde.
 * @param {number} [origin] Origine de la piste en pixels.
 * @returns {number} Temps signé, à la microseconde.
 */
export function pixelsToTime(px: number, zoom: number, origin = 0): number {
	return toMs(relativeSeconds((px - origin) / Math.max(zoom, 0.0001)));
}

/**
 * Borne le zoom pour les boutons, la molette et le pincement.
 * @param {number} zoom Échelle demandée.
 * @returns {number} Échelle admissible.
 */
export function clampTimelineZoom(zoom: number): number {
	// À exactement 10 px/s le rendu historique de la timeline est instable.
	return zoom === 10 ? 10.01 : Math.max(0.2, Math.min(100, zoom));
}

/**
 * Calcule les fenêtres des vignettes et des clips, avec une marge stable par demi-écran.
 * @param {number} scroll Défilement horizontal en pixels.
 * @param {number} width Largeur du conteneur.
 * @param {number} header Largeur de la colonne fixe.
 * @param {number} zoom Pixels par seconde.
 * @param {number} duration Durée totale en millisecondes.
 * @returns {{start: number, end: number, first: number, last: number}} Bornes en ms.
 */
export function timelineRanges(
	scroll: number,
	width: number,
	header: number,
	zoom: number,
	duration: number
) {
	const start = Math.max(0, pixelsToTime(scroll, zoom, header));
	const end = Math.min(duration, Math.max(start, pixelsToTime(scroll + width, zoom, header)));
	const viewport = pixelsToTime(width, zoom);
	const step = Math.max(1000, Math.min(60000, Math.ceil(viewport / 2)));
	const base = Math.floor(start / step) * step;
	return {
		start,
		end,
		first: Math.max(0, base - step),
		last: Math.min(duration, base + viewport + 2 * step)
	};
}
