import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { getImageClips } from './imageClips';
import { getCustomStyleClips } from './ProjectStyleContentService';
import { editDocument } from '$lib/editor/session/projectSession';

/**
 * Résout les calques du projet du fond vers le premier plan, y compris les nouveaux éléments.
 * @param {ProjectContent} content Contenu du projet.
 * @param {string[]} [savedOrder] Ordre enregistré ; un tableau vide choisit les valeurs par défaut.
 * @returns {string[]} Identifiants ordonnés sans doublons ni éléments supprimés.
 */
export function getOverlayLayerOrder(
	content: ProjectContent,
	savedOrder: string[] = content.overlayLayerOrder ?? []
): string[] {
	const customClips = getCustomStyleClips(content);
	const defaults = [
		...getImageClips(content)
			.filter((clip) => clip.adjustments.aboveOverlay)
			.map((clip) => `media:${clip.id}`),
		'surah-name',
		'arabic',
		...content.projectTranslation.addedTranslationEditions.map((edition) => edition.name),
		'reciter-name',
		'verse-number',
		...customClips.map((clip) => `custom:${clip.id}`)
	];
	return [...new Set([...savedOrder, ...defaults])].filter((id) => defaults.includes(id));
}

/**
 * Complète les informations Z absentes sans modifier un ordre déjà enregistré.
 * @param {ProjectContent} content Contenu chargé ou créé.
 * @returns {boolean} Vrai si les informations Z ont été initialisées.
 */
export function ensureOverlayLayerOrder(content: ProjectContent): boolean {
	if (content.overlayLayerOrder?.length) return false;
	content.overlayLayerOrder = getOverlayLayerOrder(content, []);
	return true;
}

/**
 * Calcule une profondeur au-dessus des fonds et sous le cadre vidéo.
 * @param {string} id Identifiant du calque.
 * @param {string[]} order Ordre des calques de la révision à afficher.
 * @returns {number} Profondeur CSS du calque.
 */
export function getOverlayLayerZIndex(id: string, order: string[]): number {
	const index = order.indexOf(id);
	return 2 + (index < 0 ? order.length : index);
}

/**
 * Échange un élément avec le calque voisin en conservant l'historique du projet.
 * @param {ProjectContent} content Document propriétaire.
 * @param {string} id Identifiant du calque à déplacer.
 * @param {-1 | 1} direction Déplacement vers le fond ou le premier plan.
 * @param {string[]} [visibleIds] Calques actuellement affichés dans l'aperçu.
 * @returns {void}
 */
export function moveOverlayLayer(
	content: ProjectContent,
	id: string,
	direction: -1 | 1,
	visibleIds?: string[]
): void {
	if (!content) return;
	const order = getOverlayLayerOrder(content);
	const visibleOrder = visibleIds ? order.filter((layer) => visibleIds.includes(layer)) : order;
	const index = visibleOrder.indexOf(id);
	const neighbor = visibleOrder[index + direction];
	if (index < 0 || !neighbor) return;
	editDocument(content, 'move overlay layer', () => {
		const from = order.indexOf(id);
		const to = order.indexOf(neighbor);
		[order[from], order[to]] = [order[to], order[from]];
		content.overlayLayerOrder = order;
	});
}

/**
 * Place un calque à une position bornée en réutilisant les déplacements du menu contextuel.
 * @param {ProjectContent} content Document propriétaire.
 * @param {string} id Identifiant du calque.
 * @param {number} position Position souhaitée, de 1 (fond) au nombre de calques.
 * @returns {void}
 */
export function setOverlayLayerPosition(
	content: ProjectContent,
	id: string,
	position: number
): void {
	if (!content || !Number.isFinite(position)) return;
	const order = getOverlayLayerOrder(content);
	const from = order.indexOf(id);
	const to = Math.max(0, Math.min(order.length - 1, Math.round(position) - 1));
	if (from < 0 || from === to) return;
	editDocument(content, 'set overlay layer position', () => {
		for (let index = from; index !== to; index += to > from ? 1 : -1) {
			moveOverlayLayer(content, id, to > from ? 1 : -1);
		}
	});
}
