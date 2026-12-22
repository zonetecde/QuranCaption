import { recipients } from '$lib/services/batch/collective.svelte';
import { translationLock } from '$lib/editor/translations/translationEdits';
import toast from 'svelte-5-french-toast';
import type { Edition } from '$lib/classes/translations/Edition';
import type { Project } from '$lib/classes/project/Project';
import ModalManager from '$lib/components/modals/ModalManager';
import LL from '$lib/i18n/i18n-svelte';
import { projectTask } from '$lib/services/providers/projectTask';
import { get } from 'svelte/store';

/**
 * @param {Project} project Document affiché à l'ouverture de la confirmation.
 * @param {Edition} edition Édition sélectionnée.
 * @param {'reset' | 'remove'} action Commande à confirmer.
 * @returns {Promise<void>} Fin de la commande si la vue reste valide.
 */
export async function confirmTranslationEdit(
	project: Project,
	edition: Edition,
	action: 'reset' | 'remove'
): Promise<void> {
	const reason = translationLock(project, [edition.name]);
	if (reason) {
		toast.error(reason);
		return;
	}
	const valid = projectTask(project);
	const messages = get(LL).translations;
	const prompt =
		action === 'reset' ? messages.translationResetConfirm : messages.translationRemoveConfirm;
	const ids = action === 'remove' ? recipients(project) : [];
	if (
		!(await ModalManager.confirmModal(
			prompt({ author: edition.author }) + (ids.length ? ' (' + ids.length + ')' : '')
		))
	)
		return;
	if (action === 'remove' && ids.join() !== recipients(project).join()) return;
	const lock = translationLock(project, [edition.name]);
	if (lock) {
		toast.error(lock);
		return;
	}
	if (!valid()) return;
	const translations = project.content.projectTranslation;
	if (action === 'reset') await translations.resetTranslation(project, edition);
	else translations.removeTranslation(project, edition);
}
