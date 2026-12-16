import type { Project } from '$lib/classes/project/Project';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { textSelection, inspector, transitionSelection } from '../selection/textSelection.svelte';
import { editorSignal } from '../session/projectSession';

/** @param {string} category Catalogue group to reveal. @returns {void} Opens the effects library. */
export function browseEffects(category: string): void {
	inspector.libraryOpen = true;
	inspector.category = category;
}

/**
 * Set the destination together. The mounted style panel handles scrolling after its DOM update.
 * @param {Project} project Originating editor.
 * @param {'global' | 'arabic' | 'translation'} target Style scope.
 * @param {string} category Category or translation edition.
 * @returns {void}
 */
export function highlightCategory(
	project: Project,
	target: 'global' | 'arabic' | 'translation',
	category: string
): void {
	if (!editorSignal(project)) return;
	const editor = project.projectEditorState;
	editor.currentTab = ProjectEditorTabs.Style;
	inspector.open = true;
	transitionSelection.current = undefined;
	textSelection(project).layer =
		target === 'arabic'
			? 'arabic'
			: target === 'translation'
				? category
				: category === 'general' || category === 'overlay'
					? 'global'
					: category;
	editor.stylesEditor.currentSelection = target;
	if (target === 'translation') editor.stylesEditor.currentSelectionTranslation = category;
	editor.stylesEditor.scrollAndHighlight = category;
}
