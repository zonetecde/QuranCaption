import { display } from '$lib/runes/display.svelte';
import { androidBackButton } from '$lib/platform/android/back';
import { isAndroid } from '$lib/platform/capabilities';

/**
 * Adapte la distance de fermeture à la hauteur visible du panneau.
 * @param {HTMLElement} panel Panneau mobile.
 * @returns {number} Distance minimale en pixels.
 */
export function sheetCloseDistance(panel: HTMLElement): number {
	return isAndroid ? Math.min(180, Math.max(88, panel.getBoundingClientRect().height / 4)) : 24;
}

const DRAG_TITLE_HEIGHT_PX = 112;
const INTERACTIVE_SELECTOR = 'button, input, select, textarea, a, label, [contenteditable="true"]';
/**
 * Transforme un panneau de modal en feuille mobile refermable.
 *
 * @param {HTMLElement} panel Panneau principal du modal.
 * @param {() => void} onClose Fermeture du modal.
 * @returns {() => void} Nettoyage des écouteurs et styles temporaires.
 */
export function setupMobileModalSheet(panel: HTMLElement, onClose: () => void): () => void {
	const directParent = panel.parentElement;
	const wrapper =
		directParent &&
		(directParent.classList.contains('modal-wrapper') || directParent.classList.contains('fixed'))
			? directParent
			: (panel.closest<HTMLElement>('.modal-wrapper') ?? directParent);
	if (!wrapper) return () => {};

	const contentWrapper = panel.parentElement !== wrapper ? panel.parentElement : null;
	wrapper.classList.add('compact-sheet-wrapper');
	contentWrapper?.classList.add('compact-sheet-content');
	panel.classList.add('compact-sheet-panel');
	// Une vraie cible tactile empêche Android de convertir le geste en défilement.
	const grip = document.createElement('span');
	grip.className = 'compact-sheet-grip';
	grip.setAttribute('aria-hidden', 'true');
	panel.append(grip);

	let startY = 0;
	let offsetY = 0;
	let dragging = false;

	/**
	 * Commence le geste depuis la poignée ou le titre du modal.
	 *
	 * @param {PointerEvent} event Événement pointeur initial.
	 * @returns {void}
	 */
	function startDrag(event: PointerEvent): void {
		if (!event.isPrimary || event.button !== 0) return;
		const rect = panel.getBoundingClientRect();
		if (event.clientY > rect.top + DRAG_TITLE_HEIGHT_PX) return;
		if (event.target instanceof Element && event.target.closest(INTERACTIVE_SELECTOR)) return;

		startY = event.clientY;
		offsetY = 0;
		dragging = true;
		panel.classList.add('is-dragging');
		panel.setPointerCapture(event.pointerId);
	}

	/**
	 * Déplace progressivement la feuille avec le doigt.
	 *
	 * @param {PointerEvent} event Événement de déplacement.
	 * @returns {void}
	 */
	function moveDrag(event: PointerEvent): void {
		if (!dragging) return;
		event.preventDefault();
		offsetY = Math.max(0, event.clientY - startY);
		panel.style.transform = `translateY(${offsetY}px)`;
	}

	/**
	 * Ferme la feuille ou la remet en place selon la distance glissée.
	 *
	 * @returns {void}
	 */
	function endDrag(): void {
		if (!dragging) return;
		dragging = false;
		panel.classList.remove('is-dragging');
		panel.style.transform = '';
		if (offsetY >= sheetCloseDistance(panel)) onClose();
		offsetY = 0;
	}

	/**
	 * Ferme le modal lorsque son arrière-plan est touché.
	 *
	 * @param {PointerEvent} event Événement reçu par le wrapper.
	 * @returns {void}
	 */
	function closeFromBackdrop(event: PointerEvent): void {
		if (event.target === wrapper) onClose();
	}

	/** N'interprète pas une rotation comme un geste de fermeture. @returns {void} */
	function cancelDrag(): void {
		offsetY = 0;
		endDrag();
	}

	panel.addEventListener('pointerdown', startDrag);
	panel.addEventListener('pointermove', moveDrag);
	panel.addEventListener('pointerup', endDrag);
	panel.addEventListener('pointercancel', cancelDrag);
	panel.addEventListener('lostpointercapture', cancelDrag);
	window.addEventListener('orientationchange', cancelDrag);
	wrapper.addEventListener('pointerdown', closeFromBackdrop);

	return () => {
		panel.removeEventListener('pointerdown', startDrag);
		panel.removeEventListener('pointermove', moveDrag);
		panel.removeEventListener('pointerup', endDrag);
		panel.removeEventListener('pointercancel', cancelDrag);
		panel.removeEventListener('lostpointercapture', cancelDrag);
		window.removeEventListener('orientationchange', cancelDrag);
		wrapper.removeEventListener('pointerdown', closeFromBackdrop);
		grip.remove();
		panel.classList.remove('compact-sheet-panel', 'is-dragging');
		panel.style.transform = '';
		wrapper.classList.remove('compact-sheet-wrapper');
		contentWrapper?.classList.remove('compact-sheet-content');
	};
}

/**
 * Action Svelte appliquant le comportement de feuille mobile à un modal.
 *
 * @param {HTMLElement} panel Panneau principal du modal.
 * @param {() => void} onClose Fermeture du modal.
 * @returns {void} Les effets sont nettoyés au démontage de l'action.
 */
export function modalSheet(panel: HTMLElement, onClose: () => void): void {
	$effect(() => androidBackButton(panel, onClose)?.destroy);
	$effect(() => {
		if (display.compact) return setupMobileModalSheet(panel, onClose);
	});
}
