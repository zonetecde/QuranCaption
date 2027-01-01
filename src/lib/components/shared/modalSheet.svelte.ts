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

const TAB_SELECTOR = '.panel-tabs, [role="tablist"], [data-sheet-tabs], .media-sources, .modes';

/**
 * Laisse les appuis et le défilement horizontal aux onglets jusqu’au glissement vers le bas.
 * @param {HTMLElement} panel Tiroir ou barre d’onglets.
 * @param {(event: PointerEvent, panel: HTMLElement) => void} drag Geste de la poignée.
 * @returns {{destroy: () => void}} Retrait des écouteurs.
 */
export function sheetTabs(
	panel: HTMLElement,
	drag: (event: PointerEvent, panel: HTMLElement) => void
) {
	let start: PointerEvent | undefined;
	/** @param {PointerEvent} event Contact initial. @returns {void} */
	function down(event: PointerEvent): void {
		if (!event.isPrimary || event.button !== 0) return;
		start =
			event.target instanceof Element && event.target.closest(TAB_SELECTOR) ? event : undefined;
	}
	/** @param {PointerEvent} event Déplacement du doigt. @returns {void} */
	function move(event: PointerEvent): void {
		if (!start || event.pointerId !== start.pointerId || !event.buttons) return;
		const dx = Math.abs(event.clientX - start.clientX);
		const dy = event.clientY - start.clientY;
		if (Math.max(dx, Math.abs(dy)) < 8) return;
		if (dy > dx) drag(start, panel);
		start = undefined;
	}
	panel.addEventListener('pointerdown', down);
	panel.addEventListener('pointermove', move);
	return {
		/** @returns {void} Arrête la détection sur les onglets. */
		destroy() {
			panel.removeEventListener('pointerdown', down);
			panel.removeEventListener('pointermove', move);
		}
	};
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
	 * @param {HTMLElement} [tabs] Tiroir après détection d’un glissement sur les onglets.
	 * @returns {void}
	 */
	function startDrag(event: PointerEvent, tabs?: HTMLElement): void {
		if (!event.isPrimary || event.button !== 0) return;
		if (!tabs) {
			if (event.clientY > panel.getBoundingClientRect().top + DRAG_TITLE_HEIGHT_PX) return;
			if (
				event.target instanceof Element &&
				event.target.closest(INTERACTIVE_SELECTOR + ', ' + TAB_SELECTOR)
			)
				return;
		}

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

	/** @param {Event} event Annulation du geste ou rotation. @returns {void} */
	function cancelDrag(event: Event): void {
		// Le bouton cède sa capture implicite au tiroir au début du glissement.
		if (event.type === 'lostpointercapture' && event.target !== panel) return;
		offsetY = 0;
		endDrag();
	}

	const tabs = sheetTabs(panel, startDrag);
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
		tabs.destroy();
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
