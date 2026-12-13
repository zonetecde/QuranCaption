import { get } from 'svelte/store';
import LL from './i18n-svelte';

/**
 * Formate une touche configurée pour les réglages et les menus.
 * @param {string | undefined} k Touche enregistrée.
 * @returns {string} Libellé de la touche.
 */
export function formatKey(k: string | undefined): string {
	if (!k) return get(LL).common.none();
	if (k === 'control') return get(LL).settings.ctrl();
	if (k === 'control+shift') return get(LL).settings.ctrlShift();
	if (k === 'scroll') return get(LL).settings.scroll();
	if (k === ' ') return get(LL).settings.space();
	const specials: Record<string, string> = {
		arrowleft: 'ArrowLeft',
		arrowright: 'ArrowRight',
		arrowup: 'ArrowUp',
		arrowdown: 'ArrowDown',
		pageup: 'PageUp',
		pagedown: 'PageDown',
		escape: get(LL).settings.esc(),
		enter: get(LL).settings.enter(),
		backspace: get(LL).settings.backspace()
	};
	return specials[k] ?? (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1));
}
