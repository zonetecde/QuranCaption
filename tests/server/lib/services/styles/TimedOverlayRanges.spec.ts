import { describe, expect, it } from 'vitest';

import {
	appendTimedOverlayRange,
	normalizeTimedOverlayRanges,
	updateTimedOverlayRange
} from '$lib/services/styles/TimedOverlayRanges';

describe('TimedOverlayRanges', () => {
	it('can preserve range order for timeline editing', () => {
		expect(
			normalizeTimedOverlayRanges(
				[
					{ startTime: 2_000, endTime: 3_000 },
					{ startTime: 0, endTime: 500 }
				],
				false
			)
		).toEqual([
			{ startTime: 2_000, endTime: 3_000 },
			{ startTime: 0, endTime: 500 }
		]);
	});

	it('allows edited ranges to overlap their neighbors', () => {
		const ranges = [
			{ startTime: 0, endTime: 1_000 },
			{ startTime: 2_000, endTime: 3_000 }
		];

		expect(updateTimedOverlayRange(ranges, 0, 'endTime', 2_500)).toEqual([
			{ startTime: 0, endTime: 2_500 },
			{ startTime: 2_000, endTime: 3_000 }
		]);
		expect(updateTimedOverlayRange(ranges, 1, 'startTime', 500)).toEqual([
			{ startTime: 0, endTime: 1_000 },
			{ startTime: 500, endTime: 3_000 }
		]);
	});

	it('appends a new appearance after the last range', () => {
		expect(appendTimedOverlayRange([{ startTime: 0, endTime: 1_000 }])).toEqual([
			{ startTime: 0, endTime: 1_000 },
			{ startTime: 2_000, endTime: 5_000 }
		]);
	});
});
