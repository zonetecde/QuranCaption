import { on } from 'svelte/events';

/**
 * Navigation des onglets et des groupes de choix exclusifs, dans le sens visuel.
 * @param {HTMLElement} node Barre de choix.
 * @returns {{destroy:()=>void}} Nettoyage de l'écouteur.
 */
export function choiceKeys(node: HTMLElement) {
	return {
		destroy: on(node, 'keydown', (e) => {
			if (
				e.defaultPrevented ||
				e.altKey ||
				e.ctrlKey ||
				e.metaKey ||
				e.shiftKey ||
				!(e.target instanceof HTMLButtonElement)
			)
				return;
			const buttons = Array.from(
				node.querySelectorAll<HTMLButtonElement>(
					'button:is([aria-pressed], [data-choice], [data-tab]):enabled'
				)
			);
			const index = buttons.indexOf(e.target);
			if (index < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
			e.preventDefault();
			e.stopPropagation();
			const delta = (e.key === 'ArrowRight') !== node.matches(':dir(rtl)') ? 1 : -1;
			const next =
				buttons[
					e.key === 'Home'
						? 0
						: e.key === 'End'
							? buttons.length - 1
							: (index + delta + buttons.length) % buttons.length
				];
			next.focus();
			next.click();
		})
	};
}
