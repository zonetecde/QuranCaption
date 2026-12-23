import { mount, unmount } from 'svelte';
import { isAndroid } from '$lib/platform/capabilities';
import MobileColorPicker from './MobileColorPicker.svelte';

/** @param {MouseEvent & {currentTarget: HTMLInputElement}} event Activation du nuancier.
 * @returns {void} Conserve les événements du champ et son historique, même dans une modale.
 */
export function pickColor(event: MouseEvent & { currentTarget: HTMLInputElement }): void {
	if (!isAndroid) return;
	event.preventDefault();
	const input = event.currentTarget;
	const picker = mount(MobileColorPicker, {
		target: document.body,
		props: {
			value: input.value,
			/** @param {string} [color] Couleur validée, absente en cas d'annulation. @returns {void} */
			close(color?: string) {
				void unmount(picker);
				if (!color || !input.isConnected || input.value === color) return;
				input.value = color;
				input.dispatchEvent(new Event('input', { bubbles: true }));
				input.dispatchEvent(new Event('change', { bubbles: true }));
			}
		}
	});
}
