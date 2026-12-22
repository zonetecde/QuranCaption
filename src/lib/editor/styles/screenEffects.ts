import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { screenDefaults, type ScreenEffect, type ScreenKind } from '$lib/core/screenEffects';
import { editDocument } from '$lib/editor/session/projectSession';
import { getOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';

const remembered = new WeakMap<ProjectContent, Partial<Record<ScreenKind, ScreenEffect>>>();

/** @param {ProjectContent} content Projet ouvert. @param {ScreenKind} kind Famille.
 * @returns {ScreenEffect} Derniers réglages désélectionnés dans ce projet ou valeurs initiales. */
export function screenChoice(content: ProjectContent, kind: ScreenKind): ScreenEffect {
	return remembered.get(content)?.[kind] ?? screenDefaults(kind);
}

/** @param {ProjectContent} content Projet ouvert. @param {string} id Calque retiré via sa vignette.
 * @returns {void} Conserve ses réglages hors du document et de son historique. */
export function deselectScreen(content: ProjectContent, id: string): void {
	const effect = content.screenEffects[id];
	if (!effect || content.layerFlags[id]?.locked) return;
	const choices = remembered.get(content) ?? {};
	choices[effect.kind] = JSON.parse(JSON.stringify(effect));
	remembered.set(content, choices);
	editScreen(content, id);
}

/** @param {ProjectContent} content Document. @param {ScreenEffect[]} effects Effets du fond au premier plan.
 * @param {boolean} [replace] Remplacer les effets d’écran non verrouillés.
 * @returns {string} Identifiant de la dernière instance créée. */
export function addScreens(
	content: ProjectContent,
	effects: ScreenEffect[],
	replace = false
): string {
	return editDocument(content, 'edit screen', () => {
		if (replace) {
			for (const id of Object.keys(content.screenEffects)) {
				if (content.layerFlags[id]?.locked) continue;
				delete content.screenEffects[id];
				delete content.layerFlags[id];
			}
		}
		const order = getOverlayLayerOrder(content);
		let id = '';
		for (const effect of effects) {
			id = 'screen:' + crypto.randomUUID();
			content.screenEffects[id] = JSON.parse(JSON.stringify(effect));
			order.push(id);
		}
		content.overlayLayerOrder = order;
		return id;
	});
}

/** @param {ProjectContent} content Document. @param {string} id Calque. @param {Partial<ScreenEffect>} [patch] Absence pour supprimer. @returns {void} */
export function editScreen(
	content: ProjectContent,
	id: string,
	patch?: Partial<ScreenEffect>
): void {
	if (!content.screenEffects[id] || content.layerFlags[id]?.locked) return;
	editDocument(content, 'edit screen', () => {
		if (patch) Object.assign(content.screenEffects[id], patch);
		else {
			delete content.screenEffects[id];
			delete content.layerFlags[id];
			content.overlayLayerOrder = content.overlayLayerOrder.filter((k) => k !== id);
		}
	});
}
