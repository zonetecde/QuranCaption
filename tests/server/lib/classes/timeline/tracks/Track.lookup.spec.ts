import { describe, expect, it } from 'vitest';

import {
	AssetClip,
	Clip,
	SubtitleClip,
	PredefinedSubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { TrackType } from '$lib/classes/enums';
import { SubtitleTrack, Track } from '$lib/classes/timeline/tracks';

let nextClipId = 1;

/**
 * Creates a minimal generic clip with deterministic IDs for lookup tests.
 *
 * @param {number} startTime Clip start time in milliseconds.
 * @param {number} endTime Clip end time in milliseconds.
 * @returns {Clip} Created clip.
 */
function createClip(startTime: number, endTime: number): Clip {
	const clip = new Clip(startTime, endTime, 'Asset');
	clip.id = nextClipId++;
	return clip;
}

/**
 * Creates a minimal Quran subtitle with deterministic IDs.
 *
 * @param {number} startTime Clip start time in milliseconds.
 * @param {number} endTime Clip end time in milliseconds.
 * @param {number} verse Verse number.
 * @returns {SubtitleClip} Created subtitle clip.
 */
function createSubtitle(startTime: number, endTime: number, verse: number): SubtitleClip {
	const clip = new SubtitleClip(
		startTime,
		endTime,
		1,
		verse,
		0,
		0,
		`Verse ${verse}`,
		[],
		true,
		true
	);
	clip.id = nextClipId++;
	return clip;
}

describe('Track lookup helpers', () => {
	it('resolves and preserves a progressive image zoom over the visible duration', () => {
		const clip = new AssetClip(2000, 12000, 42);
		expect(clip.getImageZoomScale(7000, 2000, 10000)).toBe(1);
		clip.animateImageZoom = true;
		expect(clip.getImageZoomScale(1000, 2000, 10000)).toBe(1);
		expect(clip.getImageZoomScale(7000, 2000, 10000)).toBe(1.25);
		expect(clip.getImageZoomScale(15000, 2000, 10000)).toBe(1.5);
		clip.imageZoomEnd = 2;
		expect(clip.getImageZoomScale(7000, 2000, 10000)).toBe(1.5);
		expect(clip.getImageZoomScale(12000, 2000, 10000)).toBe(2);
		const reopened = AssetClip.fromJSON(clip.toJSON()) as AssetClip;
		expect(reopened.animateImageZoom).toBe(true);
		expect(reopened.imageZoomEnd).toBe(2);
		expect(reopened.getImageZoomScale(15000, 0, 30000)).toBe(1.5);
		expect(reopened.getImageZoomScale(15000, 0, 0)).toBe(1);
		const legacy = clip.toJSON();
		delete legacy.imageZoomEnd;
		expect((AssetClip.fromJSON(legacy) as AssetClip).imageZoomEnd).toBe(1.5);
	});

	it('finds the closest marked subtitles on either side of the cursor', () => {
		const earlierMarked = createSubtitle(1000, 1999, 1);
		earlierMarked.needsCoverageReview = true;
		const unmarked = createSubtitle(2000, 2999, 2);
		unmarked.needsReview = false;
		const nextMarked = createSubtitle(3000, 3999, 3);
		nextMarked.needsReview = true;
		nextMarked.hasBeenVerified = true;
		const laterMarked = createSubtitle(4000, 4999, 4);
		laterMarked.needsWbwTimestampReview = true;
		const track = new SubtitleTrack();
		track.clips = [laterMarked, unmarked, earlierMarked, nextMarked];

		expect(track.getNextMarkedClip(1500)).toBe(laterMarked);
		expect(track.getNextMarkedClip(3000)).toBe(laterMarked);
		expect(track.getNextMarkedClip(5000)).toBeNull();
		expect(track.getPreviousMarkedClip(3500)).toBe(earlierMarked);
		expect(track.getPreviousMarkedClip(3000)).toBe(earlierMarked);
		expect(track.getPreviousMarkedClip(1000)).toBeNull();
	});

	it('keeps derived IndoPak text out of serialized subtitle clips', () => {
		const clip = new SubtitleClip(0, 1000, 1, 1, 0, 1, 'Uthmani text', [], true, true);

		expect(clip.toJSON()).toMatchObject({ text: 'Uthmani text' });
		expect(clip.toJSON()).not.toHaveProperty('indopakText');
		expect(clip.toJSON()).not.toHaveProperty('isHydratingIndopakText');
	});

	it('loads legacy IndoPak text without saving it again', () => {
		const clip = createSubtitle(0, 999, 1);
		const restored = SubtitleClip.fromJSON({
			...clip.toJSON(),
			indopakText: 'Legacy IndoPak text'
		}) as SubtitleClip;

		expect(restored).not.toHaveProperty('indopakText');
		expect(restored).not.toHaveProperty('isHydratingIndopakText');
		expect(restored.toJSON()).not.toHaveProperty('indopakText');
	});

	it('preserves the source offset of trimmed asset clips', () => {
		const clip = new AssetClip(500, 1500, 42);
		clip.sourceStartTime = 750;

		const restored = AssetClip.fromJSON(clip.toJSON()) as AssetClip;

		expect(restored.sourceStartTime).toBe(750);
		expect(restored.duration).toBe(1000);
	});

	it('defaults old asset clips to the start of their source', () => {
		const clip = new AssetClip(0, 1000, 42);
		const serialized = clip.toJSON();
		delete serialized.sourceStartTime;

		const restored = AssetClip.fromJSON(serialized) as AssetClip;

		expect(restored.sourceStartTime).toBe(0);
	});

	it('finds one clip from the same source at the same timeline and source bounds', () => {
		const video = new AssetClip(500, 1500, 42);
		video.sourceStartTime = 250;
		const aligned = AssetClip.fromJSON(video.toJSON()) as AssetClip;
		aligned.id = nextClipId++;
		const shifted = new AssetClip(501, 1501, 42);
		shifted.sourceStartTime = 250;
		const otherSource = new AssetClip(500, 1500, 43);
		otherSource.sourceStartTime = 250;
		const differentOffset = new AssetClip(500, 1500, 42);
		const differentEnd = new AssetClip(500, 1499, 42);
		differentEnd.sourceStartTime = 250;
		const track = new Track(TrackType.Audio);
		track.clips = [shifted, otherSource, differentOffset, differentEnd, aligned];

		expect(track.getAlignedAssetClip(video)).toBe(aligned);

		aligned.loopUntilAudioEnd = true;
		expect(track.getAlignedAssetClip(video)).toBeNull();

		aligned.loopUntilAudioEnd = false;
		track.clips.push(AssetClip.fromJSON(aligned.toJSON()) as AssetClip);
		expect(track.getAlignedAssetClip(video)).toBeNull();
	});

	it('preserves individual asset clip volume and defaults legacy clips to 100%', () => {
		const clip = new AssetClip(0, 1000, 42);
		clip.volumePercent = 35;

		const restored = AssetClip.fromJSON(clip.toJSON()) as AssetClip;
		const legacyData = clip.toJSON();
		delete legacyData.volumePercent;
		const legacy = AssetClip.fromJSON(legacyData) as AssetClip;

		expect(restored.volumePercent).toBe(35);
		expect(legacy.volumePercent).toBe(100);
	});

	it('finds the current clip at inclusive start and end boundaries', () => {
		const first = createClip(0, 1000);
		const second = createClip(1500, 2000);
		const track = new Track(TrackType.Video);
		track.clips = [first, second];

		expect(track.getCurrentClip(0)).toBe(first);
		expect(track.getCurrentClip(1000)).toBe(first);
		expect(track.getCurrentClip(1001)).toBeNull();
		expect(track.getCurrentClip(1499)).toBeNull();
		expect(track.getCurrentClip(1500)).toBe(second);
	});

	it('returns every active audio clip when sub-tracks overlap', () => {
		const main = createClip(0, 2_000);
		const effect = createClip(500, 1_000);
		const track = new Track(TrackType.Audio);
		track.clips = [main, effect];

		expect(track.getCurrentClip(750)).toBe(main);
		expect(track.getCurrentClips(750)).toEqual([main, effect]);
		expect(track.getCurrentClip(1_500)).toBe(main);
	});

	it('keeps zero-duration image clips addressable at their exact time', () => {
		const imageClip = createClip(5000, 5000);
		const track = new Track(TrackType.Video);
		track.clips = [imageClip];

		expect(track.getCurrentClip(4999)).toBeNull();
		expect(track.getCurrentClip(5000)).toBe(imageClip);
		expect(track.getCurrentClip(5001)).toBeNull();
	});

	it('extracts clips that overlap a visible range with their indexes', () => {
		const first = createClip(0, 999);
		const second = createClip(1000, 1999);
		const third = createClip(3000, 3999);
		const track = new Track(TrackType.Video);
		track.clips = [first, second, third];

		expect(track.getClipsInRange(1500, 3200)).toEqual([
			{ clip: second, clipIndex: 1 },
			{ clip: third, clipIndex: 2 }
		]);
	});

	it('falls back to linear time lookup when clips are not sorted', () => {
		const lateClip = createClip(3000, 3999);
		const earlyClip = createClip(0, 999);
		const track = new Track(TrackType.Video);
		track.clips = [lateClip, earlyClip];

		expect(track.getCurrentClip(500)).toBe(earlyClip);
	});

	it('builds visual merge groups by walking adjacent clips only', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		const third = createSubtitle(2000, 2999, 3);
		first.setVisualMerge('group-a', 'both');
		second.setVisualMerge('group-a', 'both');

		const track = new SubtitleTrack();
		track.clips = [first, second, third];

		expect(track.getVisualMergeGroupForClipId(second.id)).toMatchObject({
			groupId: 'group-a',
			mode: 'both',
			clips: [first, second],
			firstClip: first,
			lastClip: second,
			startTime: 0,
			endTime: 1999
		});
	});

	it('rejects visual merge groups that are no longer contiguous', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1500, 2499, 2);
		first.setVisualMerge('group-b', 'arabic');
		second.setVisualMerge('group-b', 'arabic');

		const track = new SubtitleTrack();
		track.clips = [first, second];

		expect(track.getCurrentClip(1250)).toBeNull();

		expect(track.getVisualMergeGroupForClipId(first.id)).toBeNull();
		expect(track.getVisualMergeGroupForClipId(second.id)).toBeNull();
	});
});

describe('SubtitleTrack.getCurrentSurah', () => {
	it('retains the previous surah in gaps and predefined clips and falls forward before the first verse', () => {
		const track = new SubtitleTrack();
		const intro = new PredefinedSubtitleClip(0, 100, 'Basmala');
		track.clips = [intro];
		expect(track.getCurrentSurah(50)).toBe(-1);
		const first = createSubtitle(110, 307.49, 1);
		const next = createSubtitle(309.01, 500, 1);
		next.surah = 4;
		const last = createSubtitle(1000, 1500, 1);
		last.surah = 112;
		track.clips = [intro, first, next, new PredefinedSubtitleClip(550, 750, 'Basmala'), last];
		expect(
			[50, 105, 250, 308, 400, 650, 900, 1200, 2000].map((t) => track.getCurrentSurah(t))
		).toEqual([1, 1, 1, 1, 4, 4, 4, 112, 112]);
	});
});
