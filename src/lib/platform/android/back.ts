import { get } from 'svelte/store';
import { currentMenu } from 'svelte-contextmenu/stores';
import { isAndroid } from '$lib/platform/capabilities';

const overlays: Array<() => void> = [];

/**
 * Conserve une seule entrée de garde pour la WebView, même avec des dialogues imbriqués.
 * @returns {() => void} Désinstallation à la fermeture de la page principale.
 */
export function setupAndroidBackGuard(): () => void {
	/** Ferme uniquement le panneau supérieur et réarme le retour système. @returns {void} */
	function back(): void {
		history.pushState(history.state, '');
		if (get(currentMenu)) currentMenu.set(null);
		else overlays.at(-1)?.();
	}
	history.pushState(history.state, '');
	window.addEventListener('popstate', back);
	return () => window.removeEventListener('popstate', back);
}

/**
 * Enregistre le panneau actif indépendamment de ses dimensions.
 * @param {HTMLElement} _element Élément du panneau.
 * @param {() => void} onClose Action de retour.
 * @returns {{destroy: () => void}} Désinscription du panneau.
 */
export function androidBackButton(_element: HTMLElement, onClose: () => void) {
	if (!isAndroid) return;
	overlays.push(onClose);
	return {
		/** Retire ce panneau même s'il est fermé par une autre action. @returns {void} */
		destroy() {
			const index = overlays.lastIndexOf(onClose);
			if (index >= 0) overlays.splice(index, 1);
		}
	};
}
