import type { Project } from '$lib/classes/project/Project';
import type { Edition } from '$lib/classes/translations/Edition';
import {
	getTranslationTrimUnits,
	type VerseTranslation
} from '$lib/classes/translations/Translation.svelte';
import { editTranslations, translationLock } from '$lib/editor/translations/translationEdits';
import { editorSignal } from '$lib/editor/session/projectSession';
import { buildAdvancedTrimVerseCandidates } from '../ai/AdvancedAITrimming';
import { lookupTrims } from '../ai/trimCache';
import { projectTask } from '../providers/projectTask';

/** @param {Project} project Projet ouvert. @param {Edition} edition Édition publique.
 * @returns {Promise<number>} Nombre de sous-titres complétés sans génération IA. */
export async function fetchCommunitySplits(project: Project, edition: Edition) {
	if (edition.personal || project.kind !== 'recitation') return 0;
	const current = projectTask(project);
	const verses = buildAdvancedTrimVerseCandidates(edition, false, project).filter((v) =>
		v.segments.every(({ subtitle, existingText }) => {
			const t = subtitle.translations[edition.name];
			return (
				t &&
				!t.manuallyEdited &&
				t.status === 'to review' &&
				(!existingText || existingText === v.sourceTranslation)
			);
		})
	);
	const hits = await lookupTrims(
		edition,
		[{ verses }],
		editorSignal(project) ?? new AbortController().signal,
		true
	);
	if (!current() || translationLock(project, [edition.name])) throw new Error('Project changed');
	if (!hits.size) return 0;
	const targets = [...hits.values()].flatMap(({ candidate }) => candidate.subtitles);
	return editTranslations(project, 'fetch community translations', [edition.name], targets, () => {
		for (const { candidate, result, publication } of hits.values()) {
			for (const { i, start, text } of result.segments) {
				const t = candidate.subtitles[i].translations[edition.name] as VerseTranslation;
				t.selectRange(
					candidate.sourceTranslation,
					start!,
					start! + getTranslationTrimUnits(text).length - 1
				);
				t.publication = publication?.[i];
				t.status = 'community';
				t.reviewReason = '';
			}
		}
		project.content.projectTranslation.updateProjectPercentage(project, edition);
		return targets.length;
	});
}
