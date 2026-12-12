import { Edition } from '$lib/classes/Edition';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Project, ProjectContent, ProjectDetail, Timeline, TrackType } from '$lib/classes';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';
import { AssetTrack } from '$lib/classes/Track.svelte';
import { SpeechClip } from '$lib/classes/SpeechClip.svelte';
import { SpeechTrack } from '$lib/classes/tracks/SpeechTrack.svelte';
import { VerseTranslation } from '$lib/classes/Translation.svelte';
import { Quran, Verse, Word, Surah } from '$lib/classes/Quran';
import { globalState } from '$lib/runes/main.svelte';
import { getProjectSession } from '$lib/editor/projectSession';
import { getSpeechTrack } from '$lib/editor/speech';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
import { buildManualWordByWordDraftWords } from '$lib/services/WbwHelper';
import { splitTranscriptTextAtWordBoundary } from '$lib/services/subtitleEditing/transcript';

describe('SpeechTrack', () => {
	let project: Project;
	let track: SpeechTrack;
	beforeEach(() => {
		initializeClassRegistry();
		track = new SpeechTrack();
		project = new Project(
			new ProjectDetail('Lesson', 'Speaker', undefined, undefined, undefined, null, null, 'speech'),
			new ProjectContent(new Timeline([track, new AssetTrack(TrackType.Audio)]))
		);
		globalState.currentProject = project;
		vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => undefined);
		ProjectHistoryManager.resetForCurrentProject();
	});
	afterEach(() => {
		globalState.currentProject = null;
		vi.restoreAllMocks();
	});

	/** Crée un extrait calé à la seconde pour les tests de découpage.
	 * @param {number} start Début du segment en millisecondes.
	 * @param {string} text Contenu structuré de trois mots.
	 * @returns {SpeechClip} Segment posé sur la piste.
	 */
	function segment(start = 0, text = 'word {{quoted phrase}}'): SpeechClip {
		const clip = new SpeechClip(start, start + 2999, text, {}, true, 0.9, {
			source: 'api',
			timeFrom: start / 1000,
			timeTo: start / 1000 + 3,
			words: ['word', 'quoted', 'phrase'].map((word, i) => ({ word, start: i, end: i + 1 }))
		});
		track.clips.push(clip);
		return track.clips.at(-1) as SpeechClip;
	}

	it('edits free text without replacing translated quotes and partial verse selections', () => {
		const source = 'Intro {{cité}} et {{2:255:2-4}}';
		project.projectEditorState.timeline.cursorPosition = 3600;
		expect(track.addTranscript(source)).toBe(true);
		const clip = track.clips[0] as SpeechClip;
		const translation = new VerseTranslation('Start {{quoted}} and {{2:255:2-4}}', 'reviewed');
		translation.isStructuredTranslation = true;
		translation.quranSegments['quran-1'] = {
			reference: '2:255:2-4',
			startUnitIndex: 2,
			endUnitIndex: 5,
			isBruteForce: false,
			manualText: 'custom'
		};
		clip.translations.en = translation;
		const next = 'Autre ' + source + ' fin';
		expect(track.editTranscript(clip, next)).toBe(true);
		expect(clip.translations.en.text).toBe('Start {{quoted}} and {{2:255:2-4}}');
		expect((clip.translations.en as VerseTranslation).quranSegments['quran-1'].manualText).toBe(
			'custom'
		);
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(clip.text).toBe(source);
		expect(history.redo()).toBe(true);
		const restored = Project.fromJSON<Project>(project.toJSON());
		const saved = getSpeechTrack(restored).clips[0] as SpeechClip;
		expect(saved).toBeInstanceOf(SpeechClip);
		expect(saved.text).toBe(next);
		expect(saved.translations.en).toBeInstanceOf(VerseTranslation);
		expect(
			(saved.translations.en as VerseTranslation).quranSegments['quran-1'].startUnitIndex
		).toBe(2);
	});

	it('distinguishes repeated references when only the second has a custom translation', () => {
		const clip = segment(0, 'start {{2:255:3-3}} {{2:255:3-3}}');
		const en = new VerseTranslation('début {{2:255:3-3}} {{2:255:3-3}}', 'reviewed');
		en.isStructuredTranslation = true;
		en.quranSegments['quran-1'] = {
			reference: '2:255:3-3',
			startUnitIndex: 3,
			endUnitIndex: 4,
			isBruteForce: true,
			manualText: 'second only'
		};
		clip.translations.en = en;
		expect(track.editTranscript(clip, 'other ' + clip.text)).toBe(true);
		expect(en.quranSegments['quran-0']).toBeUndefined();
		expect(en.quranSegments['quran-1'].manualText).toBe('second only');
		expect(track.editTranscript(clip, '{{quote}} ' + clip.text)).toBe(true);
		expect(en.quranSegments['quran-1']).toBeUndefined();
		expect(en.quranSegments['quran-2'].manualText).toBe('second only');
	});

	it('splits inside citations and verse ranges without inventing a Quran verse for ordinary words', async () => {
		expect(
			await splitTranscriptTextAtWordBoundary('text {{2:255:3-6}} {{quote here}}', 3, 7)
		).toEqual(['text {{2:255:3-4}}', '{{2:255:5-6}} {{quote here}}']);
		const clip = segment();
		project.projectEditorState.timeline.cursorPosition = 1999;
		expect(await track.splitSubtitle(clip.id)).toBe(true);
		expect(globalState.getSpeechClips.map((c) => c.text)).toEqual([
			'word {{quoted}}',
			'{{phrase}}'
		]);
		const right = track.clips[1] as SpeechClip;
		expect(right.alignmentMetadata?.words[0].start).toBe(0);
		expect(right.alignmentMetadata?.words[0].word).toBe('phrase');
		expect(clip.alignmentMetadata?.words).toHaveLength(2);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(track.clips).toHaveLength(1);
		expect(clip.alignmentMetadata?.words).toHaveLength(3);
	});

	it('moves translated anchors and their styles to the correct side of the split', async () => {
		const clip = segment(0, 'start {{quote}} {{2:255:3-3}}');
		const en = new VerseTranslation('début {{citation}} {{2:255:3-3}}', 'reviewed');
		en.isStructuredTranslation = true;
		en.quranSegments['quran-1'] = {
			reference: '2:255:3-3',
			startUnitIndex: 3,
			endUnitIndex: 4,
			isBruteForce: true,
			manualText: 'range'
		};
		en.inlineStyleRuns = [
			{ startWordIndex: 2, endWordIndex: 2, bold: true, italic: false, underline: false }
		];
		clip.translations.en = en;
		project.projectEditorState.timeline.cursorPosition = 2000;
		expect(await track.splitSubtitle(clip.id)).toBe(true);
		const right = track.clips[1] as SpeechClip;
		expect(clip.translations.en.text).toBe('début {{citation}}');
		expect(right.translations.en.text).toBe('{{2:255:3-3}}');
		const translated = right.translations.en as VerseTranslation;
		expect(translated.quranSegments['quran-0'].manualText).toBe('range');
		expect(translated.inlineStyleRuns[0].startWordIndex).toBe(0);
		expect(track.mergeSubtitlesPermanently([clip, right])).toBe(true);
		const merged = (track.clips[0] as SpeechClip).translations.en as VerseTranslation;
		expect(merged.text).toBe(en.text);
		expect(merged.quranSegments['quran-1'].manualText).toBe('range');
		expect(merged.inlineStyleRuns[0].startWordIndex).toBe(2);
	});

	it('preserves timing only for identical displayed words across citation and Quran markers', () => {
		const verse = new Verse(1, [new Word('quoted', '', ''), new Word('phrase', '', '')]);
		vi.spyOn(Quran, 'getSurahs').mockReturnValue([{ id: 1, verses: [verse] } as Surah]);
		const clip = segment();
		clip.wbwTimestampsManuallyEdited = true;
		const words = clip.alignmentMetadata?.words;
		for (const text of ['word quoted phrase', 'word {{1:1}}', 'word {{1:1:1-1}} {{phrase}}']) {
			expect(track.editTranscript(clip, text)).toBe(true);
			expect(clip.alignmentMetadata?.words).toEqual(words);
			expect(clip.wbwTimestampsManuallyEdited).toBe(true);
		}
		expect(track.editTranscript(clip, 'word {{1:1:1-1}} {{different}}')).toBe(true);
		expect(clip.alignmentMetadata?.words).toEqual([]);
		expect(clip.wbwTimestampsManuallyEdited).toBe(false);
	});

	it('abandons pending splits when a user edit or session switch wins the race', async () => {
		const clip = segment();
		project.projectEditorState.timeline.cursorPosition = 2000;
		const split = track.splitSubtitle(clip.id);
		expect(track.editTranscript(clip, 'new text')).toBe(true);
		expect(await split).toBe(false);
		expect(globalState.getSpeechClips.map((c) => c.text)).toEqual(['new text']);
		const second = segment(3000);
		project.projectEditorState.timeline.cursorPosition = 4000;
		const later = track.splitSubtitle(second.id);
		globalState.currentProject = new Project(new ProjectDetail('Recitation', 'reader'));
		expect(await later).toBe(false);
		expect(track.clips).toHaveLength(2);
		expect(track.addTranscript('wrong project')).toBe(false);
	});

	it('distinguishes visual grouping from destructive merging and reverts both independently', () => {
		const first = segment();
		const next = segment(3000);
		expect(track.applyVisualMerge([first, next], 'both')).toBe(true);
		expect(track.getVisualMergeGroupForClipId(next.id)?.clips).toHaveLength(2);
		expect(track.mergeSubtitlesPermanently([first, next])).toBe(true);
		expect(track.clips).toHaveLength(1);
		const merged = track.clips[0] as SpeechClip;
		expect(merged.alignmentMetadata?.words[3].start).toBe(3);
		expect(merged.text).toBe('word {{quoted phrase}} word {{quoted phrase}}');
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(track.getVisualMergeGroupForClipId(next.id)?.clips).toHaveLength(2);
		expect(history.undo()).toBe(true);
		expect(track.getVisualMergeGroupForClipId(next.id)).toBeNull();
	});

	it('moves complete timed words across a boundary and restores the original split', async () => {
		const first = segment();
		const second = segment(3000);
		const move = track.createWordBoundaryResize(first.id, 'end')!;
		expect(await move(3999)).toBe(true);
		expect(first.text).toBe('word {{quoted phrase}} word');
		expect(second.text).toBe('{{quoted phrase}}');
		expect(first.alignmentMetadata?.words[3].start).toBe(3);
		expect(await move(2999)).toBe(true);
		expect(second.text).toBe('word {{quoted phrase}}');
		expect(second.alignmentMetadata?.words[0].start).toBe(0);
	});

	it('does not reapply a previous word transfer over an independent manual correction', async () => {
		const first = segment();
		const second = segment(3000);
		const move = track.createWordBoundaryResize(first.id, 'end')!;
		expect(await move(3999)).toBe(true);
		expect(track.editTranscript(second, 'manual change')).toBe(true);
		expect(await move(2999)).toBe(false);
		expect(second.text).toBe('manual change');
	});

	it('builds a manual timing draft using displayed words instead of markup', async () => {
		const clip = segment();
		const words = await buildManualWordByWordDraftWords(clip);
		expect(words.map((w) => w.word)).toEqual(['word', 'quoted', 'phrase']);
		expect(words[1].start).toBe(1);
	});

	it('prepares passages inserted after adding a language without changing manual text or user history', async () => {
		const catalog = project.content.projectTranslation;
		const source = new Edition('en', 'en', 'Author', 'English', 'ltr', 'test', '', '', '');
		const edition = new Edition(
			'lang',
			'lang',
			'English',
			'English',
			'ltr',
			'project-language',
			'',
			'',
			'',
			true,
			source
		);
		catalog.addedTranslationEditions = [edition];
		const text = 'First {{1:1:1-2}} then {{1:1:3-4}}';
		const clip = new SpeechClip(0, 2000, text, catalog.createTranslationsForSubtitleText(text));
		track.clips = [clip];
		const { history } = getProjectSession(project);
		const fetchVerse = vi
			.spyOn(catalog, 'downloadVerseTranslation')
			.mockResolvedValue('In the name of Allah');
		const pending = catalog.prepareSpeechReferences(project, [edition]);
		history.track('edit translation', () => {
			clip.translations.lang.text = 'Edit {{1:1:1-2}} {{1:1:3-4}}';
		});
		await pending;
		expect(fetchVerse).toHaveBeenCalledTimes(1);
		expect(catalog.versesTranslations.lang['1:1']).toBe('In the name of Allah');
		expect(clip.translations.lang.text).toContain('Edit');
		expect(history.undo()).toBe(true);
		expect(clip.translations.lang.text).not.toContain('Edit');
		expect(catalog.versesTranslations.lang['1:1']).toBe('In the name of Allah');
		delete catalog.versesTranslations.lang;
		const old = catalog.prepareSpeechReferences(project, [edition]);
		catalog.addedTranslationEditions = [];
		await old;
		expect(catalog.versesTranslations.lang).toBeUndefined();
		catalog.addedTranslationEditions = [edition];
		const translation = clip.translations.lang as VerseTranslation;
		translation.getOrCreateQuranSegment('quran-0', '1:1:1-2', 0).isBruteForce = true;
		translation.getOrCreateQuranSegment('quran-1', '1:1:3-4', 0).isBruteForce = true;
		fetchVerse.mockClear();
		await catalog.prepareSpeechReferences(project, [edition]);
		expect(fetchVerse).not.toHaveBeenCalled();
	});
});
