import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { TrackType } from '$lib/classes/enums';
import { AssetClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { AssetTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { VideoStyle } from '$lib/classes/styles';
import { attachEditor, detachEditor, getProjectSession } from '$lib/editor/session/projectSession';
import { recitationPlan } from '$lib/services/segmentation/audio';
import { mixDigest } from '$lib/services/segmentation/context';
import type { SegmentationSegment } from '$lib/services/segmentation/types';
import { computeWbwTimestampsForClips } from '$lib/services/segmentation/review';
import { applyTimelineEdit, planTimelineMove } from '$lib/editor/timeline/timelineEdits';
import {
	getAutoRealignStatus,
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

	it('calculates only the chosen passage and records the validated words in history', async () => {
		const { clip, project, history, audio } = fixture();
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
			words: recognized.words
		});
		expect(history.undo()).toBe(true);
		expect(clip.alignmentMetadata).toBeNull();
		expect(history.redo()).toBe(true);
		expect(clip.alignmentMetadata?.words).toEqual(recognized.words);
		detachEditor(project);
	});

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
