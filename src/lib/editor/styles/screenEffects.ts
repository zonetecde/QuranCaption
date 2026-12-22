import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import type { ScreenEffect } from '$lib/core/screenEffects';
import { editDocument } from '$lib/editor/session/projectSession';
import { getOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';

/** @param {ProjectContent} content Document. @param {ScreenEffect[]} effects Effets du fond au premier plan.
 * @returns {string} Identifiant de la dernière instance créée. */
export function addScreens(content: ProjectContent, effects: ScreenEffect[]): string {
	return editDocument(content, 'edit screen', () => {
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
