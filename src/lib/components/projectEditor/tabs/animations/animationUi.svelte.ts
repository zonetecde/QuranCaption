import { tick } from 'svelte';
import { panelContext } from '../../panelContext.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { cameraPreset, type CameraPreset } from '$lib/core/cameraMotion';
import ModalManager from '$lib/components/modals/ModalManager';
import { derived, get } from 'svelte/store';
import type { Project } from '$lib/classes/project/Project';
import { ProjectEditorTabs } from '$lib/classes/enums';
import type { ScreenEffect } from '$lib/core/screenEffects';
import LL from '$lib/i18n/i18n-svelte';
import { display } from '$lib/runes/display.svelte';
import { inspector } from '$lib/editor/selection/textSelection.svelte';
import { globalState } from '$lib/runes/globalState.svelte';

/** @param {string} id Identifiant stable de la carte. @returns {void} Sauvegarde uniquement les préférences. */
export function toggleAnimationFavorite(id: string): void {
	const settings = globalState.settings!;
	const list = settings.animationFavorites;
	if (list.includes(id)) settings.animationFavorites = list.filter((item) => item !== id);
	else list.push(id);
	void Settings.save();
}
const defaults = {
	expanded: false,
	focused: -1,
	variant: -1
};
// Keep the library and inspector on the same reactive object across partial hot reloads.
export const animationUi = $state<typeof defaults>(import.meta.hot?.data.animationUi ?? defaults);

/** @param {T[]} slots Compatible slots in timeline order. @returns {T | undefined} Focused variant, family or first match. */
export function preferredAnimation<
	T extends { family: number; animation?: { variant: number } | null }
>(slots: T[]): T | undefined {
	return (
		slots.find(
			(s) => s.family === animationUi.focused && s.animation?.variant === animationUi.variant
		) ??
		slots.find((s) => s.family === animationUi.focused) ??
		slots[0]
	);
}

/** @param {Project} project Owning document. @returns {ReturnType<typeof panelContext>} Filters for the current subview. */
export function animationFilters(project: Project) {
	const prefs = project.projectEditorState.stylesEditor;
	const view = prefs.animationTab;
	return panelContext(
		project,
		'animation-' +
			view +
			(view === 'animation' && prefs.screenMode
				? '-screen'
				: view === 'camera' && prefs.environmentTab
					? '-environment'
					: '')
	);
}
/** @param {number} family Native animation family. @param {boolean} [restore] Keep filters and the last subview.
 * @param {'text' | 'screen' | 'environment'} [view] Explicit destination within the family.
 * @returns {void} Reveal the requested subview. */
export function browseAnimation(
	family: number,
	restore = false,
	view?: 'text' | 'screen' | 'environment'
): void {
	const state = globalState.getStylesState;
	animationUi.expanded = false;
	if (!restore || view) {
		if (family === 13) state.environmentTab = view === 'environment';
		else if (family >= 3) state.screenMode = view === 'screen';
	}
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
	if (tab >= 3 && family !== 13 && !state.screenMode) state.animationEffect = tab;
	else if (tab >= 0 && tab < 3) state.animationTiming = family;
	animationUi.focused = family;
	animationUi.variant = -1;
	if (!restore) {
		const filters = animationFilters(globalState.currentProject!);
		filters.query = '';
		filters.favorites = false;
	}
	if (display.compact) {
		state.compactAnimationInspector = true;
		state.compactAnimationTimeline = false;
	} else inspector.libraryOpen = inspector.open = true;
	globalState.getVideoPreviewState.showLayers = false;
}

/** @param {Project} project Document ouvert. @returns {number} Famille active, ou destination vidéo indépendante du texte. */
export function studioFamily(project: Project): number {
	const state = project.projectEditorState.stylesEditor;
	switch (state.animationTab) {
		case 'presets':
			return -1;
		case 'cameraMotion':
			return -2;
		case 'camera':
			return state.environmentTab ? -3 : 13;
		case 'animation':
			return state.screenMode ? -4 : state.animationEffect;
		default:
			return state.animationTiming;
	}
}

export const screenLabels = derived(LL, ({ style }) => style.screens);
export const screenPreview = $state<{
	effect?: ScreenEffect | string;
	preset?: ScreenEffect[];
	held?: ScreenEffect | string;
	bypass: boolean;
}>(import.meta.hot?.data.screenPreview ?? { bypass: false });

if (import.meta.hot) {
	import.meta.hot.data.animationUi = animationUi;
	import.meta.hot.data.screenPreview = screenPreview;
}

/**
 * @param {Project} project Project owning the selected effect.
 * @param {boolean} inspect Whether the user picked an existing effect.
 * @returns {void} Keep the compact library open on insertion and reveal controls on reselection.
 */
export function focusLibraryItem(project: Project, inspect: boolean): void {
	const state = project.projectEditorState;
	const style = state.currentTab === ProjectEditorTabs.Style;
	const context = style ? panelContext(project, 'style-effects') : animationFilters(project);
	if (display.compact && !inspect) {
		context.inspectorHint++;
		return;
	}
	if (display.compact) {
		state.stylesEditor[style ? 'compactStyleInspector' : 'compactAnimationInspector'] = true;
		state.stylesEditor[style ? 'compactStyleTimeline' : 'compactAnimationTimeline'] = false;
	}
	if (inspect)
		void tick().then(() => {
			if (globalState.currentProject !== project) return;
			const target = document.querySelector(
				style ? '[data-effect-group] .style-control-list' : '.motion-detail .library + *'
			);
			target?.scrollIntoView({ block: 'start', container: 'nearest' } as ScrollIntoViewOptions);
		});
	context.inspectorHint = 0;
	state.videoPreview.showLayers = false;
	inspector.open = true;
}

/** @param {Project} project Owning project. @param {string} kind Effect type.
 * @param {string[]} [order] Topmost layers first. @returns {string | undefined} Selected copy or topmost match. */
export function screenInstance(
	project: Project,
	kind: string,
	order?: string[]
): string | undefined {
	const selected = project.projectEditorState.stylesEditor.screenId;
	const effects = project.content.screenEffects;
	return effects[selected]?.kind === kind
		? selected
		: (order ?? globalState.overlayOrder.toReversed()).find((id) => effects[id]?.kind === kind);
}

/** @param {Project} project Owning project. @param {string} id Screen layer. @returns {void} Keep the previous text target intact. */
export function inspectScreen(project: Project, id: string): void {
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Animations;
	state.stylesEditor.animationTab = 'animation';
	state.stylesEditor.screenMode = true;
	state.stylesEditor.screenId = id;
	focusLibraryItem(project, true);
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
