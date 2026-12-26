import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
import { currentMenu } from '$lib/components/shared/contextMenu';
import { get } from 'svelte/store';
import { tick } from 'svelte';

/** @param {HTMLElement} panel Tiroir modal. @param {() => void} close Ferme la vue. @returns {{destroy:()=>void}} Nettoyage et retour au lanceur. */
export function panelSheet(panel: HTMLElement, close: () => void) {
	const launcher = document.activeElement;
	/** @returns {void} Remonte d’abord au niveau parent de l’outil. */
	function back(): void {
		const parent = panel.querySelector<HTMLButtonElement>('[data-panel-back]');
		if (parent) {
			parent.click();
			void tick().then(focusPanel);
		} else close();
	}
	/** @returns {HTMLElement[]} Actions visibles, dans l’ordre du DOM. */
	function controls(): HTMLElement[] {
		return Array.from(
			panel.querySelectorAll<HTMLElement>(
				'button:enabled,input:enabled,select:enabled,textarea:enabled,a[href],[tabindex="0"]'
			)
		).filter((el) => el.tabIndex >= 0 && el.getClientRects().length && !el.closest('[inert]'));
	}
	/** @returns {void} Évite de déclencher le clavier virtuel à l’ouverture. */
	function focusPanel(): void {
		if (!panel.isConnected) return;
		const target =
			panel.querySelector<HTMLElement>('.panel-tabs [aria-pressed="true"],[data-panel-back]') ??
			controls().find((el) => el.tagName === 'BUTTON') ??
			panel;
		target.focus({ preventScroll: true });
	}
	/** @param {KeyboardEvent} event Touche reçue par le panneau. @returns {void} */
	function key(event: KeyboardEvent): void {
		if (event.defaultPrevented || event.isComposing || get(currentMenu)) return;
		if (event.key === 'Escape') {
			const field = event.target;
			if (field instanceof HTMLInputElement && field.type === 'search' && field.value) {
				field.value = '';
				field.dispatchEvent(new Event('input', { bubbles: true }));
			} else back();
			event.preventDefault();
			event.stopPropagation();
		} else if (event.key === 'Tab') {
			const items = controls();
			const index = items.indexOf(document.activeElement as HTMLElement);
			if (index < 0 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
				event.preventDefault();
				(items[event.shiftKey ? items.length - 1 : 0] ?? panel).focus();
			}
		}
	}
	panel.tabIndex = -1;
	panel.setAttribute('aria-modal', 'true');
	panel.addEventListener('keydown', key);
	modalSheet(panel, back);
	void tick().then(focusPanel);
	return {
		destroy() {
			panel.removeEventListener('keydown', key);
			void tick().then(() => {
				if (
					launcher instanceof HTMLElement &&
					launcher.isConnected &&
					document.activeElement === document.body
				)
					launcher.focus({ preventScroll: true });
			});
		}
	};
}
