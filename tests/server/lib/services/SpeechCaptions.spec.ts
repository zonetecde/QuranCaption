import { VideoStylePresetSerializer } from '$lib/classes/videoStyles/VideoStylePresetSerializer';
import { VideoStyleSchemaService } from '$lib/classes/videoStyles/VideoStyleSchemaService';
import {
	applyStylePresetToProject,
	getPresetTranslationTargets
} from '$lib/services/StylePresetApplicationService';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Edition, Project, ProjectContent, ProjectDetail, Timeline, TrackType } from '$lib/classes';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';
import { AssetTrack, CustomTextTrack } from '$lib/classes/Track.svelte';
import { SpeechClip } from '$lib/classes/SpeechClip.svelte';
import { SpeechTrack } from '$lib/classes/tracks/SpeechTrack.svelte';
import { VerseTranslation } from '$lib/classes/Translation.svelte';
import { Verse, Word } from '$lib/classes/Quran';
import { VideoStyle } from '$lib/classes/VideoStyle.svelte';
import { decodeProject, encodeProject } from '$lib/editor/projectFile';
import { nativeCaptions } from '$lib/render/nativeCaptions';
import * as references from '$lib/services/TranscriptReferenceService';
import QPC from '$lib/services/FontProvider';
import { globalState } from '$lib/runes/main.svelte';

beforeEach(() => {
	initializeClassRegistry();
	vi.stubGlobal(
		'fetch',
		async (path: string) => new Response(readFileSync('static/' + path, 'utf8'))
	);
	vi.spyOn(references, 'getCachedTranscriptVerse').mockReturnValue(
		new Verse(
			1,
			['بسم', 'الله', 'الرحمن', 'الرحيم'].map((word) => new Word(word, '', ''))
		)
	);
	vi.spyOn(QPC, 'getQuranVerseGlyphWords').mockReturnValue(['ﭑ', 'ﭒ']);
	vi.spyOn(QPC, 'getFontNameForVerse').mockReturnValue('QPC2_p001');
});
afterEach(() => {
	globalState.currentProject = null;
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it('composes a mixed speech paragraph and a trimmed translation identically after reopening', async () => {
	const track = new SpeechTrack();
	const project = new Project(
		new ProjectDetail('Lesson', 'Speaker', undefined, undefined, undefined, null, null, 'speech'),
		new ProjectContent(
			new Timeline([
				new AssetTrack(TrackType.Audio),
				new AssetTrack(TrackType.Video),
				track,
				new CustomTextTrack()
			])
		)
	);
	const edition = new Edition('en', 'English', 'Author', 'English', 'ltr', '', '', '', '');
	const tr = new VerseTranslation('Begin {{quoted}} {{1:1:1-2}} end', 'reviewed');
	tr.isStructuredTranslation = true;
	tr.quranSegments['quran-1'] = {
		reference: '1:1:1-2',
		startUnitIndex: 1,
		endUnitIndex: 2,
		isBruteForce: false,
		manualText: ''
	};
	const clip = new SpeechClip(0, 5000, 'Intro {{dit}} {{1:1:1-2}} fin', { English: tr }, true, 1, {
		source: 'api',
		timeFrom: 0,
		timeTo: 5,
		words: [0, 1, 2, 3, 4].map((start) => ({ start, end: start + 1 }))
	});
	track.clips = [clip];
	const translations = project.content.projectTranslation;
	translations.addedTranslationEditions = [edition];
	translations.versesTranslations.English = { '1:1': 'first second third fourth' };
	const video = await VideoStyle.getDefaultVideoStyle([edition], 'speech');
	project.content.videoStyle = video;
	video.getStylesOfTarget('arabic').setStyle('enable-wbw-highlight', true);
	video.getStylesOfTarget('arabic').setStyle('text-orientation', 'ltr');
	video.getStylesOfTarget('arabic-citation').setStyleForClips([clip.id], 'text-color', '#452dee');
	video.getStylesOfTarget('English-citation').setStyle('font-size', 66);
	video.getStylesOfTarget('English-quran').setStyle('show-verse-number', false);
	expect(
		video.getStylesOfTarget('global').getEffectiveValue('reciter-name-vertical-position')
	).toBe(-425);
	expect(video.getStylesOfTarget('global').getEffectiveValue('background-overlay-mode')).toBe(
		'fade-up'
	);
	video.getStylesOfTarget('global').setStyle('show-reciter-name', true);
	const [preview] = nativeCaptions(project, 30, [0, 1000]);
	const [mp4] = nativeCaptions(decodeProject(encodeProject(project)), 30);
	expect(mp4.rows).toEqual(preview.rows);
	const source = preview.rows.find((r) => r.id === 'arabic')!;
	expect(source.styles['text-direction']).toBe(false);
	expect(source.times).toEqual([0, 1, 2, 3, 4].map((i) => [i * 1000, (i + 1) * 1000]));
	expect(source.runs.find((r) => r.text === 'ﭒ')).toMatchObject({ font: 'QPC2_p001', words: [3] });
	const quote = source.runs.find((r) => r.text === 'dit')!;
	expect(source.styles[quote.part + 'text-color']).toBe('#452dee');
	const translated = preview.rows.find((r) => r.id === 'English')!;
	expect(translated.runs.map((r) => r.text).join('')).toBe('Begin quoted second third end');
	expect(
		translated.styles[translated.runs.find((r) => r.text === 'quoted')!.part + 'font-size']
	).toBe(66);
	expect(preview.rows.some((row) => row.runs.some((run) => run.text.includes('Speaker')))).toBe(
		true
	);
});

it('keeps reference selectors specific to speech', async () => {
	const video = await VideoStyle.getDefaultVideoStyle([], 'speech');
	const state = new Project(
		new ProjectDetail('T', 'S', undefined, undefined, undefined, null, null, 'speech'),
		new ProjectContent(new Timeline([new SpeechTrack()]))
	).projectEditorState.stylesEditor;
	state.currentSelection = 'arabic';
	state.currentSelectionArabic = 'arabic-quran';
	expect(video.getStylesOfTarget(state.getCurrentSelection()).findStyle('font-family')?.value).toBe(
		'QPC2'
	);
	expect((await VideoStyle.getDefaultVideoStyle()).doesTargetStyleExist('arabic-citation')).toBe(
		false
	);
});

it('merges source clips and preserves the times of every word in the salawat symbol', async () => {
	const track = new SpeechTrack();
	const project = new Project(
		new ProjectDetail('Lesson', 'Speaker', undefined, undefined, undefined, null, null, 'speech'),
		new ProjectContent(
			new Timeline([
				new AssetTrack(TrackType.Audio),
				new AssetTrack(TrackType.Video),
				track,
				new CustomTextTrack()
			])
		)
	);
	const clip = new SpeechClip(0, 4000, 'صلى الله عليه وسلم', {}, true, 1, {
		source: 'api',
		timeFrom: 0,
		timeTo: 4,
		words: [0, 1, 2, 3].map((start) => ({ start, end: start + 1 }))
	});
	const next = new SpeechClip(4000, 5000, '{{dit}}', {}, true, 1, {
		source: 'api',
		timeFrom: 4,
		timeTo: 5,
		words: [{ start: 0, end: 1 }]
	});
	clip.setVisualMerge('a', 'arabic');
	next.setVisualMerge('a', 'arabic');
	track.clips = [clip, next];
	const video = await VideoStyle.getDefaultVideoStyle([], 'speech');
	project.content.videoStyle = video;
	video.getStylesOfTarget('arabic').setStyle('enable-wbw-highlight', true);
	video.getStylesOfTarget('arabic').setStyle('salawat-as-symbol', true);
	const source = nativeCaptions(project, 30)[0].rows.find((r) => r.id === 'arabic')!;
	expect(source.runs.find((r) => r.text === 'ﷺ')?.words).toEqual([0, 1, 2, 3]);
	expect(source.runs.find((r) => r.text === 'dit')?.words).toEqual([4]);
	expect(source.ranges).toEqual([[0, 5000]]);
	expect(clip.text).toBe('صلى الله عليه وسلم');
});

it('assigns the three preset categories to a different edition without inheriting overrides', async () => {
	const edition = new Edition('en', 'English', 'Author', 'English', 'ltr', '', '', '', '');
	const target = new Edition('fr', 'Français', 'Auteur', 'Français', 'ltr', '', '', '', '');
	const source = await VideoStyle.getDefaultVideoStyle([edition], 'speech');
	const destination = new ProjectContent(new Timeline([new SpeechTrack(), new CustomTextTrack()]));
	destination.videoStyle = await VideoStyle.getDefaultVideoStyle([target], 'speech');
	destination.projectTranslation.addedTranslationEditions = [target];
	const quote = source.getStylesOfTarget('English-citation');
	quote.setStyle('text-color', '#c01a92');
	quote.setStyleForClips([1], 'text-color', '#000000');
	source.getStylesOfTarget('English-quran').setStyle('font-size', 64);
	const data = VideoStylePresetSerializer.serialize(source, new Set());
	expect(getPresetTranslationTargets(data)).toEqual(['English']);
	applyStylePresetToProject({
		data,
		projectContent: destination,
		translationAssignments: { Français: 'English' },
		schema: await VideoStyleSchemaService.load(false)
	});
	expect(
		destination.videoStyle.getStylesOfTarget('Français-citation').getEffectiveValue('text-color', 1)
	).toBe('#c01a92');
	expect(
		destination.videoStyle.getStylesOfTarget('Français-quran').getEffectiveValue('font-size')
	).toBe(64);
});
