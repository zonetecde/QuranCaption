import { tick } from 'svelte';
import { expect } from 'vitest';

/** Ouvre le sélecteur et renvoie ses choix visibles.
 * @param {Element | null} button Sélecteur du panneau.
 * @returns {Promise<HTMLButtonElement[]>} Choix affichés dans le menu.
 */
export async function openOptions(button: Element | null): Promise<HTMLButtonElement[]> {
	if (!(button instanceof HTMLButtonElement)) throw new Error('Sélecteur introuvable');
	if (button.ariaExpanded !== 'true') button.click();
	await tick();
	return [
		...document.querySelectorAll<HTMLButtonElement>(
			'.context-menu [role=menuitem]:has([data-value])'
		)
	];
}

/** Valide un choix dans le menu ouvert depuis le panneau.
 * @param {Element | null} button Sélecteur du panneau.
 * @param {string | number} choice Valeur textuelle ou position du choix.
 * @returns {Promise<void>} Mise à jour du panneau.
 */
export async function chooseOption(button: Element | null, choice: string | number): Promise<void> {
	const options = await openOptions(button);
	const option =
		typeof choice === 'number'
			? options[choice]
			: options.find(
					(item) => item.querySelector<HTMLElement>('[data-value]')?.dataset.value === choice
				);
	expect(option?.disabled).toBe(false);
	option!.click();
	await tick();
}
