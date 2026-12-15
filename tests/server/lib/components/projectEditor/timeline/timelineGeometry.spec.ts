import { describe, expect, it } from 'vitest';
import {
	clampTimelineZoom,
	pixelsToTime,
	timeToPixels,
	timelineRanges
} from '$lib/editor/timeline/timelineGeometry';

describe('timeline geometry', () => {
	it.each([76, 180])('round-trips the ruler, playhead and clips with a %i px header', (header) => {
		for (const zoom of [0.2, 10.01, 27.5, 100]) {
			const position = timeToPixels(216738, zoom, header);
			expect(pixelsToTime(position, zoom, header)).toBeCloseTo(216738);
			expect(pixelsToTime(-zoom, zoom)).toBe(-1000);
		}
	});

	it('bounds the last wheel step and pinch extremes', () => {
		expect(clampTimelineZoom(0.25 - 0.75)).toBe(0.2);
		expect(clampTimelineZoom(135)).toBe(100);
		expect(clampTimelineZoom(10)).toBe(10.01);
	});

	it('moves thumbnails continuously without invalidating the entire clip window', () => {
		const a = timelineRanges(2160, 390, 76, 20, 1_000_000);
		const b = timelineRanges(2180, 390, 76, 20, 1_000_000);
		expect(b.start - a.start).toBe(1000);
		expect(b.end - a.end).toBe(1000);
		expect([b.first, b.last]).toEqual([a.first, a.last]);
		expect(a.first).toBeLessThan(a.start);
		expect(a.last).toBeGreaterThan(a.end);
		expect(timelineRanges(0, 1280, 180, 5, 120000)).toEqual({
			start: 0,
			end: 120000,
			first: 0,
			last: 120000
		});
	});
});
