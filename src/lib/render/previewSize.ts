/** Partage la résolution logique du moteur avec la surface de l'éditeur.
 * @param {{width:number,height:number}} dim Dimensions de sortie du projet.
 * @returns {[number,number]} Largeur et hauteur du repère de composition.
 */
export function previewSize(dim: { width: number; height: number }): [number, number] {
	const ratio = dim.width / dim.height;
	return Math.abs(ratio - 16 / 9) < 0.01
		? [1920, 1080]
		: ratio > 16 / 9
			? [1920, Math.round(1920 / ratio)]
			: [Math.round(1080 * ratio), 1080];
}
