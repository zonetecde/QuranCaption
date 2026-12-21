import { describe, expect, it } from 'vitest';
import {
	clampTimelineZoom,
	fitTimeline,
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

it('fits two hours with no captions below the normal zoom floor', () => {
	const fit = fitTimeline(320, 7200000, []);
	expect(fit.zoom).toBeCloseTo(0.04);
	expect(fit.scrollX).toBe(0);
	expect(timeToPixels(7200000, fit.zoom)).toBeCloseTo(288);
});
it('keeps silence between captions and extends the viewport to the selected bounds', () => {
	const clips = [
		{ startTime: 30000, endTime: 40000 },
		{ startTime: 85000, endTime: 90000 }
	];
	expect(fitTimeline(632, 120000, clips)).toEqual({ zoom: 10, scrollX: 284 });
	expect(fitTimeline(832, 120000, clips, 20000, 100000)).toEqual({ zoom: 10, scrollX: 184 });
});
