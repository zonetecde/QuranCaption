import type { Project } from '$lib/classes/project/Project';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { editorSignal } from '../session/projectSession';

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
	editor.stylesEditor.currentSelection = target;
	if (target === 'translation') editor.stylesEditor.currentSelectionTranslation = category;
	editor.stylesEditor.scrollAndHighlight = category;
}
