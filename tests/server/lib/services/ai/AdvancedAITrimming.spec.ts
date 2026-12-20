import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
	applyAdvancedTrimValidationSuccess,
	buildAdvancedTrimBatches,
	type AdvancedTrimValidationSuccess,
	type AdvancedTrimVerseCandidate,
	validateAdvancedTrimBatchResult
} from '$lib/services/ai/AdvancedAITrimming';
import { Edition } from '$lib/classes/translations/Edition';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { SubtitleTrack } from '$lib/classes/timeline/tracks';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	applyAiBoldValidationSuccess,
	buildAiBoldCandidates
} from '$lib/services/ai/AiTranslationBoldingService';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';

/**
 * Construit une session réelle et indépendante contenant la traduction à annoter.
 * @param {Edition} edition Édition de la traduction.
 * @param {VerseTranslation} translation Texte initial.
 * @returns {Project} Projet dont la piste est déjà observée.
 */
function projectWithTranslation(edition: Edition, translation: VerseTranslation): Project {
	const track = new SubtitleTrack();
	track.clips = [
		new SubtitleClip(0, 1000, 1, 1, 0, 1, 'النص', [], false, true, { [edition.name]: translation })
	];
	const project = new Project(
		new ProjectDetail('Test', 'test'),
		new ProjectContent(new Timeline([track]))
	);
	getProjectSession(project);
	return project;
}

/**
 * Crée un candidat minimal avec un nombre de mots contrôlé.
 *
 * @param {number} index Index du verset.
 * @param {number} wordCount Nombre de mots estimé.
 * @returns {AdvancedTrimVerseCandidate} Candidat utilisable par le batcher.
 */
function createCandidate(index: number, wordCount: number): AdvancedTrimVerseCandidate {
	return {
		index,
		verseKey: `1:${index + 1}`,
		startTime: index * 1000,
		endTime: (index + 1) * 1000,
		subtitles: [],
		coverageOnlyTexts: [],
		hasFullVerseCoverage: false,
		sourceTranslation: 'word '.repeat(wordCount).trim(),
		wordCount,
		segments: [],
		isAlreadyReviewed: false
	};
}

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
});

describe('AdvancedAITrimming batches', () => {
	it('edits the supplied session and refuses a mixed batch even when another editor is active', () => {
		const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
		const text = new VerseTranslation('Source words', 'to review');
		const project = projectWithTranslation(edition, text);
		const other = projectWithTranslation(edition, new VerseTranslation('Other text', 'to review'));
		const previous = globalState.currentProject;
		globalState.currentProject = other;
		try {
			const [candidate] = buildAiBoldCandidates(project, edition, true);
			const [foreign] = buildAiBoldCandidates(other, edition, true);
			expect(candidate.translationText).toBe('Source words');
			const edit = { candidate, boldWordIndexes: [0] };
			expect(() =>
				applyAiBoldValidationSuccess(project, edition, [edit, { ...edit, candidate: foreign }])
			).toThrow('Stale subtitle selection');
			expect(text.inlineStyleRuns).toEqual([]);
			expect(getProjectSession(project).history.canUndo).toBe(false);
			expect(applyAiBoldValidationSuccess(project, edition, [edit]).appliedSegments).toBe(1);
			expect(text.inlineStyleRuns.length).toBeGreaterThan(0);
			expect(getProjectSession(other).history.canUndo).toBe(false);
			const { history } = getProjectSession(project);
			expect(history.undo()).toBe(true);
			expect(text.inlineStyleRuns).toEqual([]);
			history.track('manual edit', () => text.setTextAndClearInlineStyles('Edited'));
			expect(() => applyAiBoldValidationSuccess(project, edition, [edit])).toThrow(
				'Stale translation'
			);
			expect(text.text).toBe('Edited');
			expect(history.undo()).toBe(true);
			expect(text.text).toBe('Source words');
		} finally {
			globalState.currentProject = previous;
		}
	});

	it('uses the selected maximum word count for each batch', () => {
		const candidates = [createCandidate(0, 100), createCandidate(1, 100), createCandidate(2, 100)];

		const batches = buildAdvancedTrimBatches(candidates, 'gpt-5.4', 'none', 0, Infinity, 150);

		expect(batches.map((batch) => batch.wordCount)).toEqual([100, 100, 100]);
	});

	it.each([
		[1, 'two three', 'ai trimmed'],
		[1, 'three', 'ai error'],
		[2, 'two three', 'ai error'],
		[2, 'three', 'ai trimmed'],
		[2, 'four', 'ai error']
	] as const)(
		'checks Arabic overlap at %i against "%s" when applying AI results',
		(start, text, status) => {
			const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
			const source = 'one two three';
			const project = projectWithTranslation(edition, new VerseTranslation(source, 'to review'));
			const track = project.content.timeline.getRecitationTrack();
			const a = track.clips[0] as SubtitleClip;
			a.isLastWordsOfVerse = false;
			const b = new SubtitleClip(1000, 2000, 1, 1, start, 3, 'نص', [], false, true, {
				[edition.name]: new VerseTranslation(source, 'to review')
			});
			track.clips.push(b);
			const candidate = createCandidate(0, 3);
			candidate.sourceTranslation = source;
			candidate.subtitles = [a, b];
			candidate.segments = candidate.subtitles.map((subtitle, i) => ({
				i,
				subtitle,
				arabic: subtitle.text,
				wordByWordEnglish: [],
				needsAi: true,
				lockedRange: null,
				existingText: source
			}));
			applyAdvancedTrimValidationSuccess(
				edition,
				[
					{
						candidate,
						result: {
							verseKey: '1:1',
							segments: [
								{ i: 0, text: 'one two' },
								{ i: 1, text }
							]
						}
					}
				],
				project
			);
			expect(b.translations[edition.name].status).toBe(status);
		}
	);
	it('recalculates batch translation indexes from the explicit source translation', () => {
		const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
		const translation = new VerseTranslation('Source words', 'to review');
		const recalculate = vi
			.spyOn(translation, 'tryRecalculateTranslationIndexes')
			.mockImplementation(() => undefined);
		const project = projectWithTranslation(edition, translation);
		const subtitle = project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
		const candidate = {
			...createCandidate(0, 2),
			verseKey: '1:1',
			sourceTranslation: 'Source words',
			hasFullVerseCoverage: true,
			subtitles: [subtitle],
			segments: [
				{
					i: 0,
					arabic: 'text',
					wordByWordEnglish: [],
					needsAi: true,
					lockedRange: null,
					existingText: 'Source words',
					subtitle
				}
			]
		};
		const validVerse = {
			candidate,
			result: { verseKey: '1:1', segments: [{ i: 0, text: 'Source words' }] }
		} satisfies AdvancedTrimValidationSuccess;

		applyAdvancedTrimValidationSuccess(edition, [validVerse], project);

		expect(recalculate).toHaveBeenCalledWith('Source words');
	});

	it('indexes the source translation and keeps locked segments as prompt context', () => {
		const lockedSubtitle = {
			startWordIndex: 0,
			endWordIndex: 0
		} as SubtitleClip;
		const pendingSubtitle = {
			startWordIndex: 1,
			endWordIndex: 1
		} as SubtitleClip;
		const candidate = {
			...createCandidate(0, 2),
			verseKey: '1:1',
			sourceTranslation: 'Source words',
			hasFullVerseCoverage: true,
			subtitles: [lockedSubtitle, pendingSubtitle],
			segments: [
				{
					i: 0,
					arabic: 'الأول',
					wordByWordEnglish: ['first'],
					needsAi: false,
					lockedRange: [0, 0],
					existingText: 'Source',
					subtitle: lockedSubtitle
				},
				{
					i: 1,
					arabic: 'الثاني',
					wordByWordEnglish: ['second'],
					needsAi: true,
					lockedRange: null,
					existingText: '',
					subtitle: pendingSubtitle
				}
			]
		} satisfies AdvancedTrimVerseCandidate;

		const [batch] = buildAdvancedTrimBatches([candidate], 'gpt-5.4', 'medium', 0, Infinity);

		expect(batch.request.verses[0]).toEqual({
			verseKey: '1:1',
			hasFullVerseCoverage: true,
			translation: '0:Source 1:words',
			segments: [
				{
					i: 0,
					arabicStart: 0,
					arabicEnd: 0,
					arabic: 'الأول',
					wordByWordEnglish: ['first'],
					needsAi: false,
					lockedRange: [0, 0]
				},
				{
					i: 1,
					arabicStart: 1,
					arabicEnd: 1,
					arabic: 'الثاني',
					wordByWordEnglish: ['second'],
					needsAi: true,
					lockedRange: null
				}
			]
		});
	});

	it('removes returned translation unit indexes before applying AI text', () => {
		const subtitle = {
			startWordIndex: 0,
			endWordIndex: 1
		} as SubtitleClip;
		const candidate = {
			...createCandidate(0, 2),
			verseKey: '1:1',
			sourceTranslation: 'Source words',
			hasFullVerseCoverage: true,
			subtitles: [subtitle],
			segments: [
				{
					i: 0,
					arabic: 'النص',
					wordByWordEnglish: ['text'],
					needsAi: true,
					lockedRange: null,
					existingText: '',
					subtitle
				}
			]
		} satisfies AdvancedTrimVerseCandidate;
		const [batch] = buildAdvancedTrimBatches([candidate], 'gpt-5.4', 'none', 0, Infinity);

		const validation = validateAdvancedTrimBatchResult(batch, {
			verses: [{ verseKey: '1:1', segments: [{ i: 0, text: '0:Source 1:words' }] }]
		});

		expect(validation.validVerses[0].result.segments[0].text).toBe('Source words');
	});

	it.each(['Source words', 'Source invented'])(
		'accepts structurally valid text %s and marks content errors only when applied',
		(text) => {
			const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
			const translation = new VerseTranslation('Source words', 'to review');
			const project = projectWithTranslation(edition, translation);
			const subtitle = project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
			const candidate = {
				...createCandidate(0, 2),
				sourceTranslation: 'Source words',
				subtitles: [subtitle],
				segments: [
					{
						i: 0,
						arabic: 'النص',
						wordByWordEnglish: [],
						needsAi: true,
						lockedRange: null,
						existingText: 'Source words',
						subtitle
					}
				]
			} satisfies AdvancedTrimVerseCandidate;
			const [batch] = buildAdvancedTrimBatches([candidate], '', 'none', 0, Infinity);
			const before = translation.toJSON();
			const validation = validateAdvancedTrimBatchResult(batch, {
				verses: [{ verseKey: candidate.verseKey, segments: [{ i: 0, text }] }]
			});
			expect(validation.errors).toEqual([]);
			expect(translation.toJSON()).toEqual(before);
			const report = applyAdvancedTrimValidationSuccess(edition, validation.validVerses, project);
			expect(translation.status).toBe(text === 'Source words' ? 'ai trimmed' : 'ai error');
			expect(report.erroredSegments).toBe(text === 'Source words' ? 0 : 1);
			expect(getProjectSession(project).history.undo()).toBe(true);
			expect(translation.toJSON()).toEqual(before);
		}
	);
});
