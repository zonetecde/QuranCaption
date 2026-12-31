import type { SegmentationDraft } from '$lib/services/segmentation/types';
import * as audioSources from '$lib/services/segmentation/audio';
import { applyPreloadSegmentsToProject } from '$lib/services/segmentation/run-preload';
import { runAutoSegmentationForProject } from '$lib/services/segmentation/run-segmentation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Category, Style, StylesData, VideoStyle } from '$lib/classes/styles';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Quran, Surah, Verse, Word } from '$lib/classes/quran/Quran';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { refreshSegmentationContextFromTrack } from '$lib/services/segmentation/context';
import {
	runAutoSegmentationFromImportedJson,
	runAutoSegmentationFromImportedJsonForProject
} from '$lib/services/segmentation/run-imported';

vi.mock('$lib/services/segmentation/audio', () => ({
	recitationPlan: () => ({ audios: [{ path: 'audio.mp3', start: 0, end: 1, offset: 0 }] }),
	getAutoSegmentationAudioInfo: () => ({
		filePath: 'audio.mp3',
		fileName: 'audio.mp3',
		clipCount: 2
	}),
	getAutoSegmentationAudioClips: () => [
		{ filePath: 'audio.mp3', startMs: 0, endMs: 10_000, sourceStartMs: 0 }
	]
}));
vi.mock('$lib/services/segmentation/audio-normalize.svelte', () => ({
	normalizeAudioForProject: vi.fn(async () => undefined)
}));

const payload = {
	audio_id: 'second-audio',
	segments: [
		{
			segment: 0,
			time_from: 1,
			time_to: 3,
			ref_from: '1:2:1',
			ref_to: '1:2:2',
			confidence: 0.99,
			words: [
				{ location: '1:2:1', start: 0, end: 1 },
				{ location: '1:2:2', start: 1, end: 2 }
			]
		}
	]
};

/**
 * Construit un projet avec un premier sous-titre aligné et une police personnalisée.
 * @returns {Project} Projet prêt à recevoir un second JSON.
 */
function createProject(): Project {
	const track = new SubtitleTrack();
	const clip = new SubtitleClip(0, 4999, 1, 1, 0, 1, 'original', [], true, true);
	clip.alignmentMetadata = {
		source: 'import',
		segment: 0,
		refFrom: '1:1:1',
		refTo: '1:1:2',
		matchedText: 'original',
		timeFrom: 0,
		timeTo: 4.999,
		words: [
			{ location: '1:1:1', start: 0, end: 2 },
			{ location: '1:1:2', start: 2, end: 4.999 }
		]
	};
	track.clips = [clip];
	const videoStyle = new VideoStyle();
	videoStyle.styles = [
		new StylesData('arabic', [
			new Category({
				id: 'text',
				styles: [new Style({ id: 'font-family', value: 'QPC2' })]
			})
		])
	];
	return new Project(
		new ProjectDetail('JSON import', 'reciter'),
		new ProjectContent(
			new Timeline([track, new AssetTrack(TrackType.Audio)]),
			[],
			undefined,
			videoStyle
		)
	);
}

describe('importing consecutive aligner JSON files', () => {
	const originalProject = globalState.currentProject;

	beforeEach(() => {
		initializeClassRegistry();
		const verses = [1, 2].map(
			(id) => new Verse(id, [new Word('a', 'a', 'a'), new Word('b', 'b', 'b')])
		);
		vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
		vi.spyOn(Quran, 'getVerse').mockImplementation(async (_surah, verse) => verses[verse - 1]);
		vi.spyOn(Quran, 'getVerseCount').mockReturnValue(2);
		vi.spyOn(Quran, 'getSurahs').mockReturnValue([new Surah(1, '', '', '', 2, '', '', verses)]);
		vi.spyOn(console, 'log').mockImplementation(() => undefined);
		globalState.currentProject = createProject();
		refreshSegmentationContextFromTrack(false, globalState.currentProject);
		ProjectHistoryManager.resetForCurrentProject();
	});

	afterEach(() => {
		ProjectHistoryManager.clear();
		globalState.currentProject = originalProject;
		vi.restoreAllMocks();
	});

	it.each(['api', 'local', 'import', 'default'] as const)(
		'handles long and short silence gaps before preview without moving words (%s)',
		async (mode) => {
			const project = globalState.currentProject!;
			const segments = [1, 7, 9.125].map((time_from, segment) => ({
				...structuredClone(payload.segments[0]),
				segment,
				time_from,
				time_to: time_from + 2
			}));
			const confirmDraft = vi.fn(async (_draft: SegmentationDraft) => true);
			const options = { confirmDraft, fillSilenceGaps: true, padLeftMs: 0, padRightMs: 0 };
			const result =
				mode === 'import' || mode === 'default'
					? await runAutoSegmentationFromImportedJson(
							project,
							{ segments },
							mode === 'default' ? { confirmDraft } : options
						)
					: await runAutoSegmentationForProject(project, options, mode, {
							providers: { [mode]: async () => ({ segments }) }
						});
			expect(result?.status).toBe('completed');
			const end = mode === 'default' ? 3000 : 7000;
			const expected = [
				{
					startTime: 1000,
					endTime: end,
					duration: end - 1000,
					alignmentMetadata: { timeTo: end / 1000, words: payload.segments[0].words }
				},
				{ startTime: 7000, endTime: mode === 'default' ? 9000 : 9125 },
				{ startTime: 9125, endTime: 11125 }
			];
			expect(confirmDraft.mock.calls[0][0].clips).toMatchObject(expected);
			expect(globalState.getSubtitleTrack.clips).toMatchObject(expected);
			expect(project.content.segmentationContext.alignedSegments[0].endMs).toBe(end);
		}
	);

	it.each(['api', 'local'] as const)(
		'keeps 100 subtitles when one %s word falls outside its segment',
		async (mode) => {
			const segments = Array.from({ length: 100 }, (_, i) => ({
				...structuredClone(payload.segments[0]),
				segment: i,
				time_from: i * 2,
				time_to: i * 2 + 2
			}));
			segments[49].words[1].location = '1:2:3';
			const confirmDraft = vi.fn(async () => true);
			const project = globalState.currentProject!;
			const result = await runAutoSegmentationForProject(project, { confirmDraft }, mode, {
				providers: { [mode]: async () => ({ segments }) }
			});

			expect(result).toMatchObject({
				status: 'completed',
				diagnostics: ['invalid_word_reference']
			});
			expect(confirmDraft).toHaveBeenCalledWith(expect.objectContaining({ rejected: [] }));
			const clips = globalState.getSubtitleTrack.clips;
			expect(clips).toHaveLength(100);
			expect(clips[49]).toMatchObject({
				verse: 2,
				needsWbwTimestampReview: true,
				alignmentMetadata: { words: [] }
			});
			expect(
				clips.filter((clip) => clip instanceof SubtitleClip && clip.needsWbwTimestampReview)
			).toHaveLength(1);
			expect(project.content.segmentationContext.alignedSegments[49].words).toEqual([]);
			expect(segments[49].words[1].location).toBe('1:2:3');
		}
	);

	it('keeps in-range omissions and repetitions for review without inventing words', async () => {
		const segment = payload.segments[0];
		const [first, second] = segment.words;
		const segments = [
			{ ...segment, has_missing_words: true, words: [first] },
			{
				...segment,
				segment: 1,
				time_from: 4,
				time_to: 7,
				has_repeated_words: true,
				words: [
					first,
					{ ...first, start: 1, end: 2, is_repetition: true },
					{ ...second, start: 2, end: 3 }
				]
			}
		];
		const result = await runAutoSegmentationForProject(globalState.currentProject!, {}, 'api', {
			providers: { api: async () => ({ segments }) }
		});
		expect(result?.status).toBe('completed');
		expect(globalState.getSubtitleTrack.clips).toMatchObject([
			{ needsCoverageReview: true, needsWbwTimestampReview: true },
			{ needsReview: true, needsWbwTimestampReview: true, startTime: 4000, endTime: 5000 },
			{ needsReview: true, needsWbwTimestampReview: true, startTime: 5000, endTime: 7000 }
		]);
		const stored = globalState.currentProject!.content.segmentationContext.alignedSegments;
		expect(stored.map((s) => s.words.map((word) => word.location))).toEqual([
			['1:2:1'],
			['1:2:1'],
			['1:2:1', '1:2:2']
		]);
	});

	it('shows rejected ranges and keeps the original track until the draft is accepted', async () => {
		const original = globalState.getSubtitleTrack.clips[0];
		const segment = payload.segments[0];
		const segments = [segment, { ...segment, time_from: 4, time_to: 6, ref_to: '1:200:1' }];
		const confirmDraft = vi.fn(async () => false);
		const result = await runAutoSegmentationForProject(
			globalState.currentProject!,
			{ confirmDraft },
			'api',
			{
				providers: { api: async () => ({ segments }) }
			}
		);
		expect(confirmDraft).toHaveBeenCalledWith(
			expect.objectContaining({
				clips: [expect.objectContaining({ verse: 2 })],
				rejected: [expect.objectContaining({ time_from: 4, ref_to: '1:200:1' })]
			})
		);
		expect(result?.status).toBe('cancelled');
		expect(globalState.getSubtitleTrack.clips).toEqual([original]);
	});

	it('isolates bad ranges from bad word times and reports each cause once', async () => {
		const segment = payload.segments[0];
		const invalid = { ...segment, ref_to: '1:1:1' };
		const segments = [invalid, invalid, { ...segment, words: [{ ...segment.words[0], end: 3 }] }];
		const result = await runAutoSegmentationForProject(globalState.currentProject!, {}, 'local', {
			providers: { local: async () => ({ segments }) }
		});
		expect(result).toMatchObject({
			status: 'completed',
			diagnostics: ['invalid_segment_reference', 'invalid_word_timing']
		});
		expect(globalState.getSubtitleTrack.clips).toMatchObject([
			{ needsWbwTimestampReview: true, alignmentMetadata: { words: [] } }
		]);
	});

	it('fills gaps when retiming existing subtitles from JSON', async () => {
		const track = globalState.getSubtitleTrack;
		track.clips.push(new SubtitleClip(5000, 8000, 1, 2, 0, 1, 'second', [], true, true));
		const first = track.clips[0] as SubtitleClip;
		const segment = payload.segments[0];
		const segments = [
			{
				...segment,
				time_from: 0,
				time_to: 4.999,
				ref_from: '1:1:1',
				ref_to: '1:1:2',
				words: first.alignmentMetadata!.words
			},
			{ ...segment, segment: 1, time_from: 7, time_to: 9 }
		];
		const result = await runAutoSegmentationFromImportedJson(
			globalState.currentProject!,
			{ segments },
			{
				subtitleApplicationMode: 'align',
				fillSilenceGaps: true
			}
		);
		expect(result?.status).toBe('completed');
		expect(track.clips).toMatchObject([
			{ id: first.id, startTime: 0, endTime: 7000 },
			{ startTime: 7000, endTime: 9000 }
		]);
	});

	it('leaves existing timings intact when no usable word remains for retiming', async () => {
		const original = globalState.getSubtitleTrack.clips[0];
		const segment = {
			...payload.segments[0],
			ref_from: '1:1:1',
			ref_to: '1:1:2'
		};
		const result = await runAutoSegmentationForProject(
			globalState.currentProject!,
			{ subtitleApplicationMode: 'align' },
			'api',
			{ providers: { api: async () => ({ segments: [segment] }) } }
		);
		expect(result).toMatchObject({ status: 'failed', diagnostics: ['invalid_word_reference'] });
		expect(globalState.getSubtitleTrack.clips[0]).toBe(original);
		expect(original).toMatchObject({
			alignmentMetadata: { words: [expect.anything(), expect.anything()] }
		});
	});

	it('distinguishes an empty response from an invalid time range without replacing subtitles', async () => {
		const original = globalState.getSubtitleTrack.clips[0];
		for (const segments of [[], [{ ...payload.segments[0], time_to: 1 }]]) {
			const result = await runAutoSegmentationForProject(globalState.currentProject!, {}, 'api', {
				providers: { api: async () => ({ segments }) }
			});
			expect(result).toMatchObject({
				status: 'failed',
				diagnostics: [segments.length ? 'invalid_segment_timing' : 'empty_response']
			});
			expect(globalState.getSubtitleTrack.clips[0]).toBe(original);
		}
	});

	it.each(['1:200:1', '114:286:1', '1:2:5', '1:1:1'])(
		'rejects invalid segment end %s without replacing existing subtitles',
		async (ref_to) => {
			const original = globalState.getSubtitleTrack.clips[0];
			const result = await runAutoSegmentationFromImportedJsonForProject(
				globalState.currentProject!,
				{
					segments: [{ ...payload.segments[0], ref_to }]
				}
			);
			expect(result?.status).toBe('failed');
			expect(globalState.getSubtitleTrack.clips).toEqual([original]);
		}
	);

	it('places bundled subtitles at the audio offset and replaces only confirmed overlaps', async () => {
		const project = globalState.currentProject!;
		const audio = project.content.timeline.getMediaTrack(TrackType.Audio);
		const clip = new AssetClip(6000, 16000, 1);
		audio.clips = [clip];
		vi.spyOn(audioSources, 'getAutoSegmentationAudioClips').mockReturnValue([
			{
				clipId: clip.id,
				filePath: 'a.mp3',
				fileName: 'a.mp3',
				startMs: 6000,
				endMs: 16000,
				sourceStartMs: 0
			}
		]);
		const confirmOverwrite = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
		const options = { audioTrackId: audio.id, audioClipId: clip.id, confirmOverwrite };
		const track = globalState.getSubtitleTrack;
		const original = track.clips[0];
		vi.spyOn(Quran, 'load').mockImplementationOnce(async () => {
			ProjectHistoryManager.track('add another audio', () => {
				audio.clips.push(new AssetClip(20000, 25000, 2));
			});
		});
		const result = await applyPreloadSegmentsToProject(project, payload, options);
		expect(result?.status).toBe('completed');
		expect(confirmOverwrite).not.toHaveBeenCalled();
		expect(track.clips).toMatchObject([
			original,
			{ startTime: 7000, endTime: 9000, audioClipId: clip.id }
		]);
		const added = track.clips[1];
		await applyPreloadSegmentsToProject(project, payload, options);
		expect(confirmOverwrite).toHaveBeenCalledWith(1);
		expect(track.clips).toEqual([original, added]);
		await applyPreloadSegmentsToProject(project, payload, options);
		expect(track.clips).toHaveLength(2);
		expect(track.clips[0]).toBe(original);
		expect(track.clips[1].id).not.toBe(added.id);
		const retained = [...track.clips];
		vi.spyOn(Quran, 'load').mockImplementationOnce(async () => {
			ProjectHistoryManager.track('remove source audio', () => {
				audio.clips = audio.clips.filter((item) => item.id !== clip.id);
			});
		});
		const cancelled = await applyPreloadSegmentsToProject(project, payload, options);
		expect(cancelled?.status).toBe('cancelled');
		expect(track.clips).toEqual(retained);
		expect(confirmOverwrite).toHaveBeenCalledTimes(2);
	});

	it('rejects a draft without modifying subtitles or uploading audio', async () => {
		const project = globalState.currentProject!;
		const original = globalState.getSubtitleTrack.clips[0];
		const confirmDraft = vi.fn(async () => false);
		const local = vi.fn(async () => ({
			...payload,
			segments: [{ ...payload.segments[0], words: payload.segments[0].words.slice(1) }]
		}));
		const result = await runAutoSegmentationForProject(project, { confirmDraft }, 'local', {
			providers: { local }
		});
		expect(confirmDraft).toHaveBeenCalledWith(
			expect.objectContaining({
				clips: [expect.objectContaining({ needsWbwTimestampReview: true })]
			})
		);
		expect(result?.status).toBe('cancelled');
		expect(globalState.getSubtitleTrack.clips).toEqual([original]);
	});

	it.each(['1:1:3', '1:3:1'])(
		'flags both sides of a high-confidence gap before %s',
		async (ref) => {
			vi.mocked(Quran.getVerseCount).mockReturnValue(3);
			vi.mocked(Quran.getVerse).mockImplementation(
				async (_, id) =>
					new Verse(
						id,
						Array.from({ length: 4 }, () => new Word('a', 'a', 'a'))
					)
			);
			const segments = ['1:1:1', ref].map((location, i) => ({
				segment: i,
				time_from: i,
				time_to: i + 1,
				ref_from: location,
				ref_to: location,
				confidence: 0.99,
				words: [{ location, start: 0, end: 1 }]
			}));
			const result = await runAutoSegmentationForProject(globalState.currentProject!, {}, 'local', {
				providers: { local: async () => ({ segments }) }
			});
			expect(result?.status).toBe('completed');
			expect(globalState.getSubtitleTrack.clips).toHaveLength(2);
			for (const clip of globalState.getSubtitleTrack.clips) {
				expect(clip).toMatchObject({ needsCoverageReview: true, needsReview: false });
			}
		}
	);

	it('applies a fake local provider without remote enrichment and restores the original on undo', async () => {
		const project = globalState.currentProject!;
		const original = globalState.getSubtitleTrack.clips[0];
		const onProgress = vi.fn();
		const api = vi.fn();
		const local = vi.fn(async () => ({ segments: [{ ...payload.segments[0], words: [] }] }));
		const result = await runAutoSegmentationForProject(
			project,
			{ includeWbwTimestamps: true },
			'local',
			{
				providers: { local, api },
				onProgress
			}
		);
		expect(result?.status).toBe('completed');
		expect(local).toHaveBeenCalledOnce();
		expect(api).not.toHaveBeenCalled();
		expect(onProgress.mock.calls.flat()).toEqual([0, 100]);
		expect(project.content.segmentationContext.source).toBe('local');
		expect(globalState.getSubtitleTrack.clips).not.toContain(original);
		await ProjectHistoryManager.undo();
		expect(globalState.getSubtitleTrack.clips).toEqual([original]);
		expect(project.content.segmentationContext.source).not.toBe('local');
	});

	it('stops preparing the other segments when a local segmentation is canceled', async () => {
		const project = globalState.currentProject!;
		const original = globalState.getSubtitleTrack.clips[0];
		const controller = new AbortController();
		vi.mocked(Quran.getVerse).mockImplementationOnce(async (_surah, verse) => {
			controller.abort();
			return new Verse(verse, [new Word('a', 'a', 'a'), new Word('b', 'b', 'b')]);
		});
		const segment = payload.segments[0];
		const result = await runAutoSegmentationForProject(project, {}, 'local', {
			providers: {
				local: async () => ({
					segments: [segment, { ...segment, time_from: 4, time_to: 6 }]
				})
			},
			signal: controller.signal
		});
		expect(result?.status).toBe('cancelled');
		expect(Quran.getVerse).toHaveBeenCalledOnce();
		expect(globalState.getSubtitleTrack.clips).toEqual([original]);
	});

	it.each(['abort', 'edit', 'switch'])(
		'discards late provider responses after %s',
		async (action) => {
			const project = globalState.currentProject!;
			const track = globalState.getSubtitleTrack;
			const original = track.clips[0];
			const controller = new AbortController();
			const local = vi.fn(async () => {
				if (action === 'abort') controller.abort();
				else if (action === 'edit')
					ProjectHistoryManager.track('edit', () => {
						original.endTime -= 50;
					});
				else globalState.currentProject = createProject();
				return payload;
			});
			const result = await runAutoSegmentationForProject(project, {}, 'local', {
				providers: { local },
				signal: controller.signal
			});
			expect(local).toHaveBeenCalledOnce();
			expect(result?.status).toBe('cancelled');
			expect(track.clips).toEqual([original]);
			expect(globalState.getSubtitleTrack.clips).toHaveLength(1);
		}
	);

	it('binds only the audio occurrences of the selected analysis track', async () => {
		const project = globalState.currentProject!;
		const timeline = project.content.timeline;
		const musicTrack = timeline.getMediaTrack(TrackType.Audio);
		const music = new AssetClip(0, 10000, 1);
		musicTrack.clips.push(music);
		const recitationTrack = new AssetTrack(TrackType.Audio);
		const recitation = new AssetClip(500, 3000, 2);
		recitation.sourceStartTime = 5000;
		recitationTrack.clips.push(recitation);
		timeline.tracks.push(recitationTrack);
		const provenance = vi.spyOn(audioSources, 'getAutoSegmentationAudioClips').mockReturnValue([
			{
				clipId: recitation.id,
				filePath: 'recitation.mp3',
				fileName: 'recitation.mp3',
				startMs: 500,
				endMs: 3000,
				sourceStartMs: 5000
			}
		]);
		const result = await runAutoSegmentationFromImportedJsonForProject(project, payload, {
			audioTrackId: recitationTrack.id
		});
		expect(result?.status).toBe('completed');
		expect(provenance).toHaveBeenCalledWith(project, 0, recitationTrack.id);
		const subtitle = globalState.getSubtitleTrack.clips.find(
			(clip) => clip instanceof SubtitleClip
		);
		expect(subtitle?.audioClipId).toBe(recitation.id);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips[0].audioClipId).toBeNull();
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(subtitle?.audioClipId).toBe(recitation.id);
	});

	it('keeps existing clips and shifts new cues with WBW while leaving the gap empty', async () => {
		const project = globalState.currentProject!;
		const original = globalState.getSubtitleTrack.clips[0];
		const before = original.toJSON();
		const result = await runAutoSegmentationFromImportedJsonForProject(project, payload, {
			subtitleApplicationMode: 'append'
		});
		expect(result?.status).toBe('completed');
		const track = globalState.getSubtitleTrack;
		expect(track.clips).toHaveLength(2);
		const [kept, imported] = track.clips;
		expect(kept).toBe(original);
		expect(kept.toJSON()).toEqual(before);
		expect(track.getCurrentClip(5500)).toBeNull();
		expect(imported).toMatchObject({
			startTime: 6000,
			endTime: 8000,
			alignmentMetadata: { timeFrom: 6, timeTo: 8, words: payload.segments[0].words }
		});
		expect(project.content.segmentationContext).toMatchObject({
			audioId: null,
			alignedSegments: [
				expect.objectContaining({ clipId: original.id, startMs: 0, endMs: 4999 }),
				expect.objectContaining({ clipId: imported.id, startMs: 6000, endMs: 8000 })
			]
		});
		expect(
			project.content.videoStyle.getStylesOfTarget('arabic').findStyle('font-family')?.value
		).toBe('QPC2');
	});

	it('supports undo and redo of an append as one import operation', async () => {
		const before = globalState.getSubtitleTrack.clips[0].toJSON();
		await runAutoSegmentationFromImportedJson(globalState.currentProject!, payload, {
			subtitleApplicationMode: 'append'
		});
		expect(globalState.getSubtitleTrack.clips).toHaveLength(2);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips.map((clip) => clip.toJSON())).toEqual([before]);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips).toHaveLength(2);
		expect(globalState.getSubtitleTrack.clips[1]).toMatchObject({ startTime: 6000, endTime: 8000 });
	});

	it('continues to replace existing subtitles by default', async () => {
		await runAutoSegmentationFromImportedJsonForProject(globalState.currentProject!, payload);
		expect(globalState.getSubtitleTrack.clips).toHaveLength(1);
		expect(globalState.getSubtitleTrack.getCurrentClip(500)).toBeNull();
		expect(globalState.getSubtitleTrack.clips[0]).toMatchObject({ startTime: 1000, endTime: 3000 });
	});

	it('imports onto an empty track without adding an offset', async () => {
		globalState.getSubtitleTrack.clips = [];
		await runAutoSegmentationFromImportedJsonForProject(globalState.currentProject!, payload, {
			subtitleApplicationMode: 'append'
		});
		expect(globalState.getSubtitleTrack.clips[0]).toMatchObject({ startTime: 1000, endTime: 3000 });
	});

	it('keeps usable entries from a bare JSON array and shows broken rows before applying', async () => {
		const segment = payload.segments[0];
		const confirmDraft = vi.fn(async () => true);
		const result = await runAutoSegmentationFromImportedJsonForProject(
			globalState.currentProject!,
			JSON.stringify([null, segment, { ...segment, time_from: ' ' }, { time_from: 7 }]),
			{ confirmDraft }
		);
		expect(result).toMatchObject({
			status: 'completed',
			diagnostics: ['invalid_segment_timing']
		});
		expect(confirmDraft).toHaveBeenCalledWith(
			expect.objectContaining({ rejected: [{ segment: 1 }, { segment: 3 }, { segment: 4 }] })
		);
		expect(globalState.getSubtitleTrack.clips).toHaveLength(1);
		expect(globalState.getSubtitleTrack.clips[0]).toMatchObject({ startTime: 1000, endTime: 3000 });
	});

	it('leaves the track intact when an entire JSON import lacks times', async () => {
		const original = globalState.getSubtitleTrack.clips[0];
		const result = await runAutoSegmentationFromImportedJsonForProject(
			globalState.currentProject!,
			{ segments: [{ time_to: 5 }, null] }
		);
		expect(result).toMatchObject({ status: 'failed', diagnostics: ['invalid_segment_timing'] });
		expect(globalState.getSubtitleTrack.clips).toEqual([original]);
	});

	it('keeps existing subtitles when the appended JSON contains no usable segments', async () => {
		const original = globalState.getSubtitleTrack.clips[0];
		const result = await runAutoSegmentationFromImportedJsonForProject(
			globalState.currentProject!,
			{
				segments: [{ ...payload.segments[0], error: 'Invalid alignment' }]
			},
			{ subtitleApplicationMode: 'append' }
		);
		expect(result?.status).toBe('failed');
		expect(globalState.getSubtitleTrack.clips).toEqual([original]);
	});
});
