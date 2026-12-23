import { describe, expect, it } from 'vitest';

import {
	getSubtitleImageCaptureTimings,
	excludeTimeRanges,
	getRecitationRangesForExport,
	mapTimeToExportRanges
} from '$lib/services/export/exportRanges';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';

it('merges a long ordered recitation without changing clip order', () => {
	const clips = Array.from(
		{ length: 6000 },
		(_, i) => new SubtitleClip(i * 2000, i * 2000 + 1000, 1, 1, 0, 0, 'a', [], true, true)
	);
	expect(getRecitationRangesForExport(clips, 0, 12000000, 3000, 350)).toEqual([
		{ start: 0, end: 11999350 }
	]);
	expect(clips[0].startTime).toBe(0);
});

describe('excludeTimeRanges', () => {
	it('removes multiple overlapping ranges from retained export segments', () => {
		expect(
			excludeTimeRanges(
				[
					{ start: 1000, end: 5000 },
					{ start: 7000, end: 9000 }
				],
				[
					{ start: 0, end: 1500 },
					{ start: 3000, end: 4000 },
					{ start: 3500, end: 7500 }
				]
			)
		).toEqual([
			{ start: 1500, end: 3000 },
			{ start: 7500, end: 9000 }
		]);
	});
});

describe('recitation export timeline', () => {
	it('maps source timestamps after removed silence', () => {
		const clips = [
			new SubtitleClip(1000, 3000, 1, 1, 0, 0, 'a', [], true, true),
			new SubtitleClip(7000, 9000, 1, 2, 0, 0, 'b', [], true, true)
		];
		const ranges = getRecitationRangesForExport(clips, 0, 10_000, 3000, 350);

		expect(ranges).toEqual([
			{ start: 650, end: 3350 },
			{ start: 6650, end: 9350 }
		]);
		expect(mapTimeToExportRanges(7000, ranges)).toBe(3050);
	});

	it('keeps short silences in a single range', () => {
		const clips = [
			new SubtitleClip(1000, 3000, 1, 1, 0, 0, 'a', [], true, true),
			new SubtitleClip(5000, 7000, 1, 2, 0, 0, 'b', [], true, true)
		];

		expect(getRecitationRangesForExport(clips, 0, 8000, 3000, 350)).toEqual([
			{ start: 650, end: 7350 }
		]);
	});
});

describe('subtitle image capture range', () => {
	it('captures overlapping subtitles in timeline order at their actual end minus 1 ms', () => {
		const clips = [
			{ startTime: 4000, endTime: 6000 },
			{ startTime: 0, endTime: 1000 },
			{ startTime: 900, endTime: 2000 },
			{ startTime: 2000, endTime: 4000 },
			{ startTime: 5000, endTime: 7000 }
		];
		expect(getSubtitleImageCaptureTimings(clips, 1000, 5000)).toEqual([1999, 3999, 5999]);
		expect(clips[0].startTime).toBe(4000);
		expect(getSubtitleImageCaptureTimings(clips, 5000, 1000)).toEqual([]);
		expect(getSubtitleImageCaptureTimings(clips, 1000, 1000)).toEqual([]);
	});

	it('ignores empty clips and keeps sub-millisecond captures inside the subtitle', () => {
		expect(
			getSubtitleImageCaptureTimings(
				[
					{ startTime: 1000, endTime: 1000 },
					{ startTime: 2000, endTime: 1999 },
					{ startTime: 3000, endTime: 3000.5 }
				],
				0,
				4000
			)
		).toEqual([3000]);
		expect(getSubtitleImageCaptureTimings([], 0, 4000)).toEqual([]);
	});
});

it('does not turn a gap touching two clips into recitation', () => {
	const clips = [
		new SubtitleClip(0, 1000, 1, 1, 0, 0, 'a', [], true, true),
		new SubtitleClip(3000, 4000, 1, 2, 0, 0, 'b', [], true, true)
	];
	expect(getRecitationRangesForExport(clips, 1000, 3000, 3000, 350)).toEqual([]);
});
