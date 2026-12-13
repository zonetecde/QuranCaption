import { describe, expect, it } from 'vitest';
import {
	absoluteAt,
	durationBetween,
	firstFrameAtOrAfter,
	frameRate,
	frameTime,
	rangesDuration,
	relativeSeconds,
	relativeTo,
	sourceAt,
	sourceMs,
	timelineAtSource,
	timelineMs,
	toMs,
	toSeconds,
	wordOffsetSeconds,
	wordTimeMs
} from '$lib/core/time';
import { WordTiming } from '$lib/core/WordTiming';

describe('project time', () => {
	it('keeps the document, clip and source origins distinct after a trim', () => {
		const origin = timelineMs(86_400_000.123);
		const time = absoluteAt(origin, relativeSeconds(0.001234));
		expect(toMs(time)).toBe(86_400_001.357);
		expect(toSeconds(durationBetween(origin, time))).toBe(0.001234);
		expect(toMs(sourceAt(sourceMs(123.456), relativeTo(time, origin)))).toBe(124.69);
		expect(toMs(relativeTo(origin, time))).toBe(-1.234);
		expect(() => timelineMs(Infinity)).toThrow(RangeError);
		expect(() => timelineMs(Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
	});

	it('keeps sub-millisecond word boundaries in a long recitation', () => {
		const timeFrom = 86_400.000123;
		const words = [{ location: '1:1:1', start: 0, end: 0.001234 }];
		const clip = {
			surah: 1,
			verse: 1,
			startWordIndex: 0,
			endWordIndex: 1,
			alignmentMetadata: { timeFrom, words }
		};
		const split = WordTiming.getNearestWordBoundarySplitCandidate(clip, 86_400_001);
		expect(split?.splitTimeMs).toBe(wordTimeMs(timeFrom, words[0].end));
		expect(split?.splitTimeMs).toBe(86_400_001.357);
		for (const location of ['1:2:1', '1:1:5', '1:1:1:2']) {
			words[0].location = location;
			expect(WordTiming.getNearestWordBoundarySplitCandidate(clip, 86_400_001)).toBeNull();
		}
	});

	it('accumulates cuts in microseconds on the same clock as the encoded frames', () => {
		const ranges = Array.from({ length: 10_000 }, (_, i) => ({
			start: 86_400_000 + i,
			end: 86_400_000 + i + 0.123
		}));
		expect(toMs(rangesDuration(ranges))).toBe(1230);
	});

	it.each([23.976, 29.97, 59.94, 30, 25.125])('round-trips the frame grid at %s fps', (fps) => {
		const rate = frameRate(fps);
		for (const n of [1, 2, 3_000_001, 3_000_002]) {
			const time = frameTime(n, rate);
			expect(firstFrameAtOrAfter(time, rate)).toBe(n);
			expect(firstFrameAtOrAfter(timelineMs(toMs(time) + 0.001), rate)).toBe(n + 1);
		}
	});

	it('samples NTSC rates from frame zero without rounding the rate or accumulating steps', () => {
		const rate = frameRate(29.97);
		expect(rate).toEqual({ fps: 30000, fpsDenominator: 1001 });
		expect(rate).toEqual(frameRate(30000 / 1001));
		expect(toSeconds(frameTime(3_000_000, rate))).toBe(100_100);
		expect(frameTime(3_000_000, rate)).toBe(frameTime(6_000_000, frameRate(59.94)));
		expect(frameTime(3_000_000, rate)).toBe(frameTime(2_400_000, frameRate(23.976)));
	});
});

it('places a source timestamp exactly on a trimmed clip, even on a long timeline', () => {
	const origin = timelineMs(28_800_000.123);
	const first = sourceMs(3500.25);
	const word = sourceMs(4000.75);
	const placed = timelineAtSource(word, first, origin);
	expect(toMs(placed)).toBe(28_800_500.623);
	expect(sourceAt(first, relativeTo(placed, origin))).toBe(word);
	expect(wordOffsetSeconds(toMs(placed), toMs(origin))).toBe(0.5005);
});
