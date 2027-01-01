import { reserve, release, retained } from '$lib/editor/session/taskLocks';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
	applyAdvancedTrimValidationSuccess,
	buildAdvancedTrimVerseCandidates,
	buildAdvancedTrimBatches,
	type AdvancedTrimValidationSuccess,
	type AdvancedTrimVerseCandidate,
	validateAdvancedTrimBatchResult
} from '$lib/services/ai/AdvancedAITrimming';
import { exportSplits, fetchCommunitySplits } from '$lib/services/translations/communitySplits';
import { lookupTrims, linkPublishedTrims, reportTrim } from '$lib/services/ai/trimCache';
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
		partialRecitation: false,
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
	it('keeps 49 complete verses when one of 50 has a coverage gap, without editing the project', () => {
		const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
		const candidates = Array.from({ length: 50 }, (_, index) => {
			const candidate = createCandidate(index, 3);
			candidate.sourceTranslation = 'one two three';
			candidate.subtitles = [0, 1].map(
				(i) =>
					new SubtitleClip(i * 1000, (i + 1) * 1000, 1, index + 1, i, i, 'نص', [], false, i === 1, {
						[edition.name]: new VerseTranslation(candidate.sourceTranslation, 'to review')
					})
			);
			candidate.segments = candidate.subtitles.map((subtitle, i) => ({
				i,
				subtitle,
				arabic: subtitle.text,
				wordByWordEnglish: [],
				needsAi: true,
				lockedRange: null,
				existingText: candidate.sourceTranslation
			}));
			return candidate;
		});
		const [batch] = buildAdvancedTrimBatches(candidates, '', 'none', 0, Infinity, 500);
		const verses = candidates.map(({ verseKey }, i) => ({
			verseKey,
			segments: [
				{ i: 0, text: i === 9 ? 'one' : 'one two' },
				{ i: 1, text: 'three' }
			]
		}));
		const issue = vi.fn();
		const check = validateAdvancedTrimBatchResult(batch, { verses }, edition, issue);
		expect(check.validVerses).toHaveLength(49);
		expect(check.validVerses.some((v) => v.candidate.index === 9)).toBe(false);
		expect(issue).toHaveBeenCalledWith('trim_gap');
		for (const v of candidates)
			for (const clip of v.subtitles)
				expect(clip.translations[edition.name]).toMatchObject({
					text: 'one two three',
					status: 'to review'
				});
		verses[9].segments[0].text = 'one two three';
		expect(
			validateAdvancedTrimBatchResult(batch, { verses }, edition, issue).validVerses
		).toHaveLength(49);
		expect(issue).toHaveBeenCalledWith('trim_duplicate_range');
		expect(
			validateAdvancedTrimBatchResult(
				batch,
				{ verses: [...verses.slice(0, 9), ...verses.slice(10)] },
				edition,
				issue
			).validVerses
		).toHaveLength(49);
		expect(issue).toHaveBeenCalledWith('trim_missing_verse');
	});

	it.each([
		['sheets—revealing', 'sheets— revealing', true],
		['sheets— revealing', 'sheets—revealing', true],
		['sheets—revealing', 'sheets revealing', false],
		['sheets—revealing', 'sheets— hiding', false]
	] as const)('checks %s against %s and restores source spacing', (source, text, accepted) => {
		const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
		const translation = new VerseTranslation(source, 'to review');
		const project = projectWithTranslation(edition, translation);
		const subtitle = project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
		const candidate = createCandidate(0, 2);
		candidate.sourceTranslation = source;
		candidate.subtitles = [subtitle];
		candidate.segments = [
			{
				i: 0,
				subtitle,
				arabic: subtitle.text,
				wordByWordEnglish: [],
				needsAi: true,
				lockedRange: null,
				existingText: source
			}
		];
		const [batch] = buildAdvancedTrimBatches([candidate], '', 'none', 0, Infinity);
		const result = { verses: [{ verseKey: candidate.verseKey, segments: [{ i: 0, text }] }] };
		const check = validateAdvancedTrimBatchResult(batch, result, edition, vi.fn());
		expect(check.validVerses).toHaveLength(accepted ? 1 : 0);
		if (accepted) {
			applyAdvancedTrimValidationSuccess(edition, check.validVerses, project);
			expect(translation).toMatchObject({ text: source, status: 'ai trimmed' });
		}
	});

	it('links only exact server results, persists the reference and reports no project content', async () => {
		const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
		const source = 'one—two three';
		const project = projectWithTranslation(edition, new VerseTranslation(source, 'to review'));
		const track = project.content.timeline.getRecitationTrack();
		const a = track.clips[0] as SubtitleClip;
		a.isLastWordsOfVerse = false;
		const b = new SubtitleClip(1000, 2000, 1, 1, 2, 3, 'نص', [], false, true, {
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
		const id = 'a'.repeat(64);
		const signal = new AbortController().signal;
		const fetch = vi.fn(async (_url: string, _opts: RequestInit) =>
			Response.json([
				{
					id,
					updated: 123,
					reported: [0],
					ranges: [
						[0, 1],
						[2, 2]
					]
				}
			])
		);
		vi.stubGlobal('localStorage', { getItem: () => 'test' });
		vi.stubGlobal('fetch', fetch);
		try {
			const hit = (await lookupTrims(edition, [{ verses: [candidate] }], signal, true)).get(0)!;
			expect(hit.publication?.[0]?.reported).toBe(true);
			const fresh: AdvancedTrimValidationSuccess = { candidate, result: hit.result };
			fresh.result.segments[0].text = 'one— two';
			const other: AdvancedTrimValidationSuccess = {
				candidate,
				result: {
					verseKey: '1:1',
					segments: [
						{ i: 0, text: 'one' },
						{ i: 1, text: 'two three' }
					]
				}
			};
			await linkPublishedTrims(edition, [fresh], signal);
			await linkPublishedTrims(edition, [other], signal);
			expect(fresh.publication).toBeDefined();
			expect(other.publication).toBeUndefined();
			applyAdvancedTrimValidationSuccess(edition, [fresh], project);
			const t = b.translations[edition.name] as VerseTranslation;
			expect(t.status).toBe('ai trimmed');
			expect(t.publication).toMatchObject({ id, segment: 1, reported: false });
			expect(t.toJSON()).toMatchObject({ publication: { id, segment: 1 } });
			expect(VerseTranslation.fromJSON(t.toJSON())).toMatchObject({
				publication: { id, segment: 1 }
			});
			await reportTrim(t.publication!);
			expect(JSON.parse(String(fetch.mock.calls.at(-1)![1].body))).toEqual({
				id,
				updated: 123,
				segment: 1
			});
			t.selectRange(source, 0, 1);
			expect(t.publication).toBeUndefined();
		} finally {
			vi.unstubAllGlobals();
		}
	});
	it('rebinds only surviving local clips and ignores collisions with another project', () => {
		const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
		const project = projectWithTranslation(
			edition,
			new VerseTranslation('First words', 'reviewed')
		);
		const track = project.content.timeline.getRecitationTrack();
		const original = track.clips[0] as SubtitleClip;
		const fresh = new VerseTranslation('Updated text', 'reviewed');
		const replacement = new SubtitleClip(0, 1000, 1, 1, 0, 1, 'النص', [], false, true, {
			edition: fresh
		});
		const foreign = projectWithTranslation(edition, new VerseTranslation('Elsewhere', 'reviewed'));
		const [local] = buildAiBoldCandidates(project, edition, true);
		const [outside] = buildAiBoldCandidates(foreign, edition, true);
		const missing = {
			...local,
			subtitle: new SubtitleClip(1200, 1800, 1, 2, 0, 1, 'النص', [], false, true)
		};
		replacement.id = original.id;
		getProjectSession(foreign).history.ignore(() => (outside.subtitle.id = original.id));
		getProjectSession(project).history.ignore(() => (track.clips = [replacement]));
		const lock = { project, editions: [edition.name], blocked: () => {} };
		expect(reserve(lock)).toBe(true);
		try {
			const results = [local, missing, outside].map((candidate) => ({
				candidate,
				boldWordIndexes: [0]
			}));
			expect(applyAiBoldValidationSuccess(project, edition, results).appliedSegments).toBe(1);
			expect(fresh.inlineStyleRuns).toHaveLength(1);
			expect(original.translations.edition.inlineStyleRuns).toEqual([]);
		} finally {
			release(lock);
		}
	});

	it('isolates editions, blocks conflicting writes and releases each project independently', () => {
		const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
		const text = new VerseTranslation('Source words', 'to review');
		const project = projectWithTranslation(edition, text);
		const other = projectWithTranslation(edition, new VerseTranslation('Other', 'to review'));
		const clip = project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
		const { history } = getProjectSession(project);
		const a = { project, editions: [edition.name], blocked: () => {} };
		const b = { ...a, editions: ['fr'] };
		const c = { ...a, project: other };
		const [candidate] = buildAiBoldCandidates(project, edition, true);
		history.track('intermediate change', () => text.setTextAndClearInlineStyles('Edited words'));
		try {
			expect(reserve(a)).toBe(true);
			expect(reserve(b)).toBe(true);
			expect(reserve(c)).toBe(true);
			expect(reserve({ ...a })).toBe(false);
			expect(reserve({ project, blocked: a.blocked })).toBe(false);
			expect(history.undo()).toBe(false);
			expect(() => {
				clip.startTime = 500;
			}).toThrow();
			expect(() => {
				clip.translations[edition.name].text = 'Changed';
			}).toThrow();
			history.track('rename', () => (project.detail.name = 'New name'));
			expect(history.undo()).toBe(true);
			expect(history.redo()).toBe(true);
			expect(
				applyAiBoldValidationSuccess(project, edition, [{ candidate, boldWordIndexes: [0] }])
					.appliedSegments
			).toBe(1);
			expect(project.detail.name).toBe('New name');
			release(a);
			expect(retained(project.detail.id)).toBe(project);
			expect(history.undo()).toBe(true);
			release(b);
			expect(retained(project.detail.id)).toBeUndefined();
			expect(retained(other.detail.id)).toBe(other);
		} finally {
			release(a);
			release(b);
			release(c);
		}
	});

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
		[2, 'four', 'ai error'],
		[2, 'three', 'community']
	] as const)('checks Arabic overlap at %i against "%s" for status %s', (start, text, status) => {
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
					fromCommunity: status === 'community',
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
		if (status === 'community') expect(b.translations[edition.name].isStatusComplete()).toBe(true);
	});
	it('recalculates batch translation indexes from the explicit source translation', () => {
		const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
		const translation = new VerseTranslation('Source words', 'to review');
		const project = projectWithTranslation(edition, translation);
		const subtitle = project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
		const candidate = {
			...createCandidate(0, 2),
			verseKey: '1:1',
			sourceTranslation: 'Source words',
			partialRecitation: true,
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
			result: { verseKey: '1:1', segments: [{ i: 0, text: 'words' }] }
		} satisfies AdvancedTrimValidationSuccess;

		applyAdvancedTrimValidationSuccess(edition, [validVerse], project);

		expect(translation).toMatchObject({ text: 'words', startWordIndex: 1, endWordIndex: 1 });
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
			partialRecitation: true,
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
			hasFullVerseCoverage: false,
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
			partialRecitation: true,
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

		expect(validation.validVerses[0].result.segments[0]).toMatchObject({
			text: 'Source words',
			start: 0
		});
		for (const [source, trimmed, expected, start] of [
			['Hi, Hi,', '1:Hi,', 'Hi,', 1],
			['同同字', '1:同 2:字', '同字', 1],
			['one two three', '1:one 2:two', 'one two', undefined],
			['at 10:30', '10:30', '10:30', undefined]
		] as const) {
			candidate.sourceTranslation = source;
			const answer = validateAdvancedTrimBatchResult(batch, {
				verses: [{ verseKey: '1:1', segments: [{ i: 0, trimmed }] }]
			});
			const segment = answer.validVerses[0].result.segments[0];
			expect(segment.text).toBe(expected);
			expect(segment.start).toBe(start);
		}
	});

	it.each(['Source words', 'Source invented', 'words Source', 'Source words!', 'Source word'])(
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
			expect(translation.text).toBe('Source words');
			expect(translation.status).toBe(text === 'Source words' ? 'ai trimmed' : 'ai error');
			expect(report.erroredSegments).toBe(text === 'Source words' ? 0 : 1);
			expect(getProjectSession(project).history.undo()).toBe(true);
			expect(translation.toJSON()).toEqual(before);
		}
	);
});

it.each(['indexed', 'plain', 'context'])(
	'review audit - respects %s segment identity',
	(scenario) => {
		const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
		const source = scenario !== 'context' ? 'one two two' : 'one two two three';
		const a = new VerseTranslation(source, 'reviewed');
		const b = new VerseTranslation(source, 'to review');
		a.selectRange(source, 0, 1);
		a.isBruteForce = scenario === 'context';
		a.manuallyEdited = true;
		const project = projectWithTranslation(edition, a);
		const track = project.content.timeline.getRecitationTrack();
		const first = track.clips[0] as SubtitleClip;
		first.isLastWordsOfVerse = false;
		const second = new SubtitleClip(1000, 2000, 1, 1, 2, 3, 'ثلاثة أربعة', [], false, true, {
			[edition.name]: b
		});
		track.clips.push(second);
		const subs = [first, second];
		const candidate: AdvancedTrimVerseCandidate = {
			...createCandidate(0, source.split(' ').length),
			sourceTranslation: source,
			subtitles: subs,
			segments: subs.map((subtitle, i) => ({
				i,
				arabic: subtitle.text,
				wordByWordEnglish: [],
				needsAi: i === 1,
				lockedRange: i === 0 && !a.isBruteForce ? [0, 1] : null,
				existingText: subtitle.translations[edition.name].text,
				subtitle
			}))
		};
		const [batch] = buildAdvancedTrimBatches([candidate], '', 'none', 0, Infinity);
		const validation = validateAdvancedTrimBatchResult(batch, {
			verses: [
				{
					verseKey: '1:1',
					segments: [
						{
							i: 1,
							text:
								scenario === 'context' ? '2:two 3:three' : scenario === 'plain' ? 'two' : '2:two'
						}
					]
				}
			]
		});
		expect(validation.validVerses).toHaveLength(1);
		const before = a.toJSON();
		applyAdvancedTrimValidationSuccess(edition, validation.validVerses, project);
		if (scenario === 'context') expect(a.toJSON()).toEqual(before);
		else expect(b.startWordIndex).toBe(2);
	}
);

it('review audit - does not demand text from outside a partial recitation', () => {
	const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
	const source = 'one two three four';
	const tr = new VerseTranslation(source, 'to review');
	const project = projectWithTranslation(edition, tr);
	const subtitle = project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
	subtitle.startWordIndex = 1;
	subtitle.endWordIndex = 2;
	subtitle.isLastWordsOfVerse = false;
	const candidate: AdvancedTrimVerseCandidate = {
		...createCandidate(0, 4),
		sourceTranslation: source,
		subtitles: [subtitle],
		segments: [
			{
				i: 0,
				arabic: subtitle.text,
				wordByWordEnglish: [],
				needsAi: true,
				lockedRange: null,
				existingText: tr.text,
				subtitle
			}
		]
	};
	const [batch] = buildAdvancedTrimBatches([candidate], '', 'none', 0, Infinity);
	const validation = validateAdvancedTrimBatchResult(batch, {
		verses: [{ verseKey: '1:1', segments: [{ i: 0, text: 'two three' }] }]
	});
	expect(validation.validVerses).toHaveLength(1);
	const result = applyAdvancedTrimValidationSuccess(edition, validation.validVerses, project);
	expect(result.erroredSegments).toBe(0);
});

it('reuses one segment across cuts, then lets the AI replace the entire incomplete split', async () => {
	const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
	const source = 'one two three';
	const left = new VerseTranslation(source, 'to review');
	const right = new VerseTranslation(source, 'to review');
	const project = projectWithTranslation(edition, left);
	project.content.projectTranslation.addedTranslationEditions.push(edition);
	project.content.projectTranslation.versesTranslations[edition.name] = { '1:1': source };
	const track = project.content.timeline.getRecitationTrack();
	(track.clips[0] as SubtitleClip).isLastWordsOfVerse = false;
	track.clips.push(
		new SubtitleClip(1000, 2000, 1, 1, 2, 3, 'نص', [], false, true, { [edition.name]: right })
	);
	vi.spyOn(project.content.videoStyle, 'doesTargetStyleExist').mockReturnValue(true);
	const fetch = vi.fn().mockResolvedValueOnce(Response.json([[{ range: [0, 1] }, null]]));
	vi.stubGlobal('localStorage', { getItem: () => 'auth' });
	vi.stubGlobal('fetch', fetch);
	try {
		expect(await fetchCommunitySplits(project, edition)).toBe(1);
		expect(left).toMatchObject({ text: 'one two', status: 'community' });
		expect(right.status).toBe('to review');
		const [candidate] = buildAdvancedTrimVerseCandidates(edition, false, project);
		const [batch] = buildAdvancedTrimBatches([candidate], '', 'none', 0, Infinity);
		expect(batch.request.verses[0].segments.map((s) => [s.needsAi, s.lockedRange])).toEqual([
			[true, null],
			[true, null]
		]);
		const result = validateAdvancedTrimBatchResult(
			batch,
			{
				verses: [
					{
						verseKey: '1:1',
						segments: [
							{ i: 0, text: 'one' },
							{ i: 1, text: 'two three' }
						]
					}
				]
			},
			edition
		);
		expect(
			applyAdvancedTrimValidationSuccess(edition, result.validVerses, project).appliedSegments
		).toBe(2);
		expect(left).toMatchObject({ text: 'one', status: 'ai trimmed' });
		const all = [{ start: 0, end: 2000 }];
		expect(exportSplits(project, all)).toEqual([]);
		left.status = 'reviewed';
		left.manuallyEdited = true;
		expect(exportSplits(project, [{ start: 1000, end: 2000 }])).toEqual([]);
		expect(exportSplits(project, all)).toMatchObject([{ range: [0, 0], timing: [0, 1000] }]);
		project.content.layerFlags[edition.name] = { hidden: true };
		expect(exportSplits(project, all)).toEqual([]);
		delete project.content.layerFlags[edition.name];
		right.selectRange(source, 2, 2);
		expect(exportSplits(project, all)).toEqual([]);
		left.selectRange(source, 0, 1);
		left.isBruteForce = true;
		expect(exportSplits(project, all)).toEqual([]);
		left.isBruteForce = false;
		edition.personal = 'local';
		expect(exportSplits(project, all)).toEqual([]);
	} finally {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	}
});

it('skips completed community splits unless the user includes completed translations', () => {
	const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
	const project = projectWithTranslation(edition, new VerseTranslation('one two', 'community'));
	project.content.projectTranslation.versesTranslations[edition.name] = { '1:1': 'one two three' };
	const track = project.content.timeline.getRecitationTrack();
	(track.clips[0] as SubtitleClip).isLastWordsOfVerse = false;
	track.clips.push(
		new SubtitleClip(1000, 2000, 1, 1, 2, 3, 'نص', [], false, true, {
			[edition.name]: new VerseTranslation('three', 'community')
		})
	);
	expect(buildAdvancedTrimVerseCandidates(edition, false, project)).toHaveLength(0);
	expect(buildAdvancedTrimVerseCandidates(edition, true, project)).toHaveLength(1);
});

it('keeps repeated occurrences separate even when they share a verse key', () => {
	const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
	const source = 'one two three';
	const project = projectWithTranslation(edition, new VerseTranslation(source, 'to review'));
	project.content.projectTranslation.versesTranslations[edition.name] = { '1:1': source };
	const track = project.content.timeline.getRecitationTrack();
	track.clips.push(
		new SubtitleClip(1000, 2000, 1, 1, 1, 1, 'نص', [], false, false, {
			[edition.name]: new VerseTranslation(source, 'to review')
		})
	);
	const candidates = buildAdvancedTrimVerseCandidates(edition, false, project);
	expect(candidates.map((c) => c.partialRecitation)).toEqual([false, true]);
	expect(buildAdvancedTrimBatches(candidates, '', 'none', 0, Infinity)).toHaveLength(2);
	project.content.timeline.translations[edition.name] = { locked: true };
	expect(() =>
		applyAdvancedTrimValidationSuccess(
			edition,
			[
				{ candidate: candidates[0], result: { verseKey: '1:1', segments: [{ i: 0, text: 'one' }] } }
			],
			project
		)
	).toThrow(/Unlock track/);
	expect(candidates[0].subtitles[0].translations[edition.name].text).toBe(source);
});
