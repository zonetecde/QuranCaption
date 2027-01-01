import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { deleteTimelineClips } from '$lib/editor/timeline/timelineEdits';
import {
	textPart,
	citationPart,
	quranPart,
	speechText,
	type SpeechPart
} from '$lib/core/speechParts';
import { Edition } from '$lib/classes/translations/Edition';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { AssetTrack, CustomTextTrack } from '$lib/classes/timeline/tracks';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { Quran, Verse, Word, Surah } from '$lib/classes/quran/Quran';
import { globalState } from '$lib/runes/globalState.svelte';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { sliceTimelineClip } from '$lib/editor/timeline/timelineClipSlices';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { buildManualWordByWordDraftWords } from '$lib/services/translations/WbwHelper';
import {
	splitSpeechContent,
	joinSpeechContent,
	splitTranscriptTextAtWordBoundary
} from '$lib/services/subtitles/transcript';

describe('SpeechTrack', () => {
	const ref = { surah: 1, verse: 1, startWord: null, endWord: null };
	const style = { startWordIndex: 0, endWordIndex: 0, bold: true, italic: false, underline: false };
	let project: Project;
	let track: SpeechTrack;
	beforeEach(() => {
		initializeClassRegistry();
		track = new SpeechTrack();
		project = new Project(
			new ProjectDetail('Lesson', 'Speaker', undefined, undefined, null, null, 'speech'),
			new ProjectContent(new Timeline([track, new AssetTrack(TrackType.Audio)]))
		);
		globalState.currentProject = project;
		vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => undefined);
		ProjectHistoryManager.resetForCurrentProject();
	});
	it.each([
		[100.003, 200.003, 100],
		[2100.003, 2250.002, 149.999]
	])(
		'keeps the duration of a speech cut starting at %s ms across reopening',
		async (start, at, duration) => {
			project.content.timeline.tracks.push(new AssetTrack(TrackType.Video), new CustomTextTrack());
			expect(track.addTranscript('un deux trois quatre', at + 500, start)).toBe(true);
			const left = track.clips[0];
			expect(await track.splitSubtitle(left.id, start + 99.999, { forceExactCursor: true })).toBe(
				false
			);
			expect(await track.splitSubtitle(left.id, at, { forceExactCursor: true })).toBe(true);
			const saved = getSpeechTrack(decodeProject(encodeProject(project))).clips[0];
			expect(saved.duration).toBe(duration);
			expect(left.duration).toBe(saved.duration);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(track.clips).toHaveLength(1);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(left.duration).toBe(duration);
		}
	);

	it('protects speech timings and linked audio under an edition lock', async () => {
		const timeline = project.content.timeline;
		const audio = timeline.getMediaTrack(TrackType.Audio);
		const sound = new AssetClip(0, 4000, 7);
		const clip = new SpeechClip(0, 2000, [textPart('a b c')]);
		clip.audioClipId = sound.id;
		track.clips.push(clip);
		audio.clips.push(sound);
		timeline.translations.en = { locked: true };
		expect(track.editTranscript(clip, 'changed')).toBe(false);
		expect(track.addTranscript('another', 3000, 2100)).toBe(false);
		expect(await track.splitSubtitle(clip.id, 1000, { forceExactCursor: true })).toBe(false);
		expect(deleteTimelineClips(project, [sound.id])).toBe(false);
		expect(audio.clips).toHaveLength(1);
		expect(track.clips).toHaveLength(1);
		timeline.translations.en.locked = false;
		expect(track.editTranscript(clip, 'changed')).toBe(true);
	});

	afterEach(() => {
		globalState.currentProject = null;
		vi.restoreAllMocks();
	});

	/** Crée un extrait calé à la seconde pour les tests de découpage.
	 * @param {number} start Début du segment en millisecondes.
	 * @param {SpeechPart[]} text Contenu structuré de trois mots.
	 * @returns {SpeechClip} Segment posé sur la piste.
	 */
	function segment(
		start = 0,
		text: SpeechPart[] = [textPart('word'), citationPart('quoted phrase')]
	): SpeechClip {
		const clip = new SpeechClip(start, start + 2999, text, {}, true, 0.9, {
			source: 'api',
			timeFrom: start / 1000,
			timeTo: start / 1000 + 3,
			words: ['word', 'quoted', 'phrase'].map((word, i) => ({ word, start: i, end: i + 1 }))
		});
		track.clips.push(clip);
		return track.clips.at(-1) as SpeechClip;
	}

	it('preserves independent speech links and word data through a shared resize and atomic commands', () => {
		const a = segment(),
			b = segment(3000),
			c = segment(6000);
		const words = JSON.stringify(b.alignmentMetadata);
		project.content.projectTranslation.addedTranslationEditions = ['fr', 'en'].map(
			(id) => new Edition(id, id, id, id, 'ltr', '', '', '', '')
		);
		for (const clip of [a, b, c])
			for (const id of ['fr', 'en'])
				clip.translations[id] = project.content.projectTranslation.createTranslationForText(
					clip.parts
				);
		track.applyVisualMerge([a, b], 'arabic');
		track.applyVisualMerge([b, c], 'fr');
		expect(JSON.stringify(b.alignmentMetadata)).toBe(words);
		expect(track.resizeBoundary(b, 'start', 3100, 'drag')).toBe(true);
		expect(track.getVisualMergeGroupForClipId(b.id, 'fr')?.startTime).toBe(3100);
		expect(a.endTime).toBe(3099);
		expect(track.getVisualMergeGroupForClipId(b.id)?.endTime).toBe(5999);
		project.content.timeline.translations.en = { locked: true };
		expect(track.applyVisualMerge([a, b], '*')).toBe(false);
		expect(track.linked(0, 'fr')).toBe(false);
		project.content.timeline.translations.en.locked = false;
		expect(track.applyVisualMerge([a, b], '*')).toBe(true);
		expect(track.linked(0, 'en')).toBe(true);
		expect(track.splitVisualMergeBetween(a, b, '*')).toBe(true);
		expect(track.linked(0, 'en')).toBe(false);
		expect(track.linked(1, 'fr')).toBe(true);
		expect(track.linked(0, 'arabic')).toBe(false);
	});

	it('keeps the translation of the surviving quotation through deletion, undo and redo', () => {
		const first = citationPart('one'),
			second = citationPart('two');
		const clip = segment(0, [first, second]);
		const tr = project.content.projectTranslation.createTranslationForText(clip.parts);
		tr.textPart(first.id).text = 'un';
		tr.textPart(second.id).text = 'deux';
		clip.translations.fr = tr;
		project.content.timeline.translations.fr = { locked: true };
		expect(
			track.editTranscript(
				clip,
				clip.parts.filter((part) => part.id !== first.id)
			)
		).toBe(false);
		expect(tr.textPart(first.id).text).toBe('un');
		project.content.timeline.translations.fr.locked = false;
		const { history } = getProjectSession(project);
		expect(
			track.editTranscript(
				clip,
				clip.parts.filter((part) => part.id !== first.id)
			)
		).toBe(true);
		expect(tr.parts[first.id]).toBeUndefined();
		expect(tr.textPart(second.id).text).toBe('deux');
		expect(history.undo()).toBe(true);
		expect(tr.textPart(first.id).text).toBe('un');
		expect(history.redo()).toBe(true);
		expect(tr.parts[first.id]).toBeUndefined();
		expect(tr.textPart(second.id).text).toBe('deux');
	});

	it('never pairs a surviving duplicate verse with the removed occurrence', () => {
		const first = quranPart(ref),
			second = quranPart(ref);
		const clip = segment(0, [first, second]);
		const tr = project.content.projectTranslation.createTranslationForText(clip.parts);
		tr.quranPart(second.id).selection = {
			manualText: 'second',
			isBruteForce: true,
			startUnitIndex: 2,
			endUnitIndex: 4
		};
		clip.translations.fr = tr;
		track.editTranscript(
			clip,
			clip.parts.filter((p) => p.id !== first.id)
		);
		expect(tr.quranPart(second.id).selection!.manualText).toBe('second');
		const third = quranPart(ref);
		track.editTranscript(clip, [third, ...clip.parts]);
		expect(tr.quranPart(third.id).selection).toBeUndefined();
		expect(tr.quranPart(second.id).selection!.manualText).toBe('second');
		const saved = getSpeechTrack(Project.fromJSON<Project>(project.toJSON()))
			.clips[0] as SpeechClip;
		expect(saved.parts).toEqual(clip.parts);
		expect(saved.translations.fr.quranPart(second.id).selection).toEqual(
			tr.quranPart(second.id).selection
		);
	});

	it('keeps literal text, numeric quotations and Quran references distinct on disk', () => {
		const source = [
			textPart('{{10:30}}'),
			citationPart('10:30'),
			quranPart({ ...ref, surah: 10, verse: 30 })
		];
		const clip = segment(0, source);
		const restored = SpeechClip.fromJSON<SpeechClip>(clip.toJSON());
		expect(restored.parts).toEqual(clip.parts);
		expect(restored.parts.filter((p) => p.type !== 'text' || p.text).map((p) => p.type)).toEqual([
			'text',
			'citation',
			'quran'
		]);
		expect(restored.toJSON()).not.toHaveProperty('text');
	});

	it('retains independently styled translations when moving identical text and citation occurrences', () => {
		const first = textPart('word'),
			second = textPart('word'),
			quote = citationPart('word'),
			other = citationPart('word');
		quote.inlineStyleRuns = [style];
		const clip = segment(0, [first, quote, second, other]);
		for (const name of ['en', 'fr']) {
			const tr = project.content.projectTranslation.createTranslationForText(clip.parts);
			tr.textPart(first.id).text = '1';
			tr.textPart(second.id).text = '2';
			tr.textPart(quote.id).text = name;
			tr.textPart(other.id).text = 'other';
			tr.parts[quote.id].inlineStyleRuns = [style];
			tr.parts[quote.id].wbwRanges = [{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 }];
			clip.translations[name] = tr;
		}
		const updated = [second, other, { ...first, text: 'modified' }, citationPart('word'), quote];
		expect(track.editTranscript(clip, updated)).toBe(true);
		expect(clip.parts.find((p) => p.id === quote.id)?.inlineStyleRuns).toEqual([style]);
		for (const [name, tr] of Object.entries(clip.translations)) {
			expect(tr.parts).toMatchObject({
				[first.id]: { text: '1' },
				[second.id]: { text: '2' },
				[quote.id]: { text: name },
				[other.id]: { text: 'other' }
			});
			expect(tr.parts[quote.id].inlineStyleRuns).toEqual([style]);
			expect(tr.parts[quote.id].wbwRanges).toHaveLength(1);
		}
		expect(track.editTranscript(clip, [{ ...quote, type: 'text' }])).toBe(true);
		expect(clip.translations.fr.parts).toMatchObject({ [quote.id]: { text: 'fr' } });
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(clip.translations.fr.textPart(other.id).text).toBe('other');
	});

	it('leaves a pause between transcript halves when splitting inside it', async () => {
		const clip = segment(1000);
		clip.alignmentMetadata!.words[1].end = 1.5;
		expect(await track.splitSubtitle(clip.id, 2850)).toBe(true);
		const right = track.clips[1] as SpeechClip;
		expect([clip.endTime, right.startTime]).toEqual([2500, 3000]);
		expect(right.alignmentMetadata!.words[0].start).toBe(0);
	});

	it('preserves manual pauses on both sides of a speech split and merge', async () => {
		const clip = segment();
		clip.alignmentMetadata!.source = 'manual';
		clip.wbwTimestampsManuallyEdited = true;
		clip.wordLinks = [1, 2];
		clip.alignmentMetadata!.words[0].start = 0.5;
		clip.alignmentMetadata!.words[1].end = 1.5;
		clip.alignmentMetadata!.words[2].end = 2.5;
		const words = JSON.parse(JSON.stringify(clip.alignmentMetadata!.words));
		expect(await track.splitSubtitle(clip.id, 2000)).toBe(true);
		const right = track.clips[1] as SpeechClip;
		expect(clip.alignmentMetadata!.words).toEqual(words.slice(0, 2));
		expect(right.alignmentMetadata!.words[0]).toMatchObject({ start: 0.25, end: 0.75 });
		expect(clip.wordLinks).toEqual([1]);
		expect(right.wordLinks).toEqual([]);
		expect(track.mergeSubtitlesPermanently([clip, right])).toBe(true);
		expect((track.clips[0] as SpeechClip).wordLinks).toEqual([1]);
		expect((track.clips[0] as SpeechClip).alignmentMetadata!.words).toEqual(words);
	});

	it('refuses a cut that would lose the final word of a whole verse before punctuation', async () => {
		const verse = new Verse(
			1,
			['بسم', 'الله', 'الرحمن', 'الرحيم'].map((w) => new Word(w, '', ''))
		);
		vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
		vi.spyOn(Quran, 'getVerse').mockResolvedValue(verse);
		expect(track.addTranscript([quranPart(ref), textPart('.')], 4000)).toBe(true);
		const clip = track.clips[0] as SpeechClip;
		const draft = await buildManualWordByWordDraftWords(clip);
		expect(draft).toHaveLength(4);
		clip.alignmentMetadata = {
			source: 'manual',
			timeFrom: 0,
			timeTo: 4,
			words: draft.map((word, i) => ({ ...word, start: i, end: i + 1 }))
		};
		expect(await track.splitSubtitle(clip.id, 2000)).toBe(false);
		expect(track.clips).toEqual([clip]);
		expect(clip.text).toBe('1:1.');
		const halves = await splitTranscriptTextAtWordBoundary([quranPart(ref), quranPart(ref)], 6, 8);
		expect(halves?.map(speechText)).toEqual(['1:1 1:1:1-2', '1:1:3-4']);
	});

	it('retains the manual translation filter on both fragments, merge, redo and reopen', async () => {
		project.content.timeline.tracks.push(new CustomTextTrack(), new AssetTrack(TrackType.Video));
		const catalog = project.content.projectTranslation;
		catalog.addedTranslationEditions = [
			new Edition('fr', 'fr', 'Test', 'French', 'ltr', '', '', '', '')
		];
		const clip = segment();
		const tr = catalog.createTranslationForText(clip.parts);
		tr.textPart(clip.parts[1].id).text = 'deux mots';
		tr.manuallyEdited = true;
		clip.translations.fr = tr;
		expect(await track.splitSubtitle(clip.id, 2000)).toBe(true);
		const right = track.clips[1] as SpeechClip;
		expect([clip, right].map((c) => c.translations.fr.manuallyEdited)).toEqual([true, true]);
		clip.translations.fr.manuallyEdited = false;
		expect(track.mergeSubtitlesPermanently([clip, right])).toBe(true);
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(history.redo()).toBe(true);
		const reopened = decodeProject(JSON.parse(JSON.stringify(encodeProject(project))));
		const merged = getSpeechTrack(reopened).clips[0] as SpeechClip;
		expect(merged.translations.fr.manuallyEdited).toBe(true);
	});

	it('updates translation progress when a reviewed segment is split and restored', async () => {
		const catalog = project.content.projectTranslation;
		const fr = new Edition('fr', 'fr', 'Test', 'French', 'ltr', '', '', '', '');
		catalog.addedTranslationEditions = [fr];
		const clip = segment(0, [citationPart('one two three')]);
		const tr = catalog.createTranslationForText(clip.parts);
		clip.translations.fr = tr;
		tr.textPart(clip.parts[1].id).text = 'un deux trois';
		tr.updateStatus('reviewed', fr, project);
		expect(project.detail.translations.fr.percentage).toBe(100);
		expect(await track.splitSubtitle(clip.id, 1000)).toBe(true);
		expect(project.detail.translations.fr.percentage).toBe(0);
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(project.detail.translations.fr.percentage).toBe(100);
		expect(history.redo()).toBe(true);
		expect(project.detail.translations.fr.percentage).toBe(0);
	});

	it.each(['remove', 'split'])(
		'recounts a restored review after an independent %s',
		async (action) => {
			project.content.timeline.tracks.push(new AssetTrack(TrackType.Video), new CustomTextTrack());
			const fr = new Edition('fr', 'fr', 'Test', 'French', 'ltr', 'project-language', '', '', '');
			project.content.projectTranslation.addedTranslationEditions.push(fr);
			track.addTranscript('Hello', 3000, 1000);
			if (action === 'remove') track.addTranscript('World', 5000, 3000);
			for (const clip of track.clips as SpeechClip[]) {
				const tr = clip.getTranslation('fr');
				tr.textPart(clip.parts[0].id).text = 'Bonjour';
				tr.updateStatus('reviewed', fr, project);
			}
			const first = track.clips[0] as SpeechClip;
			const { history } = getProjectSession(project);
			const session = {};
			history.track('edit transcript', () => track.editTranscript(first, 'Good morning'), {
				session
			});
			if (action === 'remove') track.removeClip(track.clips[1].id);
			else
				expect(
					await track.splitSubtitle(first.id, 2000, { forceExactCursor: true, duplicateText: true })
				).toBe(true);
			expect(project.detail.translations.fr.percentage).toBe(0);
			history.cancelSession(session);
			expect(first.text).toBe('Hello');
			expect(first.getTranslation('fr').status).toBe('reviewed');
			const expected = action === 'remove' ? 100 : 50;
			expect(project.detail.translations.fr.percentage).toBe(expected);
			expect(decodeProject(encodeProject(project)).detail.translations.fr.percentage).toBe(
				expected
			);
			expect(history.undo()).toBe(true);
			expect(project.detail.translations.fr.percentage).toBe(0);
			expect(history.redo()).toBe(true);
			expect(project.detail.translations.fr.percentage).toBe(expected);
		}
	);

	it('recounts reviewed translations after transferring words without changing the clip count', async () => {
		const catalog = project.content.projectTranslation;
		const fr = new Edition('fr', 'fr', 'Test', 'French', 'ltr', '', '', '', '');
		catalog.addedTranslationEditions = [fr];
		const clips = [segment(0, [textPart('a b c')]), segment(3000, [textPart('d e f')])];
		for (const clip of clips) {
			const tr = catalog.createTranslationForText(clip.parts);
			clip.translations.fr = tr;
			tr.textPart(clip.parts[0].id).text = 'un deux trois';
			tr.updateStatus('reviewed', fr, project);
		}
		expect(project.detail.translations.fr.percentage).toBe(100);
		const move = track.createWordBoundaryResize(clips[0].id, 'end')!;
		expect(await move(4000)).toBe(true);
		expect(project.detail.translations.fr.percentage).toBe(0);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(project.detail.translations.fr.percentage).toBe(100);
	});

	it('updates translation progress on insertion, removal and permanent merge', () => {
		const catalog = project.content.projectTranslation;
		const fr = new Edition('fr', 'fr', 'Test', 'French', 'ltr', '', '', '', '');
		catalog.addedTranslationEditions = [fr];
		catalog.versesTranslations.fr = { '1:1': 'Translation' };
		expect(track.addTranscript([quranPart(ref)], 1000)).toBe(true);
		expect(project.detail.translations.fr.percentage).toBe(100);
		expect(track.addTranscript('still untranslated', 2000)).toBe(true);
		expect(project.detail.translations.fr.percentage).toBe(50);
		track.removeClip(track.clips[1].id);
		expect(project.detail.translations.fr.percentage).toBe(100);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(project.detail.translations.fr.percentage).toBe(50);
		expect(track.mergeSubtitlesPermanently(track.clips as SpeechClip[])).toBe(true);
		expect(project.detail.translations.fr.percentage).toBe(0);
	});

	it('rebases links on both sides of a linked audio cut', async () => {
		const clip = segment();
		clip.wordLinks = [1, 2];
		const left = (await sliceTimelineClip(project, clip, clip.id, 0, 1000)) as SpeechClip;
		const right = (await sliceTimelineClip(
			project,
			clip,
			clip.id + 1,
			1000,
			clip.endTime
		)) as SpeechClip;
		expect(left.wordLinks ?? []).toEqual([]);
		expect(right.wordLinks).toEqual([1]);
		expect(clip.wordLinks).toEqual([1, 2]);
	});

	it('splits inside citations and verse ranges without parsing words as references', async () => {
		expect(() => quranPart({ ...ref, startWord: 3, endWord: 6 })).toThrow(
			'Invalid Quran reference'
		);
		const verse = quranPart({ ...ref, verse: 7, startWord: 3, endWord: 6 });
		verse.inlineStyleRuns = [{ ...style, startWordIndex: 1, endWordIndex: 3 }];
		const halves = await splitTranscriptTextAtWordBoundary(
			[textPart('text'), verse, citationPart('quote here')],
			3,
			7
		);
		expect(halves?.map(speechText)).toEqual(['text 1:7:3-4', '1:7:5-6 quote here']);
		expect(halves?.[0][1].id).toBe(verse.id);
		expect(halves?.[1][0].id).not.toBe(verse.id);
		expect(halves![0][1].inlineStyleRuns).toEqual([
			{ ...style, startWordIndex: 1, endWordIndex: 1 }
		]);
		expect(halves![1][0].inlineStyleRuns).toEqual([{ ...style, endWordIndex: 1 }]);
		const split = splitSpeechContent(
			{ parts: [verse], translations: {}, verseNumberStyles: { fr: { [verse.id]: style } } },
			halves!
		);
		expect(split[1].verseNumberStyles.fr[halves![1][0].id]).toEqual(style);
		const joined = joinSpeechContent(split, true);
		const copied = joined.parts.filter((p) => p.type === 'quran');
		expect(copied.map((p) => joined.verseNumberStyles.fr[p.id])).toEqual([style, style]);
		const clip = segment();
		const quote = clip.parts[1];
		quote.inlineStyleRuns = [{ ...style, endWordIndex: 1 }];
		const tr = project.content.projectTranslation.createTranslationForText(clip.parts);
		tr.textPart(quote.id).text = 'deux mots';
		tr.parts[quote.id].inlineStyleRuns = [{ ...style, endWordIndex: 1 }];
		tr.parts[quote.id].wbwRanges = [{ arabicWordIndex: 1, startUnitIndex: 1, endUnitIndex: 1 }];
		clip.translations.fr = tr;
		project.projectEditorState.timeline.cursorPosition = 1999;
		expect(await track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition)).toBe(
			true
		);
		const right = track.clips[1] as SpeechClip;
		const fragment = right.parts.find((p) => p.type === 'citation')!;
		expect(globalState.getSpeechClips.map((c) => c.text)).toEqual(['word quoted', 'phrase']);
		expect(right.alignmentMetadata?.words[0]).toMatchObject({ start: 0, word: 'phrase' });
		expect(clip.alignmentMetadata?.words).toHaveLength(2);
		expect(fragment.inlineStyleRuns).toEqual([style]);
		expect(fragment.id).not.toBe(quote.id);
		const translated = right.translations.fr;
		expect(translated.textPart(fragment.id).text).toBe('mots');
		expect(translated.parts[fragment.id].inlineStyleRuns).toEqual([style]);
		expect(translated.parts[fragment.id].wbwRanges).toEqual([
			{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 }
		]);
		expect(track.mergeSubtitlesPermanently([clip, right])).toBe(true);
		const merged = (track.clips[0] as SpeechClip).translations.fr;
		expect(merged.parts).toMatchObject({
			[quote.id]: { text: 'deux' },
			[fragment.id]: { text: 'mots' }
		});
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(history.undo()).toBe(true);
		expect(clip.alignmentMetadata?.words).toHaveLength(3);
		expect(clip.translations.fr.textPart(quote.id).text).toBe('deux mots');
		expect(history.redo()).toBe(true);
		expect((track.clips[1] as SpeechClip).parts).toContainEqual(fragment);
	});

	it('moves a complete styled verse across the cut, keeping its ID, selection and override', async () => {
		const verse = quranPart({ ...ref, startWord: 1, endWord: 1 });
		const clip = segment(0, [textPart('start'), citationPart('quote'), verse]);
		const tr = project.content.projectTranslation.createTranslationForText(clip.parts);
		tr.quranPart(verse.id).selection = {
			startUnitIndex: 1,
			endUnitIndex: 2,
			isBruteForce: true,
			manualText: 'range'
		};
		tr.parts[verse.id].inlineStyleRuns = [style];
		clip.translations.fr = tr;
		project.projectEditorState.timeline.cursorPosition = 2000;
		expect(await track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition)).toBe(
			true
		);
		const right = track.clips[1] as SpeechClip;
		expect(clip.translations.fr.parts[verse.id]).toBeUndefined();
		expect(right.translations.fr.quranPart(verse.id).selection!.manualText).toBe('range');
		expect(track.mergeSubtitlesPermanently([clip, right])).toBe(true);
		const merged = (track.clips[0] as SpeechClip).translations.fr;
		expect(merged.quranPart(verse.id).selection).toEqual(tr.quranPart(verse.id).selection);
		expect(merged.parts[verse.id].inlineStyleRuns).toEqual([style]);
	});

	it('inserts a transcript in a real gap without changing either neighbour', () => {
		const first = segment(0);
		const second = segment(5000);
		expect(track.getTranscriptGap(3400)).toEqual({ start: 2999, end: 5000 });
		expect(track.getTranscriptGap(5500)).toBeNull();
		expect(track.addTranscript('New segment', 4500, 3500)).toBe(true);
		const inserted = track.clips[1];
		expect(track.clips).toEqual([first, inserted, second]);
		expect([inserted.startTime, inserted.endTime]).toEqual([3500, 4500]);
		expect(track.getCurrentClip(3200)).toBeNull();
		expect(track.getCurrentClip(4700)).toBeNull();
		expect(track.addTranscript('Overlaps', 4600, 4000)).toBe(false);
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(track.getCurrentClip(4000)).toBeNull();
		expect(history.redo()).toBe(true);
		expect(track.clips).toEqual([first, inserted, second]);
	});

	it('does not reuse another clip’s IDs on insert or paste', () => {
		const quote = citationPart('quoted phrase');
		quote.inlineStyleRuns = [style];
		const original = segment(0, [textPart('word'), quote]);
		project.projectEditorState.timeline.cursorPosition = 6000;
		expect(track.addTranscript(original.parts, globalState.getTimelineState.cursorPosition)).toBe(
			true
		);
		const pasted = track.clips[1] as SpeechClip;
		const ids = original.parts.map((part) => part.id);
		expect(pasted.parts.some((part) => ids.includes(part.id))).toBe(false);
		const retained = pasted.parts[0];
		expect(track.editTranscript(pasted, [retained, original.parts[1]])).toBe(true);
		expect(pasted.parts[0].id).toBe(retained.id);
		expect(pasted.parts[1].id).not.toBe(quote.id);
		pasted.parts[1].inlineStyleRuns![0].bold = false;
		expect(original.parts[1].inlineStyleRuns![0].bold).toBe(true);
	});

	it('creates new independent identities on explicit duplication and preserves them on redo', async () => {
		const clip = segment();
		const tr = project.content.projectTranslation.createTranslationForText(clip.parts);
		tr.textPart(clip.parts[1].id).text = 'custom';
		tr.manuallyEdited = true;
		clip.translations.fr = tr;
		project.projectEditorState.timeline.cursorPosition = 1500;
		expect(
			await track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition, {
				duplicateText: true
			})
		).toBe(true);
		const copied = track.clips[1] as SpeechClip;
		const ids = copied.parts.map((p) => p.id);
		expect(ids.some((id) => clip.parts.some((p) => p.id === id))).toBe(false);
		expect(copied.translations.fr.textPart(ids[1]).text).toBe('custom');
		expect(copied.translations.fr.manuallyEdited).toBe(true);
		const { history } = getProjectSession(project);
		history.undo();
		history.redo();
		expect((track.clips[1] as SpeechClip).parts.map((p) => p.id)).toEqual(ids);
	});
	it('preserves timing only for identical displayed words across citation and Quran conversions', () => {
		const verse = new Verse(1, [new Word('quoted', '', ''), new Word('phrase', '', '')]);
		vi.spyOn(Quran, 'getSurahs').mockReturnValue([{ id: 1, verses: [verse] } as Surah]);
		const clip = segment();
		clip.wbwTimestampsManuallyEdited = true;
		const words = clip.alignmentMetadata?.words;
		for (const text of [
			[textPart('word quoted phrase')],
			[textPart('word'), quranPart(ref)],
			[textPart('word'), quranPart({ ...ref, startWord: 1, endWord: 1 }), citationPart('phrase')]
		]) {
			expect(track.editTranscript(clip, text)).toBe(true);
			expect(clip.alignmentMetadata?.words).toEqual(words);
			expect(clip.wbwTimestampsManuallyEdited).toBe(true);
		}
		expect(
			track.editTranscript(clip, [
				textPart('word'),
				quranPart({ ...ref, startWord: 1, endWord: 1 }),
				citationPart('different')
			])
		).toBe(true);
		expect(clip.alignmentMetadata?.words).toEqual([]);
		expect(clip.wbwTimestampsManuallyEdited).toBe(false);
	});

	it('keeps translation links when a verse becomes the same spoken text', () => {
		const verse = new Verse(
			1,
			['بسم', 'الله', 'الرحمن'].map((w) => new Word(w, '', ''))
		);
		vi.spyOn(Quran, 'getSurahs').mockReturnValue([{ id: 1, verses: [verse] } as Surah]);
		const part = quranPart({ ...ref, startWord: 1, endWord: 3 });
		const clip = segment(0, [part]);
		const catalog = project.content.projectTranslation;
		catalog.versesTranslations.fr = { '1:1': 'au nom de Dieu' };
		const tr = catalog.createTranslationForText(clip.parts);
		clip.translations.fr = tr;
		const links = [{ arabicWordIndex: 1, startUnitIndex: 3, endUnitIndex: 3 }];
		tr.parts[part.id].wbwRanges = links;
		const text = { ...textPart('بسم الله الرحمن'), id: part.id };
		expect(track.editTranscript(clip, [text])).toBe(true);
		expect(tr.textPart(part.id)).toMatchObject({ text: 'au nom de Dieu', wbwRanges: links });
		expect(track.editTranscript(clip, [part])).toBe(true);
		expect(tr.quranPart(part.id).wbwRanges).toEqual(links);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(track.editTranscript(clip, [{ ...text, text: 'بسم الرحمن' }])).toBe(true);
		expect(tr.textPart(part.id).wbwRanges).toBeUndefined();
	});

	it('retains the voice metadata of the surviving repeat without swapping measures on reorder', () => {
		const first = citationPart('word'),
			second = citationPart('word'),
			tail = textPart('phrase');
		const clip = segment(0, [first, second, tail]);
		clip.alignmentMetadata!.words[1] = {
			word: 'word',
			start: 1,
			end: 2,
			confidence: 0.8,
			spokenDuration: 0.7
		};
		clip.wbwTimestampsManuallyEdited = true;
		expect(track.editTranscript(clip, [second, tail])).toBe(true);
		expect(clip.alignmentMetadata!.words).toEqual([
			{ word: 'word', start: 1, end: 2, confidence: 0.8, spokenDuration: 0.7 },
			{ word: 'phrase', start: 2, end: 2.999 }
		]);
		expect(clip.wbwTimestampsManuallyEdited).toBe(true);
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(clip.alignmentMetadata!.words[1].confidence).toBe(0.8);
		expect(track.editTranscript(clip, [second, first, tail])).toBe(true);
		expect(clip.alignmentMetadata!.words).toEqual([]);
	});

	it('keeps links only between surviving neighbours when a citation is removed', () => {
		const first = textPart('word'),
			middle = citationPart('quoted'),
			last = textPart('phrase');
		const clip = segment(0, [first, middle, last]);
		clip.wordLinks = [1, 2];
		expect(track.editTranscript(clip, [first, last])).toBe(true);
		expect(clip.wordLinks ?? []).toEqual([]);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(clip.wordLinks).toEqual([1, 2]);
		expect(track.editTranscript(clip, [middle, last])).toBe(true);
		expect(clip.wordLinks).toEqual([1]);
		expect(track.editTranscript(clip, [textPart('new content')])).toBe(true);
		expect(clip.wordLinks ?? []).toEqual([]);
	});

	it('rebases a shortened Quran quotation with its manual speech timings and links', () => {
		const part = quranPart({ ...ref, startWord: 1, endWord: 3 });
		part.inlineStyleRuns = [{ ...style, startWordIndex: 1, endWordIndex: 2 }];
		const clip = segment(0, [part]);
		clip.alignmentMetadata!.source = 'manual';
		clip.wordLinks = [2];
		clip.wbwTimestampsManuallyEdited = true;
		const tr = project.content.projectTranslation.createTranslationForText(clip.parts);
		clip.translations.fr = tr;
		tr.parts[part.id].wbwRanges = [{ arabicWordIndex: 1, startUnitIndex: 2, endUnitIndex: 2 }];
		expect(
			track.editTranscript(clip, [{ ...part, reference: { ...part.reference, startWord: 2 } }])
		).toBe(true);
		expect(clip.parts.find((p) => p.id === part.id)?.inlineStyleRuns).toEqual([
			{ ...style, endWordIndex: 1 }
		]);
		expect(tr.parts[part.id].wbwRanges).toEqual([
			{ arabicWordIndex: 0, startUnitIndex: 2, endUnitIndex: 2 }
		]);
		expect(clip.alignmentMetadata?.words[0].start).toBe(1);
		expect(clip.wordLinks).toEqual([1]);
		expect(clip.wbwTimestampsManuallyEdited).toBe(true);
	});

	it('audit - restoring the whole verse cannot leave a reviewed fragment', () => {
		const part = quranPart({ ...ref, startWord: 2, endWord: 3 });
		const catalog = project.content.projectTranslation;
		const fr = new Edition('fr', 'fr', 'Test', 'French', 'ltr', '', '', '', '');
		catalog.addedTranslationEditions = [fr];
		catalog.versesTranslations.fr = { '1:1': 'one two three four' };
		expect(track.addTranscript([part], 3000)).toBe(true);
		const clip = track.clips[0] as SpeechClip;
		const tr = clip.translations.fr;
		Object.assign(tr.getOrCreateQuranSegment(part.id, 3), { startUnitIndex: 1, endUnitIndex: 2 });
		tr.updateStatus('reviewed', fr, project);
		const full = { ...part, reference: ref };
		expect(track.editTranscript(clip, [full])).toBe(true);
		const text = catalog.resolveSpeechQuranText('fr', tr, full);
		expect(text).toBe('one two three four');
		expect(tr.status).toBe('to review');
		expect(project.detail.translations.fr.percentage).toBe(0);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(catalog.resolveSpeechQuranText('fr', tr, part)).toBe('two three');
		expect(tr.status).toBe('reviewed');
	});

	it('audit - shortening the speech in the band flags the retained translation', async () => {
		const { buildTranscriptBandWords, createTranscriptBandSelection } = await import(
			'$lib/services/speech/TranscriptBandService'
		);
		const part = textPart('one two three four');
		const catalog = project.content.projectTranslation;
		const fr = new Edition('fr', 'fr', 'Test', 'French', 'ltr', '', '', '', '');
		catalog.addedTranslationEditions = [fr];
		expect(track.addTranscript([part], 3000)).toBe(true);
		const clip = track.clips[0] as SpeechClip;
		const tr = clip.translations.fr;
		tr.textPart(part.id).text = 'un deux trois quatre';
		tr.updateStatus('reviewed', fr, project);
		const words = await buildTranscriptBandWords([clip]);
		const selection = createTranscriptBandSelection(words, 1, 2, clip.id);
		expect(track.editTranscript(clip, selection.parts)).toBe(true);
		expect(clip.text).toBe('two three');
		expect(tr.status).toBe('to review');
		expect(tr.textPart(part.id).text).toBe('un deux trois quatre');
		expect(project.detail.translations.fr.percentage).toBe(0);
	});

	it('keeps aligned manual and official translations on repeated and skipped Quran words from the band', async () => {
		project.content.timeline.tracks.push(new CustomTextTrack(), new AssetTrack(TrackType.Video));
		const { buildTranscriptBandWords, createTranscriptBandSelection } = await import(
			'$lib/services/speech/TranscriptBandService'
		);
		const part = quranPart({ ...ref, startWord: 1, endWord: 4 });
		const words = ['بسم', 'الله', 'الرحمن', 'الرحيم'];
		const clip = new SpeechClip(0, 4000, [part], {}, true, 0.9, {
			source: 'api',
			timeFrom: 0,
			timeTo: 4,
			words: words.map((word, i) => ({ word, start: i, end: i + 1 }))
		});
		track.clips.push(clip);
		const catalog = project.content.projectTranslation;
		for (const name of ['fr', 'en', 'de']) {
			catalog.addedTranslationEditions.push(
				new Edition(name, name, name, name, 'ltr', '', '', '', '')
			);
			catalog.versesTranslations[name] = { '1:1': 'prefix A B C D' };
			const tr = catalog.createTranslationForText(clip.parts);
			clip.translations[name] = tr;
			tr.status = 'reviewed';
			const selection = tr.getOrCreateQuranSegment(part.id, 4);
			selection.startUnitIndex = 1;
			if (name !== 'en') {
				tr.manuallyEdited = true;
				selection.isBruteForce = true;
				selection.manualText = 'Un Deux Trois Quatre';
			}
			tr.parts[part.id].inlineStyleRuns = [{ ...style, startWordIndex: 2, endWordIndex: 2 }];
			tr.parts[part.id].wbwRanges = (name === 'de' ? [0] : [0, 1, 2, 3]).map((i) => ({
				arabicWordIndex: i,
				startUnitIndex: i,
				endUnitIndex: i
			}));
		}
		const band = await buildTranscriptBandWords([clip]);
		const selected = [0, 0, 2, 3].map((i, globalIndex) => ({ ...band[i], globalIndex }));
		const edit = createTranscriptBandSelection(selected, 0, 3, clip.id);
		expect(track.editTranscript(clip, edit.parts)).toBe(true);
		const parts = clip.parts.filter((p) => p.type === 'quran');
		const { fr, en, de } = clip.translations;
		expect(parts.map((p) => catalog.resolveSpeechQuranText('fr', fr, p))).toEqual([
			'Un',
			'Un',
			'Trois Quatre'
		]);
		expect(parts.map((p) => catalog.resolveSpeechQuranText('en', en, p))).toEqual([
			'A',
			'A',
			'C D'
		]);
		expect(catalog.resolveSpeechQuranText('de', de, parts[0])).toBe('Un Deux Trois Quatre');
		expect(fr.parts[parts[2].id].inlineStyleRuns).toEqual([style]);
		expect(fr.parts[parts[2].id].wbwRanges).toEqual([
			{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 },
			{ arabicWordIndex: 1, startUnitIndex: 1, endUnitIndex: 1 }
		]);
		expect(fr.status).toBe('to review');
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(catalog.resolveSpeechQuranText('fr', fr, part)).toBe('Un Deux Trois Quatre');
		expect(fr.parts[part.id].wbwRanges).toHaveLength(4);
		expect(getProjectSession(project).history.redo()).toBe(true);
		const reopened = decodeProject(JSON.parse(JSON.stringify(encodeProject(project))));
		const saved = getSpeechTrack(reopened).clips[0] as SpeechClip;
		expect(saved.translations.fr.quranPart(parts[2].id).selection?.manualText).toBe('Trois Quatre');
	});

	it('ignores whitespace but reopens AI translations after a source correction', () => {
		const part = citationPart('one two');
		const catalog = project.content.projectTranslation;
		const fr = new Edition('fr', 'fr', 'Test', 'French', 'ltr', '', '', '', '');
		catalog.addedTranslationEditions = [fr];
		track.addTranscript([part], 3000);
		const clip = track.clips[0] as SpeechClip;
		const tr = clip.translations.fr;
		tr.textPart(part.id).text = 'un deux';
		const links = [{ arabicWordIndex: 1, startUnitIndex: 1, endUnitIndex: 1 }];
		tr.parts[part.id].wbwRanges = links;
		tr.updateStatus('ai translated', fr, project);
		track.editTranscript(clip, [{ ...part, text: 'one  two' }]);
		expect(tr.status).toBe('ai translated');
		expect(tr.parts[part.id].wbwRanges).toEqual(links);
		getProjectSession(project).history.track('correct source', () =>
			clip.setParts([{ ...part, text: 'two' }])
		);
		expect(tr.status).toBe('to review');
		expect(tr.textPart(part.id).text).toBe('un deux');
		expect(tr.parts[part.id].wbwRanges).toBeUndefined();
	});

	it('reopens every completed edition when a full speech verse becomes a word range', () => {
		const part = quranPart(ref);
		const catalog = project.content.projectTranslation;
		catalog.addedTranslationEditions = ['fr', 'en'].map(
			(id) => new Edition(id, id, id, id, 'ltr', '', '', '', '')
		);
		expect(track.addTranscript([part], 3000)).toBe(true);
		const clip = track.clips[0] as SpeechClip;
		clip.translations.en.status = 'reviewed';
		for (const edition of catalog.addedTranslationEditions) {
			catalog.versesTranslations[edition.name] = { '1:1': 'one two three four' };
			catalog.updateProjectPercentage(project, edition);
		}
		const partial = { ...part, reference: { ...ref, startWord: 2, endWord: 3 } };
		expect(track.editTranscript(clip, [partial])).toBe(true);
		for (const id of ['fr', 'en']) {
			expect(clip.translations[id].status).toBe('to review');
			expect(project.detail.translations[id].percentage).toBe(0);
		}
		const { history } = getProjectSession(project);
		history.undo();
		expect(clip.translations.fr.status).toBe('completed by default');
		expect(clip.translations.en.status).toBe('reviewed');
		expect(project.detail.translations.fr.percentage).toBe(100);
		history.redo();
		expect(clip.translations.fr.status).toBe('to review');
	});

	it('preserves a manual override on range edits and drops it when replacing the verse', () => {
		const part = quranPart(ref);
		const clip = segment(0, [part]);
		const tr = project.content.projectTranslation.createTranslationForText(clip.parts);
		clip.translations.fr = tr;
		const settings = tr.getOrCreateQuranSegment(part.id, 4);
		Object.assign(settings, { manualText: 'custom', isBruteForce: true });
		expect(
			track.editTranscript(clip, [{ ...part, reference: { ...ref, startWord: 1, endWord: 2 } }])
		).toBe(true);
		expect(tr.quranPart(part.id).selection).toEqual(settings);
		expect(track.editTranscript(clip, [{ ...part, reference: { ...ref, verse: 2 } }])).toBe(true);
		expect(tr.quranPart(part.id).selection).toBeUndefined();
		getProjectSession(project).history.undo();
		expect(tr.quranPart(part.id).selection!.manualText).toBe('custom');
	});

	it('uses local links to divide an official edition and keeps unaligned choices for review', async () => {
		const part = quranPart({ ...ref, startWord: 1, endWord: 3 });
		const clip = segment(0, [part]);
		const catalog = project.content.projectTranslation;
		for (const name of ['en', 'fr']) {
			const tr = catalog.createTranslationForText(clip.parts);
			clip.translations[name] = tr;
			catalog.versesTranslations[name] = { '1:1': 'one two three four' };
			tr.parts[part.id].inlineStyleRuns = [{ ...style, startWordIndex: 2, endWordIndex: 2 }];
			if (name === 'fr')
				tr.parts[part.id].wbwRanges = [{ arabicWordIndex: 1, startUnitIndex: 2, endUnitIndex: 3 }];
		}
		project.projectEditorState.timeline.cursorPosition = 1000;
		expect(await track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition)).toBe(
			true
		);
		for (const [index, target] of globalState.getSpeechClips.entries()) {
			const fragment = target.parts.find((p) => p.type === 'quran')!;
			const fr = target.translations.fr;
			const en = target.translations.en;
			expect(catalog.resolveSpeechQuranText('fr', fr, fragment)).toBe(
				index ? 'three four' : 'one two'
			);
			expect(fr.parts[fragment.id].inlineStyleRuns).toEqual(index ? [style] : []);
			expect(catalog.resolveSpeechQuranText('en', en, fragment)).toBe('one two three four');
			expect(en.parts[fragment.id].inlineStyleRuns![0].startWordIndex).toBe(2);
			expect(en.status).toBe('to translate');
		}
	});

	it('abandons pending splits when a user edit or session switch wins the race', async () => {
		const clip = segment();
		project.projectEditorState.timeline.cursorPosition = 2000;
		const split = track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition);
		expect(track.editTranscript(clip, [textPart('new text')])).toBe(true);
		expect(await split).toBe(false);
		expect(globalState.getSpeechClips.map((c) => c.text)).toEqual(['new text']);
		const second = segment(3000);
		project.projectEditorState.timeline.cursorPosition = 4000;
		const later = track.splitSubtitle(second.id, globalState.getTimelineState.cursorPosition);
		globalState.currentProject = new Project(new ProjectDetail('Recitation', 'reader'));
		expect(await later).toBe(false);
		expect(track.clips).toHaveLength(2);
		expect(track.addTranscript('background edit', 8000)).toBe(true);
		expect(globalState.currentProject.content.timeline.tracks).toHaveLength(0);
		expect(track.clips).toHaveLength(3);
	});

	it('distinguishes visual grouping from destructive merging and reverts both independently', () => {
		const first = segment();
		const next = segment(3000);
		expect(track.applyVisualMerge([first, next], 'arabic')).toBe(true);
		expect(track.getVisualMergeGroupForClipId(next.id)?.clips).toHaveLength(2);
		expect(track.mergeSubtitlesPermanently([first, next])).toBe(true);
		expect(track.clips).toHaveLength(1);
		const merged = track.clips[0] as SpeechClip;
		expect(merged.alignmentMetadata?.words[3].start).toBe(3);
		expect(merged.text).toBe('word quoted phrase word quoted phrase');
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(track.getVisualMergeGroupForClipId(next.id)?.clips).toHaveLength(2);
		expect(history.undo()).toBe(true);
		expect(track.getVisualMergeGroupForClipId(next.id)).toBeNull();
	});

	it.each([0, 1])('keeps manual pauses when transferring speech from side %i', async (side) => {
		const clips = [segment(), segment(3000)];
		const donor = clips[side];
		const target = clips[1 - side];
		donor.alignmentMetadata!.source = 'manual';
		donor.wbwTimestampsManuallyEdited = true;
		for (const word of donor.alignmentMetadata!.words) word.start += 0.25;
		const move = track.createWordBoundaryResize(clips[0].id, 'end')!;
		expect(await move(side ? 4000 : 2000)).toBe(true);
		expect(target.alignmentMetadata!.words[side ? 3 : 0].start).toBe(side ? 3.25 : 0.25);
		expect(target.alignmentMetadata!.source).toBe('manual');
		expect(target.wbwTimestampsManuallyEdited).toBe(true);
		expect(await move(2999)).toBe(true);
		expect(target.alignmentMetadata!.source).toBe('api');
		expect(target.wbwTimestampsManuallyEdited).toBe(false);
	});

	it('moves complete timed words across a boundary and restores the original split', async () => {
		const first = segment();
		const second = segment(3000);
		const move = track.createWordBoundaryResize(first.id, 'end')!;
		expect(await move(3999)).toBe(true);
		expect(first.text).toBe('word quoted phrase word');
		expect(second.text).toBe('quoted phrase');
		expect(first.alignmentMetadata?.words[3].start).toBe(3);
		expect(first.endTime).toBe(4000);
		expect(second.startTime).toBe(first.endTime);
		expect(await move(2999)).toBe(true);
		expect(second.text).toBe('word quoted phrase');
		expect(second.alignmentMetadata?.words[0].start).toBe(0);
	});

	it('does not reapply a previous word transfer over an independent manual correction', async () => {
		const first = segment();
		const second = segment(3000);
		const move = track.createWordBoundaryResize(first.id, 'end')!;
		expect(await move(3999)).toBe(true);
		expect(track.editTranscript(second, [textPart('manual change')])).toBe(true);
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
		const text = [
			textPart('First'),
			quranPart({ ...ref, startWord: 1, endWord: 2 }),
			textPart('then'),
			quranPart({ ...ref, startWord: 3, endWord: 4 })
		];
		const clip = new SpeechClip(0, 2000, text, catalog.createTranslationsForSubtitleText(text));
		track.clips = [clip];
		const { history } = getProjectSession(project);
		const fetchVerse = vi
			.spyOn(catalog, 'downloadVerseTranslation')
			.mockResolvedValue('In the name of Allah');
		const pending = catalog.prepareSpeechReferences(project, [edition]);
		history.track('edit translation', () => {
			clip.translations.lang.textPart(text[0].id).text = 'Edit';
		});
		await pending;
		expect(fetchVerse).toHaveBeenCalledTimes(1);
		expect(catalog.versesTranslations.lang['1:1']).toBe('In the name of Allah');
		expect(clip.translations.lang.textPart(text[0].id).text ?? '').toContain('Edit');
		expect(history.undo()).toBe(true);
		expect(clip.translations.lang.textPart(text[0].id).text ?? '').not.toContain('Edit');
		expect(catalog.versesTranslations.lang['1:1']).toBe('In the name of Allah');
		delete catalog.versesTranslations.lang;
		const old = catalog.prepareSpeechReferences(project, [edition]);
		catalog.addedTranslationEditions = [];
		await old;
		expect(catalog.versesTranslations.lang).toBeUndefined();
		catalog.addedTranslationEditions = [edition];
		const translation = clip.translations.lang;
		translation.getOrCreateQuranSegment(text[1].id, 0).isBruteForce = true;
		translation.getOrCreateQuranSegment(text[3].id, 0).isBruteForce = true;
		fetchVerse.mockClear();
		await catalog.prepareSpeechReferences(project, [edition]);
		expect(fetchVerse).not.toHaveBeenCalled();
	});
});
