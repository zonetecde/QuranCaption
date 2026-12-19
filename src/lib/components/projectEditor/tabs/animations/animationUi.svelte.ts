import { display } from '$lib/runes/display.svelte';
import { inspector } from '$lib/editor/selection/textSelection.svelte';
import { globalState } from '$lib/runes/globalState.svelte';

export const animationUi = $state({
	search: '',
	favorites: false,
	focused: -1,
	variant: -1
});

/** @param {number} family Native animation family. @returns {void} Reveal the current family and clear filters that might hide it. */
export function browseAnimation(family: number): void {
	const state = globalState.getStylesState;
	state.animationTab = family === -1 ? 'presets' : family < 3 ? 'timing' : 'animation';
	if (family >= 3) state.animationEffect = family;
	else if (family >= 0) state.animationTiming = family;
	animationUi.focused = family;
	animationUi.variant = -1;
	animationUi.search = '';
	animationUi.favorites = false;
	if (display.compact) {
		state.compactAnimationInspector = false;
		state.compactAnimationTimeline = false;
	} else inspector.libraryOpen = true;
}
