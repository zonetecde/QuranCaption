import { getProjectSession } from '$lib/editor/projectSession';
import { globalState } from '$lib/runes/main.svelte';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';

/**
 * Regroupe les événements input d'un curseur ou d'un sélecteur de couleur natif.
 * @param {HTMLInputElement} node Contrôle de la prévisualisation ou du menu de clip.
 * @param {string} label Commande à enregistrer.
 * @returns {{destroy: () => void}} Nettoyage après fermeture du contrôle.
 */
export function inputHistory(node: HTMLInputElement, label: string) {
	const project = globalState.currentProject!;
	const { history } = getProjectSession(project);
	const listeners = new AbortController();
	const options = { signal: listeners.signal };
	let editing = false;

	/** Termine le geste sans attendre la perte du focus. @returns {void} */
	function finish(): void {
		if (!editing) return;
		editing = false;
		history.commit();
	}

	// Capturer avant le gestionnaire Svelte, y compris dans le portail des menus.
	node.addEventListener(
		'input',
		() => {
			if (editing) return;
			editing = true;
			history.begin(label);
		},
		{ ...options, capture: true }
	);
	node.addEventListener('change', finish, options);
	node.addEventListener('blur', finish, options);
	if (node.type === 'range') {
		node.addEventListener('pointerup', finish, options);
		node.addEventListener('pointercancel', finish, options);
		node.addEventListener('lostpointercapture', finish, options);
	}
	node.addEventListener(
		'keydown',
		(event) => {
			if (event.defaultPrevented || project !== globalState.currentProject) return;
			if (editing && event.key === 'Escape') {
				event.preventDefault();
				editing = false;
				history.cancel();
				return;
			}
			// L'éditeur laisse les raccourcis aux champs qui ont le focus.
			const key = event.key.toLowerCase();
			if (!(event.ctrlKey || event.metaKey) || (key !== 'z' && key !== 'y')) return;
			event.preventDefault();
			finish();
			if (key === 'y' || event.shiftKey) ProjectHistoryManager.redo();
			else ProjectHistoryManager.undo();
		},
		options
	);
	return {
		/** Libère les écouteurs et clôt le geste interrompu. @returns {void} */
		destroy() {
			listeners.abort();
			finish();
		}
	};
}
