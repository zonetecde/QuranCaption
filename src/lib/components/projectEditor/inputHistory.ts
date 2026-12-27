import { untrack } from 'svelte';
import { desktopShortcuts, isAndroid } from '$lib/platform/capabilities';
import { matchesKey } from '$lib/services/shortcuts/shortcutKeys';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';

/**
 * Android publie la position du doigt dès le contact, avant de reconnaître le défilement.
 * @param {HTMLInputElement} node Curseur de l'inspecteur.
 * @param {AbortSignal} signal Fin de vie du contrôle.
 * @returns {void} Diffère la saisie jusqu'à l’appui simple ou au glissement horizontal.
 */
function guardRangeScroll(node: HTMLInputElement, signal: AbortSignal): void {
	node.classList.add('touch-pan-y');
	let start: PointerEvent | undefined;
	let initial = '';
	let pending = '';
	let vertical = false;

	node.addEventListener(
		'pointerdown',
		(event) => {
			if (!event.isPrimary || event.pointerType !== 'touch') return;
			start = event;
			initial = pending = node.value;
			vertical = false;
		},
		{ signal }
	);
	node.addEventListener(
		'input',
		(event) => {
			if (!start) return;
			event.stopImmediatePropagation();
			pending = node.value;
			node.value = initial;
		},
		{ capture: true, signal }
	);

	/** @param {PointerEvent} event Geste tactile en cours. @returns {void} Valide ou écarte la saisie. */
	function track(event: PointerEvent): void {
		if (!start || event.pointerId !== start.pointerId) return;
		const dx = Math.abs(event.clientX - start.clientX);
		const dy = Math.abs(event.clientY - start.clientY);
		if (event.type === 'pointermove') {
			if (vertical || Math.max(dx, dy) < 8) return;
			vertical = dy >= dx;
			if (vertical) return;
		}
		start = undefined;
		if (vertical || event.type === 'pointercancel' || pending === initial) return;
		if (event.type === 'pointerup' && Math.max(dx, dy) > 4) return;
		node.value = pending;
		node.dispatchEvent(new Event('input', { bubbles: true }));
	}

	node.addEventListener('pointermove', track, { signal });
	node.addEventListener('pointerup', track, { signal });
	node.addEventListener('pointercancel', track, { signal });
}

/**
 * Regroupe les événements input d'un curseur ou d'un sélecteur de couleur natif.
 * @param {HTMLInputElement|HTMLTextAreaElement} node Contrôle de la prévisualisation ou du menu de clip.
 * @param {string} label Commande à enregistrer.
 * @returns {{destroy: () => void}} Nettoyage après fermeture du contrôle.
 */
export function inputHistory(
	node: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
	label: string
) {
	if (label === 'batch export settings' && !globalState.shared.batchReview.active)
		return { destroy: () => {} };
	const project = globalState.currentProject!;
	const { history } = getProjectSession(project);
	const listeners = new AbortController();
	const options = { signal: listeners.signal };
	let editing = false;
	if (isAndroid && node instanceof HTMLInputElement && node.type === 'range')
		guardRangeScroll(node, listeners.signal);

	/** Termine le geste sans attendre la perte du focus. @returns {void} */
	function finish(): void {
		if (!editing) return;
		editing = false;
		// Le retrait du champ pendant le rendu peut déclencher blur et mettre à jour Annuler/Rétablir.
		untrack(() => history.commit());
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
	if (node.type === 'color')
		node.addEventListener(
			'cancel',
			() => {
				if (!editing) return;
				editing = false;
				untrack(() => history.cancel());
			},
			options
		);
	node.addEventListener('change', finish, options);
	node.addEventListener('blur', finish, options);
	if (node.type === 'range') {
		node.addEventListener('pointerup', finish, options);
		node.addEventListener('pointercancel', finish, options);
		node.addEventListener('lostpointercapture', finish, options);
	}
	if (desktopShortcuts)
		node.addEventListener(
			'keydown',
			(event) => {
				if (
					!(event instanceof KeyboardEvent) ||
					event.defaultPrevented ||
					project !== globalState.currentProject
				)
					return;
				const keys = globalState.settings?.shortcuts;
				if (!keys) return;
				if (editing && matchesKey(keys.MONTAGE.CANCEL_DRAG.keys, event)) {
					event.preventDefault();
					editing = false;
					node.dispatchEvent(new Event('scrubcancel'));
					history.cancel();
					return;
				}
				// L'éditeur laisse les raccourcis aux champs qui ont le focus.
				const redo = matchesKey(keys.EDITOR.REDO.keys, event);
				if (!redo && !matchesKey(keys.EDITOR.UNDO.keys, event)) return;
				event.preventDefault();
				if (editing && node.type === 'color') node.dispatchEvent(new Event('change'));
				finish();
				if (redo) ProjectHistoryManager.redo();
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

/**
 * Règle un champ numérique au glissement horizontal, avec les mêmes événements que la saisie.
 * @param {HTMLInputElement} node Champ numérique.
 * @param {number} speed Variation par pixel.
 * @returns {{destroy: () => void}} Nettoyage des écouteurs du geste.
 */
export function scrubNumber(node: HTMLInputElement, speed: number) {
	const listeners = new AbortController();
	let finishDrag: (() => void) | undefined;

	/** @param {PointerEvent} down Appui initial. @returns {void} Suit le geste jusqu'au relâchement. */
	function start(down: PointerEvent): void {
		const initial = node.valueAsNumber;
		if (down.button !== 0 || !down.isPrimary || !Number.isFinite(initial)) return;
		finishDrag?.();
		const drag = new AbortController();
		const options = { signal: drag.signal };
		let moved = false;
		const min = node.min === '' ? -Infinity : Number(node.min);
		const max = node.max === '' ? Infinity : Number(node.max);

		/** @param {PointerEvent} event Déplacement courant. @returns {void} Publie la valeur bornée. */
		function move(event: PointerEvent): void {
			if (event.pointerId !== down.pointerId || node.matches(':disabled')) return;
			const dx = event.clientX - down.clientX;
			if (!moved && Math.abs(dx) < 4) return;
			moved = true;
			event.preventDefault();
			const value = Math.min(max, Math.max(min, Math.round((initial + dx * speed) * 100) / 100));
			if (value === node.valueAsNumber) return;
			node.valueAsNumber = value;
			node.dispatchEvent(new Event('input', { bubbles: true }));
		}

		/** @returns {void} Clôt la transaction ouverte via inputHistory. */
		function finish(): void {
			drag.abort();
			finishDrag = undefined;
			if (moved) node.dispatchEvent(new Event('change', { bubbles: true }));
		}

		/** @param {PointerEvent} event Relâchement ou annulation. @returns {void} Termine le geste initié. */
		function stop(event: PointerEvent): void {
			if (event.pointerId === down.pointerId) finish();
		}

		finishDrag = finish;
		node.addEventListener(
			'scrubcancel',
			() => {
				drag.abort();
				finishDrag = undefined;
			},
			options
		);
		window.addEventListener('pointermove', move, options);
		window.addEventListener('pointerup', stop, options);
		window.addEventListener('pointercancel', stop, options);
		window.addEventListener('blur', finish, options);
	}

	node.addEventListener('pointerdown', start, { signal: listeners.signal });
	return {
		/** @returns {void} Nettoie le champ et le geste en cours. */
		destroy() {
			finishDrag?.();
			listeners.abort();
		}
	};
}
