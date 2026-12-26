import Settings from '$lib/classes/settings/Settings.svelte';
import { cameraPreset, type CameraPreset } from '$lib/core/cameraMotion';
import ModalManager from '$lib/components/modals/ModalManager';
import { get } from 'svelte/store';
import type { Project } from '$lib/classes/project/Project';
import { ProjectEditorTabs } from '$lib/classes/enums';
import type { ScreenEffect } from '$lib/core/screenEffects';
import LL from '$lib/i18n/i18n-svelte';
import { derived } from 'svelte/store';
import { display } from '$lib/runes/display.svelte';
import { inspector } from '$lib/editor/selection/textSelection.svelte';
import { globalState } from '$lib/runes/globalState.svelte';

const defaults = {
	search: '',
	favorites: false,
	focused: -1,
	inspectorHint: 0,
	variant: -1
};
// Keep the library and inspector on the same reactive object across partial hot reloads.
export const animationUi = $state<typeof defaults>(import.meta.hot?.data.animationUi ?? defaults);

/** @param {number} family Native animation family. @returns {void} Reveal the current family and clear filters that might hide it. */
export function browseAnimation(family: number): void {
	const state = globalState.getStylesState;
	state.screenMode = false;
	state.environmentTab = false;
	const tab = family === 12 ? 2 : family;
	state.animationTab =
		family === -2
			? 'cameraMotion'
			: family === 13
				? 'camera'
				: tab === -1
					? 'presets'
					: tab < 3
						? 'timing'
						: 'animation';
	if (tab >= 3 && family !== 13) state.animationEffect = tab;
	else if (tab >= 0 && tab < 3) state.animationTiming = tab;
	animationUi.focused = family;
	animationUi.variant = -1;
	animationUi.search = '';
	animationUi.favorites = false;
	if (display.compact) {
		state.compactAnimationInspector = false;
		state.compactAnimationTimeline = false;
	} else inspector.libraryOpen = true;
}

export const screenLabels = derived(LL, ({ style }) => style.screens);
export const screenPreview = $state<{
	effect?: ScreenEffect;
	preset?: ScreenEffect[];
	held?: ScreenEffect | string;
	bypass: boolean;
}>(import.meta.hot?.data.screenPreview ?? { bypass: false });

if (import.meta.hot) {
	import.meta.hot.data.animationUi = animationUi;
	import.meta.hot.data.screenPreview = screenPreview;
}

/** @param {Project} project Owning project. @param {string} id Screen layer. @returns {void} Keep the previous text target intact. */
export function inspectScreen(project: Project, id: string): void {
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Animations;
	state.stylesEditor.animationTab = 'animation';
	state.stylesEditor.screenMode = true;
	state.stylesEditor.screenId = id;
	state.stylesEditor.compactAnimationInspector = true;
	state.stylesEditor.compactAnimationTimeline = false;
	state.videoPreview.showLayers = false;
	inspector.open = true;
	screenPreview.effect = undefined;
	screenPreview.preset = undefined;
	screenPreview.held = undefined;
	screenPreview.bypass = false;
}

/** @param {CameraPreset} camera Movement or environment to reuse. @returns {Promise<void>} Save in the existing personal library. */
export async function saveCamera(camera: CameraPreset): Promise<void> {
	const project = globalState.currentProject;
	const preset = cameraPreset(camera);
	const name = (await ModalManager.inputModal(get(LL).style.presetName(), '', 56))?.trim();
	if (!name || globalState.currentProject !== project) return;
	globalState.settings!.animationPresets.push({
		id: crypto.randomUUID(),
		name,
		animations: {},
		look: {},
		camera: preset
	});
	await Settings.save();
	browseAnimation(-1);
}
