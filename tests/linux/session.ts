import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';

/**
 * Écrit puis relit les projets et préférences au lancement suivant de l'application de test.
 * @param {string} dir Répertoire isolé du runner.
 * @param {boolean} reopen Deuxième démarrage du binaire.
 * @returns {Promise<void>} Rejet si un média ou un réglage a été perdu.
 */
export async function session(dir: string, reopen: boolean): Promise<void> {
	await Settings.load();
	const ui = globalState.settings!.persistentUiState;
	const path = dir + '/fond.mp4';
	if (reopen) {
		if (ui.projectCardView !== 'list') throw Error('settings.json');
		await ProjectService.loadUserProjectsDetails();
	} else {
		ui.projectCardView = 'list';
		await Settings.save();
	}
	for (const kind of ['recitation', 'speech'] as const) {
		const name = 'Récitation — ' + kind;
		if (!reopen) {
			const project = await ProjectService.createEmptyProject({ kind, name: 'Initial' });
			project.detail.name = name;
			project.content.addAssetHeadless(path);
			await ProjectService.saveAndIndex(project);
		}
		const detail = globalState.userProjectsDetails.find((p) => p.name === name);
		if (!detail) throw Error('Index ' + kind);
		const saved = await ProjectService.load(detail.id);
		if (
			saved.kind !== kind ||
			saved.detail.name !== name ||
			saved.content.assets[0]?.filePath !== path
		)
			throw Error('Project JSON ' + kind);
	}
}
