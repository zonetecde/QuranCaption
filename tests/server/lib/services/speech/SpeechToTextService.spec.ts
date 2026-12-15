import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { textPart } from '$lib/core/speechParts';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack } from '$lib/classes/timeline/tracks';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { Category, Style, StylesData } from '$lib/classes/styles';
import {
	buildSpeechSubtitles,
	extendShortSubtitlesIntoSilence,
	normalizeArabicSubtitlePunctuation,
	normalizeSpeechWords,
	validateSpeechBoundaries,
	transcribeProjectAudio
} from '$lib/services/speech/SpeechToTextService';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

describe('speech subtitle segmentation', () => {
	test.each([
		['انت عارف انت عملت ايه كويس?', 'انت عارف انت عملت ايه كويس؟'],
		['هَلْ تَعْرِفُ؟', 'هَلْ تَعْرِفُ؟'],
		['«ماذا» ? 123', '«ماذا» ؟ 123'],
		['هل {{2:255}} صحيح?', 'هل {{2:255}} صحيح؟'],
		['من? ماذا??', 'من؟ ماذا؟؟'],
		['هل قال bonjour?', 'هل قال bonjour?'],
		['Bonjour مرحبا?', 'Bonjour مرحبا?'],
		['123 ?!', '123 ?!'],
		['Pourquoi ?', 'Pourquoi ?']
	])('normalizes question marks only for Arabic-script subtitles: %s', (text, expected) => {
		expect(normalizeArabicSubtitlePunctuation(text)).toBe(expected);
	});

	test('normalizes final Arabic segments and their aligned words without changing input or timings', () => {
		const words = ['Bonjour?', 'كيف', 'حالك', '?'].map((word, i) => ({
			word,
			start: i,
			end: i + 0.8
		}));
		const before = structuredClone(words);
		const segments = buildSpeechSubtitles(words, [1, 4], 8, 6);
		expect(segments.map((segment) => segment.text)).toEqual(['Bonjour?', 'كيف حالك ؟']);
		expect(segments[1].words.map((word) => word.word)).toEqual(['كيف', 'حالك', '؟']);
		expect(
			segments.flatMap((segment) => segment.words).map(({ start, end }) => ({ start, end }))
		).toEqual(words.map(({ start, end }) => ({ start, end })));
		expect(words).toEqual(before);
	});

	test.each([
		{ times: [[1000, 2000]], end: 4000, expected: [[750, 2250]] },
		{ times: [[100, 1100]], end: 4000, expected: [[0, 1500]] },
		{ times: [[1000, 2000]], end: 2000, expected: [[500, 2000]] },
		{ times: [[0, 1000]], end: 2000, expected: [[0, 1500]] },
		{
			times: [
				[0, 500],
				[500, 1000]
			],
			end: 1000,
			expected: [
				[0, 500],
				[500, 1000]
			]
		},
		{
			times: [
				[0, 300],
				[1300, 1600]
			],
			end: 1600,
			expected: [
				[0, 800],
				[800, 1600]
			]
		},
		{
			times: [
				[1000, 1500],
				[2500, 3000]
			],
			end: 3000,
			expected: [
				[0, 1500],
				[1500, 3000]
			]
		},
		{ times: [[1000, 3000]], end: 5000, expected: [[1000, 3000]] }
	])('extends short subtitles only into available silence: $times', ({ times, end, expected }) => {
		const clips = times.map(([start, end]) => new SpeechClip(start, end, 'word'));
		const before = clips.map((clip) => clip.toJSON());
		const output = extendShortSubtitlesIntoSilence(clips, new Set(clips), end);
		expect(output.map((clip) => [clip.startTime, clip.endTime])).toEqual(expected);
		expect(clips.map((clip) => clip.toJSON())).toEqual(before);
	});

	test('reserves protected neighbors and preserves subtitles outside the processed range', () => {
		const short = new SpeechClip(1000, 2000, 'short');
		const protectedClip = new SpeechClip(2200, 2500, 'manual');
		const trailing = new SpeechClip(7000, 8000, 'later');
		const output = extendShortSubtitlesIntoSilence(
			[short, protectedClip, trailing],
			new Set([short]),
			4000
		);
		expect(output.map((clip) => [clip.startTime, clip.endTime])).toEqual([
			[700, 2200],
			[2200, 2500],
			[7000, 8000]
		]);
		expect(output[1]).toBe(protectedClip);
		expect(output[2]).toBe(trailing);
	});

	test('accepts only increasing boundaries covering every original word', () => {
		expect(validateSpeechBoundaries({ ends: [2, 5] }, 5)).toEqual([2, 5]);
		for (const ends of [[2, 2, 5], [3, 2, 5], [2, 4], [0, 5], ['2', 5], [6]]) {
			expect(() => validateSpeechBoundaries({ ends }, 5)).toThrow();
		}
	});

	test('preserves Arabic words and timings while enforcing word and duration limits', () => {
		const words = ['إن', 'مع', 'العسر', 'يسرا', 'إن', 'مع', 'العسر', 'يسرا'].map((word, i) => ({
			word,
			start: i,
			end: i + 0.8
		}));
		const segments = buildSpeechSubtitles(words, [4, 8], 3, 2);
		expect(segments.flatMap((segment) => segment.words)).toEqual(words);
		expect(
			segments.every((segment) => segment.words.length <= 3 && segment.end - segment.start <= 2)
		).toBe(true);
	});

	test('prefers punctuation and never cuts a prolonged sung word', () => {
		const words = [
			{ word: 'Un', start: 0, end: 0.2 },
			{ word: 'jour,', start: 0.2, end: 0.5 },
			{ word: 'tout', start: 0.5, end: 0.8 },
			{ word: 'ira', start: 0.8, end: 1 },
			{ word: 'bien', start: 1, end: 9 }
		];
		const segments = buildSpeechSubtitles(words, [5], 3, 6);
		expect(segments.map((segment) => segment.text)).toEqual(['Un jour,', 'tout ira', 'bien']);
		expect(segments[2].end).toBe(9);
	});

	test('uses word timestamps, ignores ElevenLabs spaces and retains punctuation', () => {
		expect(
			normalizeSpeechWords(
				{
					words: [
						{ text: 'Bonjour,', start: 0, end: 0.4, type: 'word' },
						{ text: ' ', start: 0.4, end: 0.5, type: 'spacing' },
						{ text: 'toi !', start: 0.5, end: 1, type: 'word' }
					]
				},
				10,
				2
			)
		).toEqual([
			{ word: 'Bonjour,', start: 10, end: 10.4 },
			{ word: 'toi !', start: 10.5, end: 11 }
		]);
	});

	test('keeps valid words when a timestamp starts just after the audio batch ends', () => {
		expect(
			normalizeSpeechWords(
				{
					words: [
						{ word: 'Bonjour', start: 299, end: 299.25 },
						{ word: 'toi', start: 301.56427, end: 301.86426 }
					]
				},
				0,
				301.5
			)
		).toEqual([{ word: 'Bonjour', start: 299, end: 299.25 }]);
	});

	test('rejects missing or invalid timings instead of silently discarding words', () => {
		expect(() => normalizeSpeechWords({ text: 'hello' }, 0, 2)).toThrow();
		expect(() =>
			normalizeSpeechWords({ words: [{ word: 'hello', start: -1, end: 1 }] }, 0, 2)
		).toThrow();
		expect(() =>
			normalizeSpeechWords({ words: [{ word: 'hello', start: 2.5, end: 3.1 }] }, 0, 2)
		).toThrow();
	});
});

describe('transcribing timeline audio', () => {
	let project: Project;
	let clip: AssetClip;
	let track: SpeechTrack;
	const originalSettings = globalState.settings;

	beforeEach(() => {
		loadLocale('en');
		setLocale('en');
		initializeClassRegistry();
		const asset = new Asset();
		asset.id = 123;
		asset.filePath = '/audio.wav';
		const audio = new AssetTrack(TrackType.Audio);
		clip = new AssetClip(10_000, 14_000, asset.id);
		clip.sourceStartTime = 5000;
		audio.clips.push(clip);
		track = new SpeechTrack();
		project = new Project(
			new ProjectDetail(
				'Transcription test',
				'speaker',
				undefined,
				undefined,
				undefined,
				null,
				null,
				'speech'
			),
			new ProjectContent(new Timeline([audio, track]), [asset])
		);
		globalState.currentProject = project;
		project.content.videoStyle.styles = [
			new StylesData('arabic', [
				new Category({
					id: 'general',
					styles: [new Style({ id: 'text-orientation', value: 'rtl' })]
				})
			])
		];
		globalState.settings = new Settings();
		globalState.settings.speechToTextSettings.groqApiKey = 'test-groq-key';
		globalState.settings.speechToTextSettings.maxWords = 2;
		globalState.settings.speechToTextSettings.paddingBeforeMs = 0;
		globalState.settings.speechToTextSettings.paddingAfterMs = 0;
		vi.spyOn(project.detail, 'updateVideoDetailAttributes').mockImplementation(() => {});
		vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => {});
		ProjectHistoryManager.resetForCurrentProject();
		vi.mocked(invoke).mockResolvedValue({
			words: ['a', 'b', 'c', 'd'].map((word, i) => ({ word, start: i, end: i + 0.8 }))
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.mocked(invoke).mockReset();
		ProjectHistoryManager.clear();
		globalState.currentProject = null;
		globalState.settings = originalSettings;
	});

	test('imports subtitles with empty gaps without using text AI', async () => {
		getSpeechTrack(project).completedAiSteps = {
			correction: true,
			rearrangement: true,
			references: true
		};
		const result = await transcribeProjectAudio(
			project,
			clip.id,
			{ ...globalState.settings!.speechToTextSettings },
			new AbortController().signal,
			vi.fn()
		);
		expect(result).toEqual({ count: 2 });
		expect(
			track.rawTranscription?.segments.flatMap((segment) => segment.words.map((word) => word.start))
		).toEqual([10, 11, 12, 13]);
		expect(track.rawTranscription?.segments.map((segment) => segment.clipId)).toEqual(
			globalState.getSpeechClips.map((item) => item.id)
		);
		expect(getSpeechTrack(project).completedAiSteps).toEqual({
			correction: false,
			rearrangement: false,
			references: false
		});
		expect(vi.mocked(invoke).mock.calls[0]).toEqual([
			'transcribe_audio_chunk',
			{
				request: {
					sourcePath: '/audio.wav',
					startSeconds: 5,
					durationSeconds: 4,
					provider: 'groq',
					apiKey: 'test-groq-key',
					language: 'ar',
					model: 'whisper-large-v3'
				}
			}
		]);
		expect(invoke).toHaveBeenCalledTimes(1);
		expect(
			track.clips
				.filter((item) => item instanceof SpeechClip)
				.map((item) => [item.startTime, item.endTime, (item as SpeechClip).text])
		).toEqual([
			[10000, 11800, 'a b'],
			[12000, 13800, 'c d']
		]);
		expect(track.clips).toHaveLength(2);
		expect(track.getCurrentClip(0)).toBeNull();
		expect(track.getCurrentClip(11900)).toBeNull();
		expect((track.clips[1] as SpeechClip).alignmentMetadata!.words[0].start).toBe(0);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSpeechTrack.completedAiSteps.correction).toBe(true);
		expect(globalState.getSpeechTrack.clips).toHaveLength(0);
		expect(track.rawTranscription).toBeNull();
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getSpeechTrack.completedAiSteps.correction).toBe(false);
		expect(globalState.getSpeechTrack.clips).toHaveLength(2);
		expect(track.rawTranscription?.segments).toHaveLength(2);
	});

	test('saves the selected audio language even in multilingual mode and restores it with undo', async () => {
		await transcribeProjectAudio(
			project,
			clip.id,
			{ ...globalState.settings!.speechToTextSettings, language: 'fr', containsArabicTerms: true },
			new AbortController().signal,
			vi.fn()
		);
		expect(vi.mocked(invoke).mock.calls[0][1]).toMatchObject({ request: { language: '' } });
		expect(project.detail.audioLanguage).toBe('fr');
		expect(
			project.content.videoStyle.getStylesOfTarget('arabic').findStyle('text-orientation')?.value
		).toBe('ltr');
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.currentProject!.detail.audioLanguage).toBe('ar');
		expect(
			globalState.getVideoStyle.getStylesOfTarget('arabic').findStyle('text-orientation')?.value
		).toBe('rtl');
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.currentProject!.detail.audioLanguage).toBe('fr');
		expect(
			globalState.getVideoStyle.getStylesOfTarget('arabic').findStyle('text-orientation')?.value
		).toBe('ltr');
	});

	test.each([
		['en', 'ltr'],
		['ar', 'rtl'],
		['fa', 'rtl'],
		['fas', 'rtl'],
		['he', 'rtl'],
		['ur', 'rtl'],
		['ckb', 'rtl'],
		['ku', 'ltr'],
		['dv', 'rtl']
	])('sets subtitle orientation from the audio language %s', async (language, expected) => {
		const styles = project.content.videoStyle.getStylesOfTarget('arabic');
		styles.setStyle('text-orientation', expected === 'ltr' ? 'rtl' : 'ltr');
		await transcribeProjectAudio(
			project,
			clip.id,
			{ ...globalState.settings!.speechToTextSettings, language },
			new AbortController().signal,
			vi.fn()
		);
		expect(styles.findStyle('text-orientation')?.value).toBe(expected);
	});

	test.each([
		[{ language: 'english' }, 'Welcome', 'en', 'ltr'],
		[{ language_code: 'ara' }, 'السلام', 'ara', 'rtl'],
		[{}, 'مرحبا', 'und', 'rtl'],
		[{}, 'Hello', 'und', 'ltr']
	] as const)(
		'uses the provider language or transcript direction in automatic mode: %j',
		async (response, word, expectedLanguage, expectedDirection) => {
			vi.mocked(invoke).mockResolvedValue({ ...response, words: [{ word, start: 0, end: 1 }] });
			await transcribeProjectAudio(
				project,
				clip.id,
				{ ...globalState.settings!.speechToTextSettings, language: '' },
				new AbortController().signal,
				vi.fn()
			);
			expect(project.detail.audioLanguage).toBe(expectedLanguage);
			expect(
				project.content.videoStyle.getStylesOfTarget('arabic').findStyle('text-orientation')?.value
			).toBe(expectedDirection);
		}
	);
	test('uses the ElevenLabs key and model independently of the Groq key', async () => {
		const options = {
			...globalState.settings!.speechToTextSettings,
			provider: 'elevenlabs' as const,
			elevenLabsApiKey: 'test-eleven-key'
		};
		await transcribeProjectAudio(project, clip.id, options, new AbortController().signal, vi.fn());
		expect(vi.mocked(invoke).mock.calls[0][1]).toMatchObject({
			request: {
				provider: 'elevenlabs',
				apiKey: 'test-eleven-key',
				model: 'scribe_v2'
			}
		});
		expect(invoke).toHaveBeenCalledTimes(1);
	});

	test('adds 500 ms on each silent side and keeps padding in the transcription undo action', async () => {
		clip.endTime = 18000;
		vi.mocked(invoke).mockResolvedValue({
			words: [
				{ word: 'one', start: 1, end: 1.5 },
				{ word: 'two', start: 1.5, end: 2 },
				{ word: 'three', start: 4, end: 4.5 },
				{ word: 'four', start: 4.5, end: 5 }
			]
		});
		await transcribeProjectAudio(
			project,
			clip.id,
			{ ...globalState.settings!.speechToTextSettings, paddingBeforeMs: 500, paddingAfterMs: 500 },
			new AbortController().signal,
			vi.fn()
		);
		const subtitles = globalState.getSpeechClips;
		expect(subtitles.map((subtitle) => [subtitle.startTime, subtitle.endTime])).toEqual([
			[10500, 12500],
			[13500, 15500]
		]);
		expect(subtitles[0].duration).toBe(2000);
		expect(subtitles[0].alignmentMetadata).toMatchObject({ timeFrom: 10.5, timeTo: 12.5 });
		expect(subtitles[0].alignmentMetadata!.words[1]).toMatchObject({
			start: 1,
			spokenDuration: 0.5
		});
		expect(track.clips).toHaveLength(2);
		expect(track.getCurrentClip(0)).toBeNull();
		expect(track.getCurrentClip(13000)).toBeNull();
		ProjectHistoryManager.undo();
		expect(globalState.getSpeechTrack.clips).toEqual([]);
		ProjectHistoryManager.redo();
		expect(
			globalState.getSpeechClips.map((subtitle) => [subtitle.startTime, subtitle.endTime])
		).toEqual([
			[10500, 12500],
			[13500, 15500]
		]);
	});

	test('reaches 1.5 seconds in a free interval with disabled padding and preserves WBW timing through undo', async () => {
		vi.mocked(invoke).mockResolvedValue({
			words: [
				{ word: 'one', start: 0, end: 0.5 },
				{ word: 'two', start: 0.5, end: 1 }
			]
		});
		await transcribeProjectAudio(
			project,
			clip.id,
			{ ...globalState.settings!.speechToTextSettings },
			new AbortController().signal,
			vi.fn()
		);
		const subtitle = globalState.getSpeechClips[0];
		expect([subtitle.startTime, subtitle.endTime, subtitle.duration]).toEqual([9750, 11250, 1500]);
		expect(subtitle.alignmentMetadata).toMatchObject({
			timeFrom: 9.75,
			timeTo: 11.25,
			words: [
				{ word: 'one', start: 0, end: 0.75, spokenDuration: 0.5 },
				{ word: 'two', start: 0.75, end: 1.5, spokenDuration: 0.5 }
			]
		});
		expect(track.getCurrentClip(9749)).toBeNull();
		expect(track.clips).toHaveLength(1);
		ProjectHistoryManager.undo();
		expect(globalState.getSpeechTrack.clips).toHaveLength(0);
		ProjectHistoryManager.redo();
		expect(globalState.getSpeechClips[0].duration).toBe(1500);
	});

	test('keeps consecutive subtitle boundaries unchanged and stays inside the timeline and audio end', async () => {
		clip.startTime = 0;
		clip.endTime = 2000;
		vi.mocked(invoke).mockResolvedValue({
			words: [
				{ word: 'one', start: 0, end: 1 },
				{ word: 'two', start: 1, end: 2 }
			]
		});
		await transcribeProjectAudio(
			project,
			clip.id,
			{
				...globalState.settings!.speechToTextSettings,
				maxWords: 1,
				paddingBeforeMs: 500,
				paddingAfterMs: 500
			},
			new AbortController().signal,
			vi.fn()
		);
		expect(
			globalState.getSpeechClips.map((subtitle) => [subtitle.startTime, subtitle.endTime])
		).toEqual([
			[0, 1000],
			[1000, 2000]
		]);
		expect(track.clips).toHaveLength(2);
	});

	test.each([
		{
			before: 500,
			after: 500,
			expected: [
				[0, 1300],
				[1300, 2800]
			]
		},
		{
			before: 0,
			after: 300,
			expected: [
				[0, 1500],
				[1500, 3000]
			]
		}
	])(
		'extends short padded subtitles only into the remaining silence: $before/$after',
		async ({ before, after, expected }) => {
			clip.startTime = 0;
			clip.endTime = 3000;
			vi.mocked(invoke).mockResolvedValue({
				words: [
					{ word: 'one', start: 0, end: 1 },
					{ word: 'two', start: 1.6, end: 2 }
				]
			});
			await transcribeProjectAudio(
				project,
				clip.id,
				{
					...globalState.settings!.speechToTextSettings,
					maxWords: 1,
					paddingBeforeMs: before,
					paddingAfterMs: after
				},
				new AbortController().signal,
				vi.fn()
			);
			expect(
				globalState.getSpeechClips.map((subtitle) => [subtitle.startTime, subtitle.endTime])
			).toEqual(expected);
		}
	);

	test.each([-1, 1.5, Infinity])(
		'rejects invalid padding before contacting the provider: %s',
		async (paddingBeforeMs) => {
			await expect(
				transcribeProjectAudio(
					project,
					clip.id,
					{ ...globalState.settings!.speechToTextSettings, paddingBeforeMs },
					new AbortController().signal,
					vi.fn()
				)
			).rejects.toThrow();
			expect(invoke).not.toHaveBeenCalled();
			expect(track.clips).toEqual([]);
		}
	);

	test('replaces all existing subtitles only after success and restores them with undo', async () => {
		const outside = new SpeechClip(0, 3000, 'Earlier subtitle');
		const overlapping = new SpeechClip(10000, 12000, 'Existing subtitle');
		const translation = project.content.projectTranslation.createTranslationForText(
			overlapping.parts
		);
		translation.textPart(overlapping.parts[0].id).text = 'Traduction existante';
		translation.status = 'reviewed';
		overlapping.translations.french = translation;
		track.clips = [outside, overlapping];
		project.projectEditorState.subtitlesEditor.editSubtitle = overlapping;
		project.projectEditorState.subtitlesEditor.pendingSplitEditNextId = outside.id;
		project.projectEditorState.stylesEditor.selectedSubtitles = [overlapping];
		vi.mocked(invoke).mockImplementationOnce(async () => {
			expect(track.clips).toEqual([outside, overlapping]);
			return { words: ['a', 'b', 'c', 'd'].map((word, i) => ({ word, start: i, end: i + 0.8 })) };
		});
		await transcribeProjectAudio(
			project,
			clip.id,
			{ ...globalState.settings!.speechToTextSettings },
			new AbortController().signal,
			vi.fn(),
			true
		);
		expect(
			track.clips
				.filter((item) => item instanceof SpeechClip)
				.map((item) => (item as SpeechClip).text)
		).toEqual(['a b', 'c d']);
		expect(project.projectEditorState.subtitlesEditor.editSubtitle).toBeNull();
		expect(project.projectEditorState.subtitlesEditor.pendingSplitEditNextId).toBeNull();
		expect(project.projectEditorState.stylesEditor.selectedSubtitles).toEqual([]);
		ProjectHistoryManager.undo();
		expect(globalState.getSpeechClips.map((subtitle) => subtitle.text)).toEqual([
			'Earlier subtitle',
			'Existing subtitle'
		]);
		expect(
			globalState.getSpeechClips[1].translations.french.textPart(overlapping.parts[0].id).text
		).toBe('Traduction existante');
		ProjectHistoryManager.redo();
		expect(globalState.getSpeechClips.map((subtitle) => subtitle.text)).toEqual(['a b', 'c d']);
	});

	test.each(['network', 'cancel', 'edit', 'switch', 'noSpeech'])(
		'keeps the existing subtitles after an overwrite fails: %s',
		async (action) => {
			const existing = new SpeechClip(10000, 12000, 'Existing subtitle');
			track.clips = [existing];
			const controller = new AbortController();
			vi.mocked(invoke).mockImplementationOnce(async () => {
				if (action === 'network') throw new Error('Provider error');
				if (action === 'cancel') controller.abort();
				if (action === 'edit') existing.setParts([textPart('Manual edit during transcription')]);
				if (action === 'switch') globalState.currentProject = null;
				return { words: action === 'noSpeech' ? [] : [{ word: 'hello', start: 0, end: 1 }] };
			});
			await expect(
				transcribeProjectAudio(
					project,
					clip.id,
					{ ...globalState.settings!.speechToTextSettings, language: 'fr' },
					controller.signal,
					vi.fn(),
					true
				)
			).rejects.toThrow();
			expect(project.detail.audioLanguage).toBe('ar');
			expect(
				project.content.videoStyle.getStylesOfTarget('arabic').findStyle('text-orientation')?.value
			).toBe('rtl');
			expect(track.clips).toEqual([existing]);
			expect(existing.text).toBe(
				action === 'edit' ? 'Manual edit during transcription' : 'Existing subtitle'
			);
		}
	);

	test('does not send paid requests when the selected range already has subtitles', async () => {
		track.clips.push(new SpeechClip(11000, 12000, 'existing'));
		await expect(
			transcribeProjectAudio(
				project,
				clip.id,
				{ ...globalState.settings!.speechToTextSettings },
				new AbortController().signal,
				vi.fn()
			)
		).rejects.toThrow(/already contains subtitles/);
		expect(invoke).not.toHaveBeenCalled();
		expect(track.clips).toHaveLength(1);
	});

	test('does not add anything or make another request after cancellation', async () => {
		const controller = new AbortController();
		vi.mocked(invoke).mockImplementationOnce(async () => {
			controller.abort();
			return { words: [{ word: 'hello', start: 0, end: 1 }] };
		});
		await expect(
			transcribeProjectAudio(
				project,
				clip.id,
				{ ...globalState.settings!.speechToTextSettings },
				controller.signal,
				vi.fn()
			)
		).rejects.toThrow();
		expect(track.clips).toHaveLength(0);
		expect(invoke).toHaveBeenCalledTimes(1);
	});

	test('keeps the speaker only on the project when importing subtitles', async () => {
		project.detail.speaker = 'Main speaker';
		await transcribeProjectAudio(
			project,
			clip.id,
			{ ...globalState.settings!.speechToTextSettings },
			new AbortController().signal,
			vi.fn()
		);
		expect(project.detail.speaker).toBe('Main speaker');
		expect(track.clips.filter((item) => item instanceof SpeechClip)).toHaveLength(2);
		expect(track.clips.every((item) => !Object.hasOwn(item.toJSON(), 'speaker'))).toBe(true);
	});

	test('keeps touching subtitles consecutive', async () => {
		clip.startTime = 0;
		vi.mocked(invoke).mockResolvedValue({
			words: [
				{ word: 'a', start: 0, end: 1 },
				{ word: 'b', start: 1, end: 2 }
			]
		});
		await transcribeProjectAudio(
			project,
			clip.id,
			{ ...globalState.settings!.speechToTextSettings, maxWords: 1 },
			new AbortController().signal,
			vi.fn()
		);
		expect(track.clips).toHaveLength(2);
		expect(track.clips.every((item) => item instanceof SpeechClip)).toBe(true);
	});

	test('keeps existing subtitles and their empty introduction when appending speech', async () => {
		const initial = new SpeechClip(1200, 2400, 'previous subtitle');
		track.clips = [initial];
		await transcribeProjectAudio(
			project,
			clip.id,
			{ ...globalState.settings!.speechToTextSettings },
			new AbortController().signal,
			vi.fn()
		);
		expect(track.clips[0]).toBe(initial);
		expect(track.clips).toHaveLength(3);
		expect(track.getCurrentClip(0)).toBeNull();
		expect(track.getCurrentClip(9000)).toBeNull();
	});

	test('does not apply results after the source clip has been edited', async () => {
		vi.mocked(invoke).mockImplementationOnce(async () => {
			clip.sourceStartTime = 7000;
			return { words: [{ word: 'hello', start: 0, end: 1 }] };
		});
		await expect(
			transcribeProjectAudio(
				project,
				clip.id,
				{ ...globalState.settings!.speechToTextSettings },
				new AbortController().signal,
				vi.fn()
			)
		).rejects.toThrow(/changed during processing/);
		expect(track.clips).toHaveLength(0);
	});

	test('sends the entire long clip by default, including with older saved settings', async () => {
		clip.endTime = 614000;
		const options = { ...globalState.settings!.speechToTextSettings };
		Reflect.deleteProperty(options, 'transcribeInBatches');
		Reflect.deleteProperty(options, 'transcriptionBatchSeconds');
		await transcribeProjectAudio(project, clip.id, options, new AbortController().signal, vi.fn());
		expect(invoke).toHaveBeenCalledOnce();
		expect(vi.mocked(invoke).mock.calls[0][1]).toMatchObject({
			request: { startSeconds: 5, durationSeconds: 604 }
		});
	});

	test.each(['STT_SIZE', 'STT_HTTP_413'])(
		'falls back to standard batches on %s without enabling batches in settings',
		async (error) => {
			clip.endTime = 614000;
			const options = {
				...globalState.settings!.speechToTextSettings,
				transcribeInBatches: false,
				transcriptionBatchSeconds: 600
			};
			vi.mocked(invoke).mockRejectedValueOnce(error);
			await transcribeProjectAudio(
				project,
				clip.id,
				options,
				new AbortController().signal,
				vi.fn()
			);
			expect(vi.mocked(invoke).mock.calls.map(([, args]) => args)).toMatchObject([
				{ request: { startSeconds: 5, durationSeconds: 604 } },
				{ request: { startSeconds: 5, durationSeconds: 301.5 } },
				{ request: { startSeconds: 303.5, durationSeconds: 303 } },
				{ request: { startSeconds: 603.5, durationSeconds: 5.5 } }
			]);
			expect(options).toMatchObject({ transcribeInBatches: false, transcriptionBatchSeconds: 600 });
			expect(globalState.getSpeechClips.length).toBeGreaterThan(0);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(globalState.getSpeechClips).toHaveLength(0);
		}
	);

	test.each(['groq', 'elevenlabs'] as const)(
		'owns each overlap word only once across sequential %s batches with timeline and source offsets',
		async (provider) => {
			clip.endTime = 614000;
			const options = {
				...globalState.settings!.speechToTextSettings,
				provider,
				elevenLabsApiKey: 'test-eleven-key',
				transcribeInBatches: true
			};
			vi.mocked(invoke).mockImplementation(async (_command, args) => {
				expect(track.clips).toEqual([]);
				const request = (args as { request: { startSeconds: number; durationSeconds: number } })
					.request;
				const from = request.startSeconds - 5;
				return {
					words: [0, 298.9, 300.5, 599.9, 602]
						.filter((start) => start >= from && start < from + request.durationSeconds)
						.map((start) => ({ word: String(start), start: start - from, end: start + 1.6 - from }))
				};
			});
			await transcribeProjectAudio(
				project,
				clip.id,
				options,
				new AbortController().signal,
				vi.fn()
			);
			expect(
				track.clips
					.filter((item) => item instanceof SpeechClip)
					.map((item) => (item as SpeechClip).text)
					.join(' ')
			).toBe('0 298.9 300.5 599.9 602');
			expect(invoke).toHaveBeenCalledTimes(3);
			expect(vi.mocked(invoke).mock.calls.map(([, args]) => args)).toEqual([
				expect.objectContaining({
					request: expect.objectContaining({ startSeconds: 5, durationSeconds: 301.5 })
				}),
				expect.objectContaining({
					request: expect.objectContaining({ startSeconds: 303.5, durationSeconds: 303 })
				}),
				expect.objectContaining({
					request: expect.objectContaining({ startSeconds: 603.5, durationSeconds: 5.5 })
				})
			]);
			const words = globalState.getSpeechClips.flatMap((subtitle) =>
				subtitle.alignmentMetadata!.words.map((word) => ({
					word: word.word,
					start: subtitle.startTime / 1000 + word.start
				}))
			);
			expect(words.map((word) => word.start)).toEqual([10, 308.9, 310.5, 609.9, 612]);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(globalState.getSpeechTrack.clips).toEqual([]);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(
				globalState.getSpeechClips.flatMap((subtitle) => subtitle.text.split(' '))
			).toHaveLength(5);
		}
	);

	test.each([0, 29, 601, 30.5, NaN, Infinity])(
		'rejects invalid batch duration %s before uploading',
		async (transcriptionBatchSeconds) => {
			await expect(
				transcribeProjectAudio(
					project,
					clip.id,
					{
						...globalState.settings!.speechToTextSettings,
						transcribeInBatches: true,
						transcriptionBatchSeconds
					},
					new AbortController().signal,
					vi.fn()
				)
			).rejects.toThrow(/between 30 and 600/);
			expect(invoke).not.toHaveBeenCalled();
		}
	);

	test('retries only the limited batch, honors Retry-After and never imports partial results', async () => {
		vi.useFakeTimers();
		clip.endTime = 75000;
		const existing = new SpeechClip(10000, 12000, 'Existing');
		track.clips = [existing];
		vi.mocked(invoke)
			.mockResolvedValueOnce({ words: [{ word: 'first', start: 1, end: 2 }] })
			.mockRejectedValueOnce('STT_HTTP_429:45')
			.mockResolvedValueOnce({ words: [{ word: 'second', start: 2, end: 3 }] })
			.mockResolvedValueOnce({ words: [{ word: 'last', start: 2, end: 3 }] });
		const onProgress = vi.fn();
		const pending = transcribeProjectAudio(
			project,
			clip.id,
			{
				...globalState.settings!.speechToTextSettings,
				transcribeInBatches: true,
				transcriptionBatchSeconds: 30
			},
			new AbortController().signal,
			onProgress,
			true
		);
		await vi.advanceTimersByTimeAsync(0);
		expect(invoke).toHaveBeenCalledTimes(2);
		expect(onProgress).toHaveBeenLastCalledWith('waiting', 30 / 65);
		expect(track.clips).toEqual([existing]);
		await vi.advanceTimersByTimeAsync(44999);
		expect(invoke).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1);
		await pending;
		expect(invoke).toHaveBeenCalledTimes(4);
		expect(vi.mocked(invoke).mock.calls[1]).toEqual(vi.mocked(invoke).mock.calls[2]);
		expect(globalState.getSpeechClips.map((subtitle) => subtitle.text)).toEqual([
			'first',
			'second',
			'last'
		]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSpeechClips[0].text).toBe('Existing');
	});

	test.each(['cancel', 'edit', 'switch'])(
		'stops before another paid request if %s happens while waiting after a rate limit',
		async (action) => {
			vi.useFakeTimers();
			vi.mocked(invoke).mockRejectedValue('STT_HTTP_429');
			const controller = new AbortController();
			const pending = transcribeProjectAudio(
				project,
				clip.id,
				{
					...globalState.settings!.speechToTextSettings,
					transcribeInBatches: true
				},
				controller.signal,
				vi.fn()
			);
			const rejection = expect(pending).rejects.toThrow();
			await vi.advanceTimersByTimeAsync(0);
			if (action === 'cancel') controller.abort();
			if (action === 'edit') clip.sourceStartTime = 7000;
			if (action === 'switch') globalState.currentProject = null;
			await vi.runAllTimersAsync();
			await rejection;
			expect(invoke).toHaveBeenCalledOnce();
			expect(track.clips).toEqual([]);
			expect(vi.getTimerCount()).toBe(0);
		}
	);

	test.each(['failure', 'cancel', 'silence'])(
		'handles a later batch ending with %s without losing or partially replacing existing subtitles',
		async (ending) => {
			clip.endTime = 75000;
			const existing = new SpeechClip(10000, 12000, 'Existing');
			track.clips = [existing];
			const controller = new AbortController();
			vi.mocked(invoke)
				.mockResolvedValueOnce({ words: [{ word: 'first', start: 1, end: 3 }] })
				.mockImplementationOnce(async () => {
					expect(track.clips).toEqual([existing]);
					if (ending === 'failure') throw 'STT_NETWORK';
					if (ending === 'cancel') controller.abort();
					return { words: [] };
				})
				.mockResolvedValueOnce({ words: [{ word: 'last', start: 2, end: 4 }] });
			const pending = transcribeProjectAudio(
				project,
				clip.id,
				{
					...globalState.settings!.speechToTextSettings,
					transcribeInBatches: true,
					transcriptionBatchSeconds: 30
				},
				controller.signal,
				vi.fn(),
				true
			);
			if (ending === 'silence') {
				await pending;
				expect(invoke).toHaveBeenCalledTimes(3);
				expect(globalState.getSpeechClips.map((subtitle) => subtitle.text)).toEqual([
					'first',
					'last'
				]);
			} else {
				await expect(pending).rejects.toThrow();
				expect(invoke).toHaveBeenCalledTimes(2);
				expect(track.clips).toEqual([existing]);
			}
		}
	);

	test.each([
		{ error: 'STT_HTTP_429', batches: true, calls: 4, message: /quota or rate limit/ },
		{ error: 'STT_HTTP_429:3600', batches: true, calls: 1, message: /quota or rate limit/ },
		{ error: 'STT_HTTP_429', batches: false, calls: 1, message: /quota or rate limit/ },
		{ error: 'STT_HTTP_401', batches: true, calls: 1, message: /valid API key/ },
		{ error: 'STT_SIZE', batches: true, calls: 1, message: /Enable batches or reduce/ }
	])(
		'limits retries and preserves subtitles on failure: $error, batches=$batches',
		async ({ error, batches, calls, message }) => {
			vi.useFakeTimers();
			const existing = new SpeechClip(10000, 12000, 'Existing');
			track.clips = [existing];
			vi.mocked(invoke).mockRejectedValue(error);
			const pending = transcribeProjectAudio(
				project,
				clip.id,
				{
					...globalState.settings!.speechToTextSettings,
					transcribeInBatches: batches
				},
				new AbortController().signal,
				vi.fn(),
				true
			);
			const rejection = expect(pending).rejects.toThrow(message);
			await vi.runAllTimersAsync();
			await rejection;
			expect(invoke).toHaveBeenCalledTimes(calls);
			expect(track.clips).toEqual([existing]);
		}
	);
});
