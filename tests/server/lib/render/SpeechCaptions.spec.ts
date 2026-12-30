import SpeakersManager from '$lib/classes/project/Speaker';
import { paintWords } from '$lib/editor/styles/wordStyles.svelte';
import { VideoStylePresetSerializer } from '$lib/classes/styles/VideoStylePresetSerializer';
import {
	applyStylePresetToProject,
	getPresetTranslationTargets
} from '$lib/services/styles/StylePresetApplicationService';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Edition } from '$lib/classes/translations/Edition';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { AssetTrack, CustomTextTrack } from '$lib/classes/timeline/tracks';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
import { Verse, Word } from '$lib/classes/quran/Quran';
import { VideoStyle } from '$lib/classes/styles';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import {
	getTranscriptReferenceRenderParts,
	translatedParts
} from '$lib/render/transcriptReferences';
import { textPart, citationPart, quranPart } from '$lib/core/speechParts';
import Exporter from '$lib/services/export/Exporter';
import ExportFileService from '$lib/services/export/ExportFileService';
import { speechReferences } from '$lib/render/speechCaptions';
import { nativeCaptions } from '$lib/render/nativeCaptions';
import * as references from '$lib/services/speech/TranscriptReferenceService';
import QPC from '$lib/services/styles/FontProvider';
import { globalState } from '$lib/runes/globalState.svelte';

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

// Chaque barre sépare deux sous-titres. Les signes attendus entourent les portions coraniques.
it.each([
	['single verse', 'A', '(A)'],
	['introduction', 'tA', 't(A)'],
	['conclusion', 'At', '(A)t'],
	['quotation surrounded by speech', 'tAt', 't(A)t'],
	['two verses', 'AB', '(AB)'],
	['new chapter', 'AC', '(AC)'],
	['repeated verse', 'AA', '(AA)'],
	['split verse', 'xy', '(xy)'],
	['two passages', 'tAtB', 't(A)t(B)'],
	['other citation', 'AcB', '(A)c(B)'],
	['whitespace', 'A B', '(A B)'],
	['punctuation', 'A،.B', '(A،.B)'],
	['punctuation between subtitles', 'A|,|B', '(A|,|B)'],
	['two subtitles', 'A|B', '(A|B)'],
	['split after silence', 'x|y', '(x|y)'],
	['repeated after silence', 'A|A', '(A|A)'],
	['repeated fragment', 'x|x|y', '(x|x|y)'],
	['overlapping quotation', 'x|A', '(x|A)'],
	['empty subtitle', 'A||B', '(A||B)'],
	['speech between subtitles', 'A|t|B', '(A)|t|(B)'],
	['speech before second verse', 'A|tB', '(A)|t(B)'],
	['speech after first verse', 'At|B', '(A)t|(B)'],
	['two transitions inside a subtitle', 'A|BtA|B', '(A|B)t(A|B)'],
	['long passage', 'tx|yB|ACt', 't(x|yB|AC)t'],
	['no Quran', 't|c', 't|c']
])('groups Speech brackets: %s', (_, input, expected) => {
	const clips = input.split('|').map(
		(line, i) =>
			new SpeechClip(
				i * 2000,
				i * 2000 + (input === 'A|B' ? 2000 : 1000),
				Array.from(line, (char) => {
					if (char === 't' || ' ،.,'.includes(char)) return textPart(char);
					if (char === 'c') return citationPart(char);
					return quranPart({
						surah: char === 'C' ? 2 : 1,
						verse: char === 'B' || char === 'C' ? 2 : 1,
						startWord: char === 'x' ? 1 : char === 'y' ? 3 : null,
						endWord: char === 'x' ? 2 : char === 'y' ? 4 : null
					});
				})
			)
	);
	const { continuations } = speechReferences(clips);
	const result = clips.map((clip, i) => {
		let index = 0;
		const line = input.split('|')[i];
		return clip.parts
			.map((part) => {
				if (part.type !== 'quran') {
					index += part.text.length;
					return part.text;
				}
				const open = continuations.has(part.id + ':start') ? '' : '(';
				const close = continuations.has(part.id + ':end') ? '' : ')';
				return open + line[index++] + close;
			})
			.join('');
	});
	expect(result.join('|')).toBe(expected);
});

it('groups 102:6 and 102:7 before, after and inside the export range and in skipped footage', () => {
	const six = quranPart({ surah: 102, verse: 6, startWord: 1, endWord: 2 });
	const seven = quranPart({ surah: 102, verse: 7, startWord: 1, endWord: 4 });
	const before = { start: 616940, end: 666580 };
	const after = { start: 690000, end: 700000 };
	for (const clips of [
		[new SpeechClip(678730, 682930, [six, textPart(' '), seven])],
		[new SpeechClip(678730, 680000, [six]), new SpeechClip(680500, 682930, [seven])]
	]) {
		for (const ranges of [[before], [after], [before, after], [{ start: 0, end: 700000 }], []]) {
			expect(speechReferences(clips, ranges).continuations).toEqual(
				new Set([six.id + ':end', seven.id + ':start'])
			);
		}
	}
});

it('keeps skipped verses separate from the quotation joined across the cut', () => {
	const ref = { surah: 102, verse: 6, startWord: null, endWord: null };
	const [a, b, c, d] = [5, 6, 7, 8].map((verse) => quranPart({ ...ref, verse }));
	const clips = [a, b, c, d].map((part, i) => new SpeechClip(i * 1000, (i + 1) * 1000, [part]));
	const { continuations } = speechReferences(clips, [
		{ start: 0, end: 1000 },
		{ start: 3000, end: 4000 }
	]);
	expect(continuations).toEqual(
		new Set([a.id + ':end', d.id + ':start', b.id + ':end', c.id + ':start'])
	);
});

it('uses the visible ends of each translation independently from Arabic and clip overrides', async () => {
	const content = await ProjectContent.getDefaultProjectContent('speech');
	const project = new Project(
		new ProjectDetail('Lesson', '', undefined, undefined, null, null, 'speech'),
		content
	);
	const edition = new Edition('fr', 'French', 'Test', 'French', 'ltr', '', '', '', '');
	content.projectTranslation.addedTranslationEditions = [edition];
	content.videoStyle = await VideoStyle.getDefaultVideoStyle([edition], 'speech');
	content.videoStyle.getStylesOfTarget('arabic-quran').setStyle('show-decorative-brackets', true);
	const clips = [5, 6, 7, 8].map((verse, i) => {
		const part = quranPart({ surah: 102, verse, startWord: null, endWord: null });
		const clip = new SpeechClip(i * 1000, (i + 1) * 1000, [part]);
		if (i > 0) {
			clip.translations.French = new SpeechTranslation(clip.parts, 'reviewed');
			content.projectTranslation.versesTranslations.French ??= {};
			content.projectTranslation.versesTranslations.French['102:' + verse] = 'Texte';
		}
		return clip;
	});
	content.timeline.getSubtitleTrack().clips = clips;
	content.videoStyle
		.getStylesOfTarget('French-quran')
		.setStyleForClips([clips[2].id], 'show-decorative-brackets', false);
	const scenes = nativeCaptions(project, 10, [0, 4000]);
	for (const [id, expected] of [
		['arabic', ['M', '', '', 'L']],
		['French', ['', 'LM', '', 'LM']]
	] as const) {
		expect(
			scenes.map(
				({ rows }) =>
					rows
						.find((row) => row.id === id)
						?.runs.filter((run) => run.font === 'QPC2BSML')
						.map((run) => run.text)
						.join('') ?? ''
			)
		).toEqual(expected);
	}
});

it('keeps Speech brackets on the text or number across preview, cuts and forced line breaks', async () => {
	const content = await ProjectContent.getDefaultProjectContent('speech');
	const project = new Project(
		new ProjectDetail('Talk', '', undefined, undefined, null, null, 'speech'),
		content
	);
	const styles = content.videoStyle.getStylesOfTarget('arabic-quran');
	styles.setStyle('show-decorative-brackets', true);
	styles.setStyle('font-family', 'Hafs');
	const ref = { surah: 1, verse: 1, startWord: null, endWord: null };
	const part = quranPart(ref);
	const clip = new SpeechClip(1000, 2000, [part]);
	content.timeline.getSubtitleTrack().clips = [
		new SpeechClip(0, 1000, [quranPart(ref)]),
		clip,
		new SpeechClip(3000, 4000, [quranPart(ref)])
	];
	const middle = nativeCaptions(project, 10, [1200, 1300])[0].rows.find((r) => r.id === 'arabic')!;
	expect(middle.runs.some((r) => r.font === 'QPC2BSML')).toBe(false);
	const bounds = { startTime: 1000, endTime: 2000, cameraRanges: [{ start: 1000, end: 2000 }] };
	for (const numbers of [true, false]) {
		styles.setStyle('show-verse-number', numbers);
		const flags = {
			startWordIndex: numbers ? 0 : 3,
			endWordIndex: numbers ? 0 : 3,
			bold: false,
			italic: false,
			underline: false,
			lineBreak: true
		};
		if (numbers) clip.verseNumberStyles.arabic = { [part.id]: flags };
		else clip.parts.find((p) => p.type === 'quran')!.inlineStyleRuns = [flags];
		const row = nativeCaptions(project, 10, [1200, 1300], bounds)[0].rows.find(
			(r) => r.id === 'arabic'
		)!;
		expect(row.runs[0]).toMatchObject({ font: 'QPC2BSML', text: 'M' });
		expect(row.runs[1].text).toBe('بسم');
		expect(row.runs.at(-1)).toMatchObject({ font: 'QPC2BSML', text: 'L', lineBreak: true });
		expect(row.runs.at(-2)?.lineBreak).toBeFalsy();
		if (numbers) expect(row.runs.at(-2)?.verse).toBe(true);
		else expect(row.runs.at(-2)?.text).toBe('الرحيم');
	}
	styles.setStyle('show-decorative-brackets', false);
	const off = nativeCaptions(project, 10, [1200, 1300], bounds)[0].rows.find(
		(r) => r.id === 'arabic'
	)!;
	expect(off.runs.some((r) => r.font === 'QPC2BSML')).toBe(false);
});

it('keeps a single microphone on the visible name across keyframes and reopening', async () => {
	const project = new Project(
		new ProjectDetail('Lesson', 'Omar Suleiman', undefined, undefined, null, null, 'speech'),
		new ProjectContent(
			new Timeline([
				new AssetTrack(TrackType.Audio),
				new AssetTrack(TrackType.Video),
				new SpeechTrack(),
				new CustomTextTrack()
			])
		)
	);
	const people = SpeakersManager.speakers;
	try {
		await SpeakersManager.loadSpeakers();
		expect(SpeakersManager.speakers).toHaveLength(100);
		expect(SpeakersManager.speakers.every((person) => person.number === -1)).toBe(true);
		expect(
			SpeakersManager.speakers.every((person) => /\p{Script=Arabic}/u.test(person.arabic))
		).toBe(true);
		expect(SpeakersManager.getSpeakerObject('نعمان علي خان').latin).toBe('Nouman Ali Khan');
		project.content.videoStyle = await VideoStyle.getDefaultVideoStyle([], 'speech');
		const styles = project.content.videoStyle.getStylesOfTarget('global');
		styles.setStyle('show-reciter-name', true);
		styles.setStyle('reciter-show-arabic', true);
		styles.setStyle('reciter-show-latin', true);
		styles.setKeyframe('show-microphone', 0, false);
		styles.setKeyframe('show-microphone', 1000, true);
		styles.setKeyframe('reciter-show-latin', 0, true);
		styles.setKeyframe('reciter-show-latin', 2000, false);
		const preview = nativeCaptions(project, 30, [0, 3000]);
		expect(preview[0].rows.find((r) => r.id === 'reciter-name')?.runs).toEqual([
			{ text: 'Omar Suleiman' }
		]);
		expect(preview[0].rows.find((r) => r.id === 'reciter-name:arabic')?.runs).toEqual([
			{ text: 'عمر سليمان', font: 'Hafs' }
		]);
		expect(
			preview.map(({ rows }) =>
				rows.filter((row) => row.styles['show-microphone']).map((row) => row.id)
			)
		).toEqual([[], ['reciter-name'], ['reciter-name:arabic']]);
		expect(nativeCaptions(decodeProject(encodeProject(project)), 30, [0, 3000])).toEqual(preview);
	} finally {
		SpeakersManager.speakers = people;
	}
});

it.each([
	['French', 'Mais l’homme sera un témoin perspicace contre lui-même,'],
	['English', 'In fact, people will testify against their own souls,']
])('separates the 75:14 speech reference in %s', async (language, text) => {
	const content = await ProjectContent.getDefaultProjectContent('speech');
	const project = new Project(
		new ProjectDetail('Lesson', 'Speaker', undefined, undefined, null, null, 'speech'),
		content
	);
	const edition = new Edition('en', language, 'Author', language, 'ltr', '', '', '', '');
	const verse = quranPart({ surah: 75, verse: 14, startWord: 1, endWord: 4 });
	const tr = new SpeechTranslation([verse], 'reviewed');
	tr.quranPart(verse.id).selection = {
		startUnitIndex: 0,
		endUnitIndex: text.split(' ').length - 1,
		isBruteForce: false,
		manualText: ''
	};
	const clip = new SpeechClip(0, 5000, [verse], { [language]: tr });
	content.timeline.getSubtitleTrack().clips = [clip];
	content.projectTranslation.addedTranslationEditions = [edition];
	content.projectTranslation.versesTranslations[language] = { '75:14': text };
	content.videoStyle = await VideoStyle.getDefaultVideoStyle([edition], 'speech');
	const styles = content.videoStyle.getStylesOfTarget(language + '-quran');
	styles.setStyle('show-verse-number', true);
	styles.setStyle('verse-number-numeral-system', 'Western Arabic');
	for (const [format, prefix] of [
		['<surah>:<number>', '75:14 '],
		['<surah>:<number> ', '75:14 '],
		['<surah>:<number><br>', '75:14\n']
	]) {
		styles.setStyle('verse-number-format', format);
		const [preview] = nativeCaptions(project, 60, [100, 101]);
		const row = preview.rows.find((row) => row.id === language)!;
		expect(row.runs.map((run) => run.text).join('')).toBe('L' + prefix + text + 'M');
		expect(nativeCaptions(project, 60)[0].rows).toEqual(preview.rows);
	}
});

it('composes a mixed speech paragraph and a trimmed translation identically after reopening', async () => {
	const track = new SpeechTrack();
	const project = new Project(
		new ProjectDetail('Lesson', 'Speaker', undefined, undefined, null, null, 'speech'),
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
	const first = textPart('Intro');
	const said = citationPart('dit');
	const verse = quranPart({ surah: 1, verse: 1, startWord: 1, endWord: 2 });
	const last = textPart('fin');
	const tr = new SpeechTranslation([first, said, verse, last], 'reviewed');
	tr.manuallyEdited = true;
	tr.textPart(first.id).text = 'Begin';
	tr.textPart(said.id).text = 'quoted';
	tr.textPart(last.id).text = 'end';
	tr.parts[verse.id].wbwRanges = [{ arabicWordIndex: 1, startUnitIndex: 0, endUnitIndex: 1 }];
	tr.parts[last.id].wbwRanges = [{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 }];
	tr.quranPart(verse.id).selection = {
		startUnitIndex: 1,
		endUnitIndex: 2,
		isBruteForce: false,
		manualText: ''
	};
	const clip = new SpeechClip(0, 5000, [first, said, verse, last], { English: tr }, true, 1, {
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
	video.getStylesOfTarget('arabic').setStyle('wbw-enable', true);
	video
		.getStylesOfTarget('arabic')
		.setStyle('animation-11', JSON.stringify({ variant: 0, sync: 'word' }));
	video.getStylesOfTarget('arabic').setStyle('text-orientation', 'ltr');
	video.getStylesOfTarget('arabic-citation').setStyleForClips([clip.id], 'text-color', '#452dee');
	video.getStylesOfTarget('English-citation').setStyle('font-size', 66);
	video.getStylesOfTarget('English').setStyle('wbw-enable', true);
	video
		.getStylesOfTarget('English')
		.setStyle('animation-11', JSON.stringify({ variant: 0, sync: 'word' }));
	const flags = { bold: true, italic: false, underline: false };
	paintWords(
		project,
		[
			JSON.stringify([clip.id, 'arabic', said.id, 0]),
			JSON.stringify([clip.id, 'arabic', verse.id, 1])
		],
		{ ...flags, appearance: { size: 120, outlineColor: '#102030' } }
	);
	paintWords(
		project,
		[
			JSON.stringify([clip.id, 'English', verse.id, 1]),
			JSON.stringify([clip.id, 'English', last.id, 0])
		],
		flags
	);
	video.getStylesOfTarget('arabic-quran').setStyle('show-decorative-brackets', true);
	const translationStyle = video.getStylesOfTarget('English-quran');
	expect(translationStyle.getEffectiveValue('show-decorative-brackets')).toBe(true);
	translationStyle.setStyle('show-decorative-brackets', false);
	translationStyle.setStyle('show-verse-number', false);
	expect(
		video.getStylesOfTarget('global').getEffectiveValue('reciter-name-vertical-position')
	).toBe(-425);
	expect(video.getStylesOfTarget('global').getEffectiveValue('background-overlay-mode')).toBe(
		'fade-up'
	);
	video.getStylesOfTarget('global').setStyle('show-reciter-name', true);
	// Une saisie manuelle peut laisser du silence avant, après et entre les mots.
	clip.alignmentMetadata!.source = 'manual';
	clip.wbwTimestampsManuallyEdited = true;
	clip.alignmentMetadata!.words = [1, 1.5, 2, 3, 3.5].map((start) => ({ start, end: start + 0.5 }));
	const [preview] = nativeCaptions(project, 30, [0, 1000]);
	const reopened = decodeProject(encodeProject(project));
	const [reloaded] = reopened.content.timeline.getSubtitleTrack().clips;
	expect((reloaded as SpeechClip).translations.English.manuallyEdited).toBe(true);
	const [mp4] = nativeCaptions(reopened, 30);
	expect(mp4.rows).toEqual(preview.rows);
	const source = preview.rows.find((r) => r.id === 'arabic')!;
	expect(source.styles['text-direction']).toBe(false);
	expect(source.runs.filter((r) => r.font === 'QPC2BSML').map((r) => r.words)).toEqual([[2], [3]]);
	expect(source.times).toEqual([1000, 1500, 2000, 3000, 3500].map((i) => [i, i + 500]));
	expect(source.runs.find((r) => r.text === 'ﭒ')).toMatchObject({ font: 'QPC2_p001', words: [3] });
	const quote = source.runs.find((r) => r.text === 'dit')!;
	expect(quote).toMatchObject({ bold: true });
	expect(source.runs.find((r) => r.text === 'ﭒ')).toMatchObject({
		bold: true,
		appearance: { size: 120, outlineColor: '#102030' }
	});
	expect(source.runs.find((r) => r.text === 'ﭑ')).toMatchObject({ bold: false });
	expect(source.runs.find((r) => r.text === 'fin')).toMatchObject({ bold: false });
	expect(source.styles[quote.part + 'text-color']).toBe('#452dee');
	const translated = preview.rows.find((r) => r.id === 'English')!;
	expect(translated.runs.map((r) => r.text).join('')).toBe('Begin quoted second third end');
	expect(translated.runs.find((r) => r.text === 'second')).toMatchObject({
		bold: false,
		words: [3]
	});
	expect(translated.runs.find((r) => r.text === 'third')).toMatchObject({ bold: true, words: [3] });
	expect(translated.runs.find((r) => r.text === 'end')).toMatchObject({ bold: true, words: [4] });
	globalState.currentProject = project;
	const validate = vi
		.spyOn(references, 'validateTranscriptQuranReferences')
		.mockResolvedValue(null);
	const save = vi.spyOn(ExportFileService, 'saveTextFile').mockResolvedValue('/test/output.json');
	await Exporter.exportSubtitlesJson(globalState.currentProject!);
	expect(validate).toHaveBeenCalledWith(clip.parts);
	const json = JSON.parse(save.mock.calls[0][1]).segments[0];
	expect(json.displayText).toBe('Intro dit بسم الله fin');
	expect(json.parts).toEqual(clip.parts);
	video.getStylesOfTarget('English-quran').setStyle('show-verse-number', true);
	video.getStylesOfTarget('English-quran').setStyle('verse-number-format', '<number>. ');
	const quran = video.getStylesOfTarget('English-quran');
	quran.setStyle('text-color', '#00ff55');
	quran.setStyle('verse-number-color', '#deac45');
	const numbered = nativeCaptions(project, 30)[0].rows.find((row) => row.id === 'English')!;
	const color = clip.id + ':quran:verse-number-color';
	expect(numbered.styles[color]).toBe('#00ff55');
	const legacy = JSON.stringify(encodeProject(project), (key, value) =>
		key === 'verse-number-use-translation-color' ? undefined : value
	);
	const migrated = decodeProject(JSON.parse(legacy));
	const saved = decodeProject(encodeProject(migrated));
	const restored = nativeCaptions(saved, 30)[0].rows.find((row) => row.id === 'English')!;
	expect(restored.styles[color]).toBe('#deac45');
	quran.setStyle('verse-number-use-translation-color', false);
	const separate = nativeCaptions(project, 30)[0].rows.find((row) => row.id === 'English')!;
	expect(separate.styles[color]).toBe('#deac45');
	expect(separate.runs.some((run) => run.font === 'QPC2BSML')).toBe(false);
	quran.setStyle('show-decorative-brackets', true);
	quran.setStyle('decorative-brackets-font-family', 'NO');
	quran.setStyle('verse-number-format', '<surah>:<number>');
	for (const position of ['before', 'after', 'hidden']) {
		quran.setStyle('show-verse-number', position !== 'hidden');
		if (position !== 'hidden') quran.setStyle('verse-number-position', position);
		const copy = decodeProject(encodeProject(project));
		const row = nativeCaptions(copy, 30)[0].rows.find((r) => r.id === 'English')!;
		expect(row.runs.filter((r) => r.font === 'QPC2BSML').map((r) => r.text)).toEqual(['N', 'O']);
		expect(row.runs.map((r) => r.text).join('')).toBe(
			'Begin quoted N' +
				(position === 'before' ? '1:1 ' : '') +
				'second third' +
				(position === 'after' ? ' 1:1' : '') +
				'O end'
		);
	}
	expect(numbered.runs.map((run) => run.text).join('')).toMatch(
		/^Begin quoted \S+\. second third end$/u
	);
	expect(json.translations.English).toMatchObject({
		text: 'Begin quoted second third end',
		parts: tr.parts
	});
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
		new ProjectDetail('T', 'S', undefined, undefined, null, null, 'speech'),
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
		new ProjectDetail('Lesson', 'Speaker', undefined, undefined, null, null, 'speech'),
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
	const next = new SpeechClip(4000, 5000, [citationPart('dit')], {}, true, 1, {
		source: 'api',
		timeFrom: 4,
		timeTo: 5,
		words: [{ start: 0, end: 1 }]
	});
	const edition = new Edition('en', 'English', 'Author', 'English', 'ltr', '', '', '', '');
	project.content.projectTranslation.addedTranslationEditions = [edition];
	const translation = new SpeechTranslation(next.parts, 'fetched');
	translation.textPart(next.parts[0].id).text = 'said';
	next.translations.English = translation;
	track.clips = [clip, next];
	track.applyVisualMergeToAll('*', true);
	const video = await VideoStyle.getDefaultVideoStyle([edition], 'speech');
	project.content.videoStyle = video;
	video.getStylesOfTarget('arabic').setStyle('wbw-enable', true);
	video
		.getStylesOfTarget('arabic')
		.setStyle('animation-11', JSON.stringify({ variant: 0, sync: 'word' }));
	video.getStylesOfTarget('arabic').setStyle('salawat-as-symbol', true);
	const frames = nativeCaptions(project, 30);
	const source = frames[0].rows.find((r) => r.id === 'arabic')!;
	const translated = frames[0].rows.find((r) => r.id === 'English');
	expect(translated?.runs.map((r) => r.text).join('')).toContain('said');
	expect(translated?.ranges).toEqual([[0, 5000]]);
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
		translationAssignments: { Français: 'English' }
	});
	expect(
		destination.videoStyle.getStylesOfTarget('Français-citation').getEffectiveValue('text-color', 1)
	).toBe('#c01a92');
	expect(
		destination.videoStyle.getStylesOfTarget('Français-quran').getEffectiveValue('font-size')
	).toBe(64);
});

it('renders a quoted time as a citation rather than a verse', () => {
	const parts = getTranscriptReferenceRenderParts([citationPart('10:30')], 'Uthmani', 'Hafs');
	expect(parts[0]).toMatchObject({ text: '10:30', isCitation: true, isQuran: false });
	expect(references.getCachedTranscriptVerse).not.toHaveBeenCalled();
});

it('keeps literal text, citations and manual editions separate when duplicate portions are reordered', () => {
	const clock = citationPart('10:30');
	const duplicate = citationPart('10:30');
	const literal = textPart('{{10:30}}');
	const first = quranPart({ surah: 10, verse: 30, startWord: null, endWord: null });
	const second = quranPart(first.reference);
	const tr = new SpeechTranslation([clock, first, literal, duplicate, second], 'reviewed');
	tr.textPart(clock.id).text = 'ten';
	tr.textPart(duplicate.id).text = 'half past ten';
	tr.textPart(literal.id).text = '{{literal}}';
	tr.quranPart(second.id).selection = {
		startUnitIndex: 0,
		endUnitIndex: 0,
		isBruteForce: true,
		manualText: 'other reading'
	};
	tr.parts[duplicate.id].inlineStyleRuns = [
		{ startWordIndex: 0, endWordIndex: 0, bold: true, italic: false, underline: false }
	];
	const clip = new SpeechClip(0, 5000, [clock, first, literal, duplicate, second], { English: tr });
	const catalog = new ProjectContent(new Timeline([])).projectTranslation;
	clip.setParts([second, duplicate, literal]);
	const shown = translatedParts(catalog, clip, 'English', tr).filter((part) => part.text);
	expect(shown.map((part) => part.text.trim())).toEqual([
		'other reading',
		'half past ten',
		'{{literal}}'
	]);
	expect(shown[0]).toMatchObject({ id: second.id, isQuran: true, isCitation: false });
	expect(shown[1]).toMatchObject({
		id: duplicate.id,
		isQuran: false,
		isCitation: true,
		inlineStyleRuns: tr.parts[duplicate.id].inlineStyleRuns
	});
	expect(shown[2]).toMatchObject({ id: literal.id, isQuran: false, isCitation: false });
});
