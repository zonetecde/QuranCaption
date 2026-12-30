import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { Project } from '$lib/classes/project/Project';
import { Quran, Verse, Word } from '$lib/classes/quran/Quran';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { TrackType } from '$lib/classes/enums';
import { AssetClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { AssetTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { Category, Style, StylesData, VideoStyle } from '$lib/classes/styles';
import { attachEditor, detachEditor, getProjectSession } from '$lib/editor/session/projectSession';
import { runAutoSegmentationForProject } from '$lib/services/segmentation/run-segmentation';
import { RIWAYAH_OPTIONS } from '$lib/services/quran/RiwayahProvider';
import * as tilawa from '$lib/services/segmentation/tilawa';
import { supportsLocalSegmentation } from '$lib/services/segmentation/local-word-timing';
import { recitationPlan } from '$lib/services/segmentation/audio';
import { mixDigest } from '$lib/services/segmentation/context';
import type { SegmentationSegment } from '$lib/services/segmentation/types';
import {
	applyManualWordTimings,
	computeWbwTimestampsForClips
} from '$lib/services/segmentation/review';
import {
	applyTimelineEdit,
	bindTimelineSubtitles,
	planTimelineMove,
	unbindTimelineSubtitles
} from '$lib/editor/timeline/timelineEdits';
import {
	canRestoreWordTimings,
	getAutoRealignStatus,
	restoreWordTimings,
	handleWordTimingHistory
} from '$lib/services/segmentation/auto-realign.svelte';

vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));

const recognized = {
	words: [
		{ location: '1:1:1', start: 0.1, end: 0.37 },
		{ location: '1:1:2', start: 0.42, end: 0.93 }
	]
};

const continuous = [recognized.words[0], { ...recognized.words[1], start: 0.37 }];

/** Monte une récitation locale et un sous-titre au milieu d'un flux rogné.
 * @returns {object} Pistes, clip, projet et journal de l'éditeur de test.
 */
function fixture() {
	const track = new SubtitleTrack();
	const audio = new AssetTrack(TrackType.Audio);
	const asset = new Asset();
	asset.filePath = 'fixture.wav';
	const source = new AssetClip(3000, 10000, asset.id);
	source.sourceStartTime = 500;
	audio.clips = [source];
	const clip = new SubtitleClip(5000, 6000, 1, 1, 0, 1, 'بِسْمِ اللَّهِ', [], false, false);
	clip.audioClipId = audio.clips[0].id;
	track.clips = [clip];
	const project = new Project(
		new ProjectDetail('Local timings', 'Reciter'),
		new ProjectContent(new Timeline([track, audio]), [asset], undefined, new VideoStyle())
	);
	const { history } = getProjectSession(project);
	attachEditor(project, () => undefined);
	return { clip, project, history, audio, track, source };
}

/** Borne l'impact du moteur natif aux échanges IPC du test.
 * @param {() => object | Promise<object>} [answer] Réponse du moteur forcé.
 * @returns {void} Installe l'IPC simulée.
 */
function nativeTiming(answer: () => object | Promise<object> = () => recognized): void {
	vi.mocked(invoke).mockImplementation(async (command) => {
		switch (command) {
			case 'recitation_engine_status':
				return { state: 'ready' };
			case 'recitation_engine_word_alignment_available':
				return true;
			case 'begin_segmentation_operation':
				return 17;
			case 'align_quran_words_local':
				return answer();
			case 'cancel_segmentation_operation':
				return undefined;
			default:
				throw new Error('Unexpected IPC ' + command);
		}
	});
}

afterEach(() => {
	vi.resetAllMocks();
	vi.useRealTimers();
});

describe('local word timing', () => {
	it('routes a targeted correction to Tilawa with the exact clip window', async () => {
		const { project, clip } = fixture();
		vi.mocked(invoke).mockResolvedValue({ state: 'ready' });
		const worker = vi.spyOn(tilawa, 'runTilawa').mockResolvedValue({
			words: recognized.words.map((w) => ({ ...w, word: '', vowels: [], score: 1 }))
		});
		try {
			expect(await computeWbwTimestampsForClips([clip], { localModel: 'Tilawa' })).toEqual({
				enriched: 1,
				total: 1
			});
			expect(clip.alignmentMetadata?.words).toMatchObject(continuous);
			expect(invoke).toHaveBeenCalledExactlyOnceWith('tilawa_status');
			expect(worker).toHaveBeenCalledWith(expect.anything(), expect.any(AbortSignal), {
				words: ['1:1:1', '1:1:2'],
				startMs: 5000,
				endMs: 6000
			});
		} finally {
			worker.mockRestore();
			detachEditor(project);
		}
	});

	it.each([
		{
			mode: 'replace',
			stop: false,
			mark: '',
			ranges: [
				[5875, 8000],
				[8000, 10000]
			]
		},
		{ mode: 'replace', stop: true, mark: '', ranges: [[5875, 10000]] },
		{
			mode: 'replace',
			stop: true,
			mark: 'ۚ',
			ranges: [
				[5875, 8000],
				[8000, 10000]
			]
		},
		{ mode: 'align', stop: false, mark: '', ranges: [[5875, 8250]] }
	] as const)(
		'previews local margins and splits for $mode, stop=$stop, mark=$mark',
		async ({ mode, stop, mark, ranges }) => {
			initializeClassRegistry();
			const { project, history, track, clip } = fixture();
			vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
			vi.spyOn(Quran, 'getVerse').mockResolvedValue(
				new Verse(
					1,
					['a', 'b' + mark, 'c', 'd'].map((word) => new Word(word, word, word))
				)
			);
			const segment = {
				segment: 1,
				ref_from: '1:1:1',
				ref_to: '1:1:4',
				time_from: 6,
				time_to: 9.9,
				words: [0, 1, 2, 3].map((start) => ({
					location: `1:1:${start + 1}`,
					start: start === 1 || start === 3 ? start + 0.2 : start,
					end: Math.min(start + 1, 3.9)
				}))
			};
			vi.mocked(invoke).mockResolvedValue({ segments: [segment] });
			const confirmDraft = vi.fn(async () => true);
			try {
				const result = await runAutoSegmentationForProject(
					project,
					{
						subtitleApplicationMode: mode,
						padLeftMs: 125,
						padRightMs: 250,
						maxWords: stop ? 3 : 2,
						requireStopSign: stop,
						confirmDraft
					},
					'local',
					{ headless: true, overwriteExistingSubtitles: true }
				);
				expect(result).toMatchObject({ status: 'completed', segmentsApplied: ranges.length });
				expect(confirmDraft).toHaveBeenCalledWith(
					expect.objectContaining({
						clips: ranges.map(([startTime, endTime]) =>
							expect.objectContaining({ startTime, endTime })
						)
					})
				);
				const stored = project.content.segmentationContext.alignedSegments;
				expect(stored.map(({ startMs, endMs }) => [startMs, endMs])).toEqual(ranges);
				expect(stored[0].words[0].start).toBeCloseTo(0.125);
				for (const { words } of stored) {
					expect(words[1].start).toBe(words[0].end);
					expect(words[0].end).toBeCloseTo(words[0].start + 1);
				}
				if (ranges.length === 2) {
					expect(stored[0].refTo).toBe('1:1:2');
					expect(stored[1].refFrom).toBe('1:1:3');
					expect(stored[1].words[0].start).toBe(0);
				}
				expect(invoke).toHaveBeenCalledExactlyOnceWith(
					'segment_quran_audio_local',
					expect.any(Object)
				);
				expect(history.undo()).toBe(true);
				expect(track.clips.map((c) => c.id)).toEqual([clip.id]);
			} finally {
				vi.restoreAllMocks();
				detachEditor(project);
			}
		}
	);

	it.each(RIWAYAH_OPTIONS.filter((r) => r !== 'Hafs'))(
		'aligns existing %s words locally without enabling full segmentation',
		async (reading) => {
			const { project, clip, track } = fixture();
			const style = new Style({ id: 'riwayah', value: reading, valueType: 'select' });
			const styles = new StylesData('arabic', [new Category({ id: 'general', styles: [style] })]);
			project.content.videoStyle.styles = [styles];
			nativeTiming();
			try {
				expect(supportsLocalSegmentation(project, false)).toBe(false);
				expect(await computeWbwTimestampsForClips([clip])).toEqual({ enriched: 1, total: 1 });
				expect(invoke).toHaveBeenCalledWith(
					'align_quran_words_local',
					expect.objectContaining({ words: ['1:1:1', '1:1:2'] })
				);
				expect(clip.alignmentMetadata?.words).toEqual(continuous);
				expect(style.value).toBe(reading);
				style.value = 'Hafs';
				const other = clip.cloneWithTimes(7000, 8000);
				track.clips.push(other);
				styles.overrides[other.id] = { riwayah: reading };
				expect(supportsLocalSegmentation(project, true)).toBe(false);
				expect(await computeWbwTimestampsForClips([other])).toEqual({ enriched: 1, total: 1 });
			} finally {
				detachEditor(project);
			}
		}
	);

	it.each(['unknown'])('skips unsupported %s subtitles in a mixed batch', async (reading) => {
		const { project, clip, track } = fixture();
		const other = clip.cloneWithTimes(7000, 8000);
		track.clips.push(other);
		const style = new Style({ id: 'riwayah', value: reading, valueType: 'select' });
		const styles = new StylesData('arabic', [new Category({ id: 'general', styles: [style] })]);
		project.content.videoStyle.styles = [styles];
		nativeTiming();
		try {
			expect(await computeWbwTimestampsForClips([clip])).toEqual({ enriched: 0, total: 1 });
			expect(
				await runAutoSegmentationForProject(project, { riwayah: 'hafs' }, 'local', {
					headless: true,
					overwriteExistingSubtitles: true
				})
			).toMatchObject({ status: 'failed' });
			expect(invoke).not.toHaveBeenCalled();
			style.value = 'Hafs';
			styles.overrides[clip.id] = { riwayah: reading };
			expect(
				await runAutoSegmentationForProject(
					project,
					{ subtitleApplicationMode: 'align' },
					'local',
					{ headless: true, overwriteExistingSubtitles: true }
				)
			).toMatchObject({ status: 'failed' });
			expect(invoke).not.toHaveBeenCalled();
			expect(await computeWbwTimestampsForClips([clip, other])).toEqual({
				enriched: 1,
				total: 2
			});
			expect(clip.alignmentMetadata).toBeNull();
			expect(other.alignmentMetadata?.source).toBe('local');
		} finally {
			detachEditor(project);
		}
	});

	it.each(['debounce', 'result'])('defers the %s until the outer edit ends', async (phase) => {
		const { project, history, clip } = fixture();
		vi.useFakeTimers();
		nativeTiming(() => {
			if (phase === 'result') history.begin('independent');
			return recognized;
		});
		history.onChange = (event) => {
			if (event) handleWordTimingHistory(project, event, true);
		};
		try {
			history.track('resize', () => clip.setEndTime(6200));
			if (phase === 'debounce') history.begin('independent');
			await vi.advanceTimersByTimeAsync(400);
			expect(getAutoRealignStatus(clip)).toBe('computing');
			expect(clip.alignmentMetadata).toBeNull();
			history.begin('nested');
			history.commit();
			await vi.advanceTimersByTimeAsync(1);
			expect(clip.alignmentMetadata).toBeNull();
			if (phase === 'result') history.cancel();
			else history.commit();
			await vi.advanceTimersByTimeAsync(10);
			expect(clip.alignmentMetadata?.timeTo).toBe(6.2);
			expect(
				vi.mocked(invoke).mock.calls.filter(([name]) => name === 'align_quran_words_local')
			).toHaveLength(1);
			expect(history.undo()).toBe(true);
			expect(clip.alignmentMetadata).toBeNull();
			expect(clip.endTime).toBe(6200);
		} finally {
			detachEditor(project);
		}
	});

	it.each(['unbind', 'move'] as const)('preserves word timings on audio %s', async (action) => {
		const { clip, project, track, source, history } = fixture();
		const second = clip.cloneWithTimes(7000, 8000);
		second.audioClipId = source.id;
		track.clips.push(second);
		nativeTiming();
		try {
			await computeWbwTimestampsForClips([clip, second]);
			const words = clip.alignmentMetadata!.words;
			history.onChange = (event) => {
				if (event) handleWordTimingHistory(project, event, true);
			};
			if (action === 'unbind') {
				expect(unbindTimelineSubtitles(project, source.id)).toBe(true);
				expect(clip.audioClipId).toBeNull();
				expect(getAutoRealignStatus(clip)).toBe('idle');
				expect(bindTimelineSubtitles(project, [source.id, clip.id, second.id])).toBe(true);
			} else {
				expect(
					await applyTimelineEdit(project, planTimelineMove(project, source.id, [], 4250))
				).toBe(true);
				expect(clip.alignmentMetadata!.timeFrom).toBe(6.25);
				expect(second.alignmentMetadata!.timeFrom).toBe(8.25);
			}
			expect(clip.alignmentMetadata!.words).toEqual(words);
			expect(getAutoRealignStatus(clip)).toBe('idle');
			expect(getAutoRealignStatus(second)).toBe('idle');
			expect(history.undo()).toBe(true);
			expect(clip.alignmentMetadata!.timeFrom).toBe(5);
			expect(history.redo()).toBe(true);
			expect(getAutoRealignStatus(clip)).toBe('idle');
		} finally {
			detachEditor(project);
		}
	});

	it.each(['restore', 'expire', 'failure', 'resize'])(
		'handles manual timings after a move: %s',
		async (action) => {
			const { clip, project, history } = fixture();
			vi.useFakeTimers();
			nativeTiming(() => (action === 'failure' ? { words: [] } : recognized));
			const words = [{ ...recognized.words[0], start: 0.07 }, recognized.words[1]];
			try {
				expect(applyManualWordTimings(project, clip, words)).toBe(true);
				history.onChange = (event) => {
					if (event) handleWordTimingHistory(project, event, true);
				};
				if (action === 'resize') {
					history.track('resize', () => clip.setEndTime(6200));
					expect(getAutoRealignStatus(clip)).toBe('idle');
					return;
				}
				await applyTimelineEdit(project, planTimelineMove(project, clip.id, [], 4500));
				expect(canRestoreWordTimings(clip)).toBe(false);
				await vi.advanceTimersByTimeAsync(500);
				if (action === 'failure') {
					expect(clip.wbwTimestampsManuallyEdited).toBe(true);
					expect(clip.alignmentMetadata?.words).toEqual(words);
					expect(canRestoreWordTimings(clip)).toBe(false);
					return;
				}
				expect(clip.wbwTimestampsManuallyEdited).toBe(false);
				expect(clip.alignmentMetadata?.words).not.toEqual(words);
				expect(canRestoreWordTimings(clip)).toBe(true);
				if (action === 'expire') await vi.advanceTimersByTimeAsync(5000);
				restoreWordTimings(clip);
				expect(canRestoreWordTimings(clip)).toBe(false);
				expect(clip.startTime).toBe(4500);
				expect(clip.wbwTimestampsManuallyEdited).toBe(action === 'restore');
				if (action === 'restore') expect(clip.alignmentMetadata?.words).toEqual(words);
			} finally {
				detachEditor(project);
			}
		}
	);

	it.each([4500, 3900])('realigns only subtitles affected by a move to %i ms', async (start) => {
		const { clip, project, track, history } = fixture();
		const left = new SubtitleClip(3000, 4000, 1, 1, 0, 0, 'بِسْمِ', [], false, false);
		const right = new SubtitleClip(6500, 7400, 1, 1, 1, 1, 'اللَّهِ', [], false, false);
		// Un décalage d'introduction peut laisser un résidu de virgule flottante.
		right.endTime = 3800.005 + 6252;
		track.clips = [left, clip, right];
		history.onChange = (event) => {
			if (event) handleWordTimingHistory(project, event, true);
		};
		try {
			expect(await applyTimelineEdit(project, planTimelineMove(project, clip.id, [], start))).toBe(
				true
			);
			expect(getAutoRealignStatus(clip)).toBe('computing');
			expect(getAutoRealignStatus(right)).toBe('idle');
			const previous = track.clips[0] as SubtitleClip;
			expect(previous.endTime).toBe(Math.min(4000, start));
			expect(getAutoRealignStatus(previous)).toBe(start < 4000 ? 'computing' : 'idle');
		} finally {
			detachEditor(project);
		}
	});

	it.each(['Uthmani', 'Indopak', 'Tajweed', 'Minimal Quran'])(
		'records the chosen Hafs passage with the %s mushaf',
		async (mushaf) => {
			const { clip, project, history, audio } = fixture();
			const styles = [
				new Style({ id: 'riwayah', value: 'Hafs', valueType: 'select' }),
				new Style({ id: 'mushaf-style', value: mushaf, valueType: 'select' })
			];
			project.content.videoStyle.styles = [
				new StylesData('arabic', [new Category({ id: 'general', styles })])
			];
			nativeTiming();
			expect(await computeWbwTimestampsForClips([clip])).toEqual({ enriched: 1, total: 1 });
			expect(invoke).toHaveBeenCalledWith(
				'align_quran_words_local',
				expect.objectContaining({
					startMs: 5000,
					endMs: 6000,
					words: ['1:1:1', '1:1:2'],
					plan: expect.objectContaining({
						audios: [expect.objectContaining({ id: audio.clips[0].id, offset: 0.5 })]
					})
				})
			);
			expect(clip.alignmentMetadata).toMatchObject({
				source: 'local',
				timeFrom: 5,
				timeTo: 6,
				words: continuous
			});
			expect(history.undo()).toBe(true);
			expect(clip.alignmentMetadata).toBeNull();
			expect(history.redo()).toBe(true);
			expect(clip.alignmentMetadata?.words).toEqual(continuous);
			detachEditor(project);
		}
	);

	it.each(['edited', 'closed', 'audio'] as const)(
		'discards the reply after the target is %s',
		async (change) => {
			const { clip, project, history, source } = fixture();
			let release!: (result: typeof recognized) => void;
			nativeTiming(() => new Promise((resolve) => (release = resolve)));
			const pending = computeWbwTimestampsForClips([clip]);
			await vi.waitFor(() => expect(release).toBeTypeOf('function'));
			if (change === 'closed') detachEditor(project);
			else
				history.track('edit source', () => {
					if (change === 'edited') clip.startWordIndex = 1;
					else source.sourceStartTime = 200;
				});
			release(recognized);
			expect(await pending).toEqual({ enriched: 0, total: 1 });
			expect(clip.alignmentMetadata).toBeNull();
			detachEditor(project);
		}
	);

	it.each([true, false])(
		'uses an existing QUD session only when its mix still matches (%s)',
		async (matches) => {
			const { clip, project } = fixture();
			nativeTiming();
			const native = vi.mocked(invoke).getMockImplementation()!;
			project.content.segmentationContext = {
				...project.content.segmentationContext,
				source: 'api',
				audioId: 'earlier-session',
				mix: {
					digest: matches ? await mixDigest(recitationPlan(project).audios) : 'older-audio',
					trackId: undefined
				}
			};
			vi.mocked(invoke).mockImplementation(async (command, args) => {
				if (command !== 'get_segmentation_mfa_timestamps_session') return native(command, args);
				const { segments } = args as { segments: SegmentationSegment[] };
				return {
					segments: [
						{ ...segments[0], words: recognized.words.map((word) => ({ ...word, word: 'بل' })) }
					]
				};
			});
			expect(await computeWbwTimestampsForClips([clip])).toEqual({ enriched: 1, total: 1 });
			expect(clip.alignmentMetadata?.source).toBe(matches ? 'api' : 'local');
			expect(clip.alignmentMetadata?.words).toMatchObject(continuous);
			expect(project.content.segmentationContext.alignedSegments[0].words).toMatchObject(
				continuous
			);
			expect(recognized.words[1].start).toBe(0.42);
			expect(
				vi
					.mocked(invoke)
					.mock.calls.filter(([name]) => name === 'get_segmentation_mfa_timestamps_session')
			).toHaveLength(matches ? 1 : 0);
			expect(
				vi.mocked(invoke).mock.calls.filter(([name]) => name === 'align_quran_words_local')
			).toHaveLength(matches ? 0 : 1);
			detachEditor(project);
		}
	);

	it.each(['unrelated', 'audio', 'cancel'] as const)(
		'rechecks Cloud replies after an overlapping %s edit',
		async (change) => {
			const { project, clip, history, source } = fixture();
			const abort = new AbortController();
			project.content.segmentationContext = {
				...project.content.segmentationContext,
				source: 'api',
				audioId: 'session',
				mix: { digest: await mixDigest(recitationPlan(project).audios), trackId: undefined }
			};
			nativeTiming();
			const native = vi.mocked(invoke).getMockImplementation()!;
			vi.mocked(invoke).mockImplementation(async (command, args) => {
				if (command !== 'get_segmentation_mfa_timestamps_session') return native(command, args);
				history.begin('gesture');
				if (change === 'audio') source.sourceStartTime = 250;
				else clip.bookmarked = true;
				const { segments } = args as { segments: SegmentationSegment[] };
				return {
					segments: [
						{ ...segments[0], words: recognized.words.map((word) => ({ ...word, word: 'بل' })) }
					]
				};
			});
			try {
				const pending = computeWbwTimestampsForClips([clip], {
					signal: abort.signal,
					allowLocal: () => false
				});
				await vi.waitFor(() => expect(history.inTransaction).toBe(true));
				expect(clip.alignmentMetadata).toBeNull();
				if (change === 'cancel') abort.abort();
				history.commit();
				expect((await pending).enriched).toBe(change === 'unrelated' ? 1 : 0);
				if (change === 'unrelated') {
					expect(clip.alignmentMetadata?.source).toBe('api');
					expect(history.undo()).toBe(true);
					expect(clip.bookmarked).toBe(true);
				}
				expect(clip.alignmentMetadata).toBeNull();
			} finally {
				detachEditor(project);
			}
		}
	);

	it.each(['ready', 'cancelled', 'edited', 'closed'])(
		'revalidates after installation (%s)',
		async (outcome) => {
			const { project, clip, history } = fixture();
			vi.mocked(invoke).mockResolvedValue({ state: 'missing' });
			const prepareLocal = vi.fn(async () => {
				nativeTiming();
				if (outcome === 'edited') history.track('resize', () => clip.setEndTime(6200));
				if (outcome === 'closed') detachEditor(project);
				return outcome !== 'cancelled';
			});
			try {
				const result = await computeWbwTimestampsForClips([clip], { prepareLocal });
				expect(prepareLocal).toHaveBeenCalledTimes(1);
				expect(result.enriched).toBe(outcome === 'ready' ? 1 : 0);
				expect(
					vi.mocked(invoke).mock.calls.filter(([name]) => name === 'align_quran_words_local')
				).toHaveLength(result.enriched);
			} finally {
				detachEditor(project);
			}
		}
	);

	it('preserves manual timing and flags an incomplete automatic result', async () => {
		const { clip, project } = fixture();
		nativeTiming(() => ({ words: recognized.words.slice(0, 1) }));
		clip.wbwTimestampsManuallyEdited = true;
		expect(await computeWbwTimestampsForClips([clip])).toEqual({ enriched: 0, total: 1 });
		expect(invoke).not.toHaveBeenCalled();
		clip.wbwTimestampsManuallyEdited = false;
		expect(await computeWbwTimestampsForClips([clip])).toEqual({ enriched: 0, total: 1 });
		expect(clip.alignmentMetadata).toBeNull();
		expect(clip.needsWbwTimestampReview).toBe(true);
		detachEditor(project);
	});

	it('debounces two edits and aligns the new bounds once when automatic timing is enabled', async () => {
		const { clip, project, history } = fixture();
		nativeTiming();
		vi.useFakeTimers();
		history.onChange = (event) => {
			if (event) handleWordTimingHistory(project, event, true);
		};
		history.track('edit end', () => clip.setEndTime(6100));
		history.track('edit end again', () => clip.setEndTime(6200));
		await vi.advanceTimersByTimeAsync(400);
		expect(
			vi.mocked(invoke).mock.calls.filter(([command]) => command === 'align_quran_words_local')
		).toHaveLength(1);
		expect(clip.alignmentMetadata?.timeTo).toBe(6.2);
		detachEditor(project);
	});
});
it.each(['edit', 'resize', 'unchanged', 'style', 'disabled'])(
	'requests local alignment only for relevant edits: %s',
	async (mode) => {
		initializeClassRegistry();
		const { project, history, clip, track } = fixture();
		vi.useFakeTimers();
		nativeTiming();
		const verse = new Verse(
			1,
			['one', 'two', 'three', 'four'].map((w) => new Word(w, w, w))
		);
		history.onChange = (event) => {
			if (event) handleWordTimingHistory(project, event, mode !== 'disabled');
		};
		try {
			if (mode === 'unchanged') expect(await track.editSubtitle(clip, verse, 0, 1, 1)).toBe(true);
			else if (mode === 'style')
				history.track('paint', () => {
					clip.arabicInlineStyleRuns = [
						{ startWordIndex: 0, endWordIndex: 0, bold: true, italic: false, underline: false }
					];
				});
			else if (mode === 'edit' || mode === 'disabled')
				expect(await track.editSubtitle(clip, verse, 0, 2, 1)).toBe(true);
			else history.track('resize', () => clip.setEndTime(6200));

			await vi.advanceTimersByTimeAsync(800);

			expect(
				vi.mocked(invoke).mock.calls.filter((c) => c[0] === 'align_quran_words_local')
			).toHaveLength(['edit', 'resize'].includes(mode) ? 1 : 0);
		} finally {
			detachEditor(project);
		}
	}
);
