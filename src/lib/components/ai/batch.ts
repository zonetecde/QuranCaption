import type { Project } from '$lib/classes/project/Project';
import type { StyleName } from '$lib/classes/styles/types';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { globalState } from '$lib/runes/globalState.svelte';
import { prepare, prepareEditor, type Proposal } from '$lib/services/ai/assistant';
import { recipients, collective, flushEdits } from '$lib/services/batch/collective.svelte';
import { BatchService } from '$lib/services/batch/BatchService';
import { ProjectService } from '$lib/services/project/ProjectService';
import { projectTask } from '$lib/services/providers/projectTask';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';

/**
 * @param {Project} project Document affiché.
 * @param {Proposal} proposal Proposition avec portée figée localement à l’envoi.
 * @returns {Promise<ReturnType<typeof prepare>>} Différences et commande liée à la sélection native.
 */
export async function planFor(
	project: Project,
	proposal: Proposal
): Promise<ReturnType<typeof prepare>> {
	const ids = recipients(project);
	const invalid = new Error(get(LL).editor.manualAi.proposalUnavailable());
	if (!proposal.batch) {
		// Les commandes natives de montage suivraient la portée du lot sans confirmation.
		if (
			ids.length > 1 &&
			proposal.changes.some((c) =>
				['duplicate', 'split', 'move', 'trimStart', 'trimEnd'].includes(c.key)
			)
		)
			throw invalid;
		return prepareEditor(
			project,
			proposal,
			globalState.settings?.savedVideoStylePresets ?? [],
			project.projectEditorState.export
		);
	}
	const { history } = getProjectSession(project);
	const current = projectTask(project);
	/** @returns {boolean} Aucune extension implicite en cas de changement de sélection. */
	const valid = () =>
		current() &&
		!!history.command &&
		!collective.busy &&
		globalState.shared.batchReview.writeScope === proposal.batch &&
		ids.length > 1 &&
		JSON.stringify(recipients(project)) === JSON.stringify(proposal.members);
	if (!valid() || ids.length * proposal.changes.length > 20000 || project.detail.batchId == null)
		throw invalid;
	for (const { target, key, scope, time } of proposal.changes) {
		const style = project.content.videoStyle.styles
			.find((t) => t.target === target)
			?.findStyle(key as StyleName);
		if (
			(target !== 'arabic' &&
				!project.content.projectTranslation.addedTranslationEditions.some(
					(e) => e.name === target
				)) ||
			!style ||
			!['number', 'select', 'boolean', 'color'].includes(style.valueType) ||
			(scope && scope !== 'project') ||
			time !== undefined
		)
			throw invalid;
	}
	const plan = prepare(project, proposal);
	// L’historique collectif réplique uniquement les valeurs réellement modifiées sur le projet actif.
	if (plan.diffs.length !== proposal.changes.length) throw invalid;
	const batch = await BatchService.load(project.detail.batchId);
	if (!ids.every((id) => batch.projects.some((item) => item.projectId === id))) throw invalid;
	const diffs: typeof plan.diffs = [];
	for (const { projectId, projectName } of batch.projects) {
		if (!ids.includes(projectId)) {
			diffs.push({ target: projectName, key: 'batch', before: undefined, after: false });
			continue;
		}
		const member = projectId === project.detail.id ? project : await ProjectService.load(projectId);
		if (!valid() || member.detail.batchId !== batch.id || member.kind !== project.kind)
			throw invalid;
		const rows = member === project ? plan.diffs : prepare(member, proposal).diffs;
		diffs.push({ target: projectName, key: 'batch', before: undefined, after: true }, ...rows);
	}
	return {
		diffs,
		/** @returns {Promise<void>} Lance la commande collective et attend les écritures natives. */
		async apply() {
			if (!valid()) throw invalid;
			history.track('set style', () => {
				plan.apply();
			});
			await flushEdits();
		}
	};
}
