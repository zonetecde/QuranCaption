import { tick } from 'svelte';
import { get } from 'svelte/store';
import { currentMenu } from 'svelte-contextmenu/stores';

interface ContextMenuController {
	show(event: MouseEvent): void;
}

/**
 * Affiche un menu contextuel en le maintenant dans le viewport mobile.
 * @param {ContextMenuController | null | undefined} controller Menu contextuel à afficher.
 * @param {MouseEvent} event Événement ayant déclenché l'ouverture du menu.
 * @returns {Promise<void>} Promesse résolue après le repositionnement du menu.
 */
export async function showContextMenuInViewport(
	controller: ContextMenuController | null | undefined,
	event: MouseEvent
): Promise<void> {
	event.preventDefault();
	if (!controller) return;

	controller.show(event);
	await tick();

	const menu = get(currentMenu) as HTMLElement | null;
	if (!menu) return;

	const margin = 8;
	const viewport = window.visualViewport;
	const viewportLeft = viewport?.offsetLeft ?? 0;
	const viewportTop = viewport?.offsetTop ?? 0;
	const viewportWidth = viewport?.width ?? window.innerWidth;
	const viewportHeight = viewport?.height ?? window.innerHeight;

	menu.style.boxSizing = 'border-box';
	menu.style.maxWidth = `${viewportWidth - margin * 2}px`;
	// Android peut afficher sa barre de navigation par-dessus le viewport de la WebView.
	menu.style.maxHeight = `max(0px, calc(${viewportHeight - margin * 2}px - max(40px, env(safe-area-inset-bottom, 0px))))`;
	menu.style.overflow = 'auto';
	menu.style.overscrollBehavior = 'contain';

	const availableHeight = Number.parseFloat(getComputedStyle(menu).maxHeight);
	const rect = menu.getBoundingClientRect();
	const left = Math.max(
		viewportLeft + margin,
		Math.min(rect.left, viewportLeft + viewportWidth - margin - rect.width)
	);
	const top = Math.max(
		viewportTop + margin,
		Math.min(rect.top, viewportTop + margin + availableHeight - rect.height)
	);

	menu.style.left = `${Number.parseFloat(menu.style.left) + left - rect.left}px`;
	menu.style.top = `${Number.parseFloat(menu.style.top) + top - rect.top}px`;
}
