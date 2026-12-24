import { onBackButtonPress } from '@tauri-apps/api/app';
import { get } from 'svelte/store';
import { currentMenu } from '$lib/components/shared/contextMenu';
import { isAndroid } from '$lib/platform/capabilities';

const overlays: Array<{ element: HTMLElement; close: () => void }> = [];

/**
 * Reçoit le retour système même si la WebView traite encore le retour précédent.
 * @returns {() => void} Désinstallation à la fermeture de la page principale.
 */
export function setupAndroidBackGuard(): () => void {
	const listener = onBackButtonPress(() => {
		if (get(currentMenu)) currentMenu.set(null);
		else overlays.findLast((o) => o.element.isConnected)?.close();
	});
	return () => void listener.then((subscription) => subscription.unregister());
}

/**
 * Enregistre le panneau actif indépendamment de ses dimensions.
 * @param {HTMLElement} _element Élément du panneau.
 * @param {() => void} onClose Action de retour.
 * @returns {{destroy: () => void}} Désinscription du panneau.
 */
export function androidBackButton(_element: HTMLElement, onClose: () => void) {
	if (!isAndroid) return;
	const overlay = { element: _element, close: onClose };
	overlays.push(overlay);
	return {
		/** Retire ce panneau même s'il est fermé par une autre action. @returns {void} */
		destroy() {
			const index = overlays.lastIndexOf(overlay);
			if (index >= 0) overlays.splice(index, 1);
		}
	};
}
