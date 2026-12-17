import { inspector } from '$lib/editor/selection/textSelection.svelte';

export const animationUi = $state({ family: -1, search: '', favorites: false, focused: -1 });

/** @param {number} family Native animation family. @returns {void} Reveal the current family and clear filters that might hide it. */
export function browseAnimation(family: number): void {
	animationUi.family = family;
	animationUi.focused = family;
	animationUi.search = '';
	animationUi.favorites = false;
	inspector.libraryOpen = true;
}
