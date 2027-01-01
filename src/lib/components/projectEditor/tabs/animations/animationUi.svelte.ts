import type { TranslationFunctions } from '$lib/i18n/i18n-types';
import type { EffectGroup, EffectScope } from '$lib/editor/styles/styleEffects';
import { animationSlots, animationVariant, animationName } from '$lib/editor/styles/animations';
import { panelContext } from '../../panelContext.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { derived } from 'svelte/store';
import type { Project } from '$lib/classes/project/Project';
import { ProjectEditorTabs } from '$lib/classes/enums';
import type { ScreenEffect } from '$lib/core/screenEffects';
import LL from '$lib/i18n/i18n-svelte';
import { display } from '$lib/runes/display.svelte';
import { clearSelection } from '$lib/editor/selection/selection';
import { inspector, showStudioPanel } from '$lib/editor/selection/textSelection.svelte';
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
	focused: -1,
	variant: -1
};
// Keep the library and inspector on the same reactive object across partial hot reloads.
export const animationUi = $state<typeof defaults>(import.meta.hot?.data.animationUi ?? defaults);

/** @param {EffectScope} scope Editing target. @param {TranslationFunctions} ll Current locale.
 * @returns {Array} The same ordered slots for the inspector and the timing tracks. */
export function studioSlots(scope: EffectScope, ll: TranslationFunctions) {
	return animationSlots(scope).map((slot) => {
		const { family, animation } = slot;
		const variant = animation && animationVariant(family, animation);
		return {
			...slot,
			id: family + '-' + variant,
			cut: variant === 'cut',
			name:
				variant != null
					? animationName(family, variant)
					: animation === null
						? ll.style.mixedValue()
						: ll.common.none()
		};
	});
}
/** @param {T[]} slots Compatible slots in timeline order. @returns {T | undefined} Focused variant, family or first match. */
export function preferredAnimation<
	T extends { family: number; animation?: { variant: number } | null }
>(slots: T[]): T | undefined {
	const { focused, variant } = animationUi;
	return (
		slots.find((s) => s.family === focused && s.animation?.variant === variant) ??
		slots.find((s) => s.family === focused) ??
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
	showStudioPanel();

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
	animationFilters(globalState.currentProject!).gallery = undefined;
	animationUi.focused = family;
	animationUi.variant = -1;
	if (!restore) {
		const filters = animationFilters(globalState.currentProject!);
		filters.query = '';
	}
	if (display.compact) {
		state.compactAnimationInspector = true;
		if (studioFamily(globalState.currentProject!) < -1) clearSelection(globalState.currentProject!);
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

/** @param {Project} project Projet actif. @param {EffectGroup} group Effet à inspecter.
 * @returns {void} Ouvre les réglages de l’effet depuis le catalogue ou la barre des effets actifs. */
export function focusEffect(project: Project, group: EffectGroup): void {
	showStudioPanel();
	const preferences = project.projectEditorState.stylesEditor;
	preferences.libraryTab = 'effects';
	preferences.effectCategory = group.category;
	preferences.currentPanel = 'effect';
	preferences.searchQuery = '';
	preferences.scrollPosition = 0;
	inspector.effectKey = undefined;
	focusLibraryItem(project);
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
 * @returns {void} Open the selected item's settings immediately on desktop and touch.
 */
export function focusLibraryItem(project: Project): void {
	const state = project.projectEditorState;
	const style = state.currentTab === ProjectEditorTabs.Style;
	if (state.currentTab === ProjectEditorTabs.Animations) showStudioPanel();
	const context = style ? panelContext(project, 'style-effects') : animationFilters(project);
	context.gallery = false;
	context.query = '';
	context.scroll = 0;
	if (display.compact) {
		state.stylesEditor[style ? 'compactStyleInspector' : 'compactAnimationInspector'] = true;
	}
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
	focusLibraryItem(project);
	screenPreview.effect = undefined;
	screenPreview.preset = undefined;
	screenPreview.held = undefined;
	screenPreview.bypass = false;
}

/** @param {string} id Catalogue identifier. @returns {number} Sort pinned choices before the original catalogue order. */
export function favoriteRank(id: string): number {
	return globalState.settings!.animationFavorites.includes(id) ? -1 : 0;
}
