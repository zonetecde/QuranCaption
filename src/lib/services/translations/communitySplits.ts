import type { Project } from '$lib/classes/project/Project';
import type { Edition } from '$lib/classes/translations/Edition';
import {
	VerseTranslation,
	sliceTranslationTrimUnits
} from '$lib/classes/translations/Translation.svelte';
import { comparableRange, rangeProblems } from '$lib/editor/translations/coverage';
import { editTranslations, translationLock } from '$lib/editor/translations/translationEdits';
import { editorSignal } from '$lib/editor/session/projectSession';
import {
	buildAdvancedTrimVerseCandidates,
	trackTrimSources,
	type AdvancedTrimVerseCandidate
} from '../ai/AdvancedAITrimming';
import { cache, trimPassage } from '../ai/trimCache';
import { projectTask } from '../providers/projectTask';

/** @param {AdvancedTrimVerseCandidate} v Occurrence à vérifier. @param {Edition} edition Édition publique.
 * @returns {Array<VerseTranslation|null>} Sélections comparables, sans les champs de texte libre. */
function selections(v: AdvancedTrimVerseCandidate, edition: Edition) {
	return v.subtitles.map((clip) => {
		const t = clip.translations[edition.name];
		return t instanceof VerseTranslation && comparableRange(t, v.sourceTranslation, v.wordCount)
			? t
			: null;
	});
}

/** @param {AdvancedTrimVerseCandidate} v Occurrence continue. @param {Array<VerseTranslation|null>} ranges Sélections connues.
 * @returns {Set<number>} Positions en conflit, même si d’autres passages restent à compléter. */
function conflicts(v: AdvancedTrimVerseCandidate, ranges: (VerseTranslation | null)[]) {
	const invalid = new Set(
		rangeProblems(v.subtitles, ranges, v.wordCount).flatMap((p) => p.indices)
	);
	for (const [i, t] of ranges.entries()) {
		if (!t) continue;
		const clip = v.subtitles[i];
		const prev = ranges[i - 1];
		if (
			(!clip.startWordIndex && t.startWordIndex !== 0) ||
			(clip.isLastWordsOfVerse && t.endWordIndex !== v.wordCount - 1)
		)
			invalid.add(i);
		if (
			prev &&
			(t.startWordIndex > prev.endWordIndex + 1 ||
				t.startWordIndex < prev.startWordIndex ||
				t.endWordIndex <= prev.endWordIndex)
		) {
			invalid.add(i - 1);
			invalid.add(i);
		}
	}
	return invalid;
}

/** @param {Project} project Projet ouvert. @param {Edition} edition Édition publique.
 * @returns {Promise<number>} Nombre de sous-titres complétés sans génération IA. */
export async function fetchCommunitySplits(project: Project, edition: Edition) {
	if (edition.personal || edition.source === 'srt-import' || project.kind !== 'recitation')
		return 0;
	const current = projectTask(project);
	const signal = editorSignal(project) ?? new AbortController().signal;
	const verses = buildAdvancedTrimVerseCandidates(edition, false, project).filter(
		(v) =>
			v.sourceTranslation &&
			v.segments.some((s) => {
				const t = s.subtitle.translations[edition.name];
				return (
					t?.status === 'to review' &&
					!t.manuallyEdited &&
					(!t.text || t.text === v.sourceTranslation)
				);
			})
	);
	const unchanged = trackTrimSources(project, edition, verses);
	const updates: { v: AdvancedTrimVerseCandidate; i: number; t: VerseTranslation }[] = [];
	for (let offset = 0; offset < verses.length; offset += 100) {
		const group = verses.slice(offset, offset + 100);
		const reply = await cache(
			{ verses: group.map((v) => trimPassage(edition, v)) },
			signal,
			true,
			'segments'
		);
		if (!Array.isArray(reply) || reply.length !== group.length)
			throw new Error('Invalid cache response');
		group.forEach((v, j) => {
			const ranges = selections(v, edition);
			const proposed = new Set<number>();
			v.subtitles.forEach((clip, i) => {
				const local = clip.translations[edition.name];
				if (
					!(local instanceof VerseTranslation) ||
					local.manuallyEdited ||
					local.isBruteForce ||
					local.status !== 'to review' ||
					(local.text && local.text !== v.sourceTranslation)
				)
					return;
				ranges[i] = null;
				const entry = reply[j]?.[i];
				if (
					!Array.isArray(entry?.range) ||
					entry.range.length !== 2 ||
					!entry.range.every(Number.isSafeInteger)
				)
					return;
				const [start, end] = entry.range;
				const text = sliceTranslationTrimUnits(v.sourceTranslation, start, end);
				const t = new VerseTranslation(text, 'community');
				t.startWordIndex = start;
				t.endWordIndex = end;
				if (!text || !comparableRange(t, v.sourceTranslation, v.wordCount)) return;
				const ref = entry.publication;
				if (
					/^[a-f0-9]{64}$/.test(ref?.id) &&
					Number.isSafeInteger(ref.updated) &&
					Number.isSafeInteger(ref.segment)
				)
					t.publication = {
						id: ref.id,
						updated: ref.updated,
						segment: ref.segment,
						reported: ref.reported === true,
						start,
						end,
						arabicStart: clip.startWordIndex,
						arabicEnd: clip.endWordIndex
					};
				ranges[i] = t;
				proposed.add(i);
			});
			const invalid = conflicts(v, ranges);
			for (const i of proposed) if (!invalid.has(i)) updates.push({ v, i, t: ranges[i]! });
		});
	}
	if (!current() || !unchanged(verses) || translationLock(project, [edition.name]))
		throw new Error('Project changed');
	if (!updates.length) return 0;
	const targets = updates.map(({ v, i }) => v.subtitles[i]);
	return editTranslations(project, 'fetch community translations', [edition.name], targets, () => {
		for (const { v, i, t } of updates) {
			const target = v.subtitles[i].translations[edition.name] as VerseTranslation;
			target.selectRange(v.sourceTranslation, t.startWordIndex, t.endWordIndex);
			target.publication = t.publication;
			target.status = 'community';
			target.reviewReason = '';
		}
		project.content.projectTranslation.updateProjectPercentage(project, edition);
		return targets.length;
	});
}
