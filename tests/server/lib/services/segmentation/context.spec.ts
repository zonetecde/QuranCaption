import { describe, expect, it } from 'vitest';

import {
	buildStoredAlignedSegment,
	buildSubtitleAlignmentMetadata,
	closeWordGaps,
	createEmptySegmentationContext,
	filterWordsForVerse,
	getSegmentWords,
	splitWordsAtReferenceReset
} from '$lib/services/segmentation/context';
import {
	type SegmentationSegment,
	type SegmentationWordTimestamp
} from '$lib/services/segmentation/types';

// ---------------------------------------------------------------------------
// createEmptySegmentationContext
// ---------------------------------------------------------------------------
describe('createEmptySegmentationContext', () => {
	it('returns a context with all fields null/empty', () => {
		const ctx = createEmptySegmentationContext();
		expect(ctx.audioId).toBeNull();
		expect(ctx.source).toBeNull();
		expect(ctx.effectiveMode).toBeNull();
		expect(ctx.modelName).toBeNull();
		expect(ctx.device).toBeNull();
		expect(ctx.includeWbwTimestamps).toBe(false);
		expect(ctx.alignedSegments).toEqual([]);
	});
});

it('extends following words to the left and keeps shared pronunciations together', () => {
	const words = [
		{ location: '1:1:1', start: 0.1, end: 0.3 },
		{ location: '1:1:2', start: 0.5, end: 0.7 },
		{ location: '1:1:3', start: 0.5, end: 0.7 },
		{ location: '1:1:4', start: 0.9, end: 1.2 }
	];
	const result = closeWordGaps(words, 'api');
	expect(result.map((word) => word.start)).toEqual([0.1, 0.3, 0.3, 0.7]);
	expect(result.map((word) => word.end)).toEqual([0.3, 0.7, 0.7, 1.2]);
	expect(closeWordGaps(result, 'local')).toEqual(result);
	expect(closeWordGaps(words, 'import')).toBe(words);
	expect(words[1].start).toBe(0.5);
});

// ---------------------------------------------------------------------------
// filterWordsForVerse
// ---------------------------------------------------------------------------
describe('filterWordsForVerse', () => {
	const words: SegmentationWordTimestamp[] = [
		{ location: '1:1:1', start: 0, end: 0.3 },
		{ location: '1:1:2', start: 0.3, end: 0.6 },
		{ location: '1:2:1', start: 0.6, end: 0.9 }
	];

	it('keeps only words belonging to the given surah:verse', () => {
		expect(filterWordsForVerse(words, 1, 1)).toEqual([
			{ location: '1:1:1', start: 0, end: 0.3 },
			{ location: '1:1:2', start: 0.3, end: 0.6 }
		]);
	});

	it('returns empty array when no match', () => {
		expect(filterWordsForVerse(words, 99, 1)).toEqual([]);
	});

	it('returns empty for empty input', () => {
		expect(filterWordsForVerse([], 1, 1)).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// splitWordsAtReferenceReset
// ---------------------------------------------------------------------------
describe('splitWordsAtReferenceReset', () => {
	it('splits a repeated verse passage into monotonic word groups', () => {
		const words: SegmentationWordTimestamp[] = [
			...Array.from({ length: 7 }, (_, index) => ({
				location: `2:156:${index + 1}`,
				start: index,
				end: index + 1
			})),
			...Array.from({ length: 6 }, (_, index) => ({
				location: `2:156:${index + 5}`,
				start: index + 7,
				end: index + 8
			}))
		];

		expect(
			splitWordsAtReferenceReset(words).map((group) => group.map((word) => word.location))
		).toEqual([
			['2:156:1', '2:156:2', '2:156:3', '2:156:4', '2:156:5', '2:156:6', '2:156:7'],
			['2:156:5', '2:156:6', '2:156:7', '2:156:8', '2:156:9', '2:156:10']
		]);
	});

	it('keeps a monotonic passage in one group', () => {
		const words: SegmentationWordTimestamp[] = [
			{ location: '2:156:1', start: 0, end: 1 },
			{ location: '2:156:2', start: 1, end: 2 }
		];

		expect(splitWordsAtReferenceReset(words)).toEqual([words]);
	});
});

// ---------------------------------------------------------------------------
// getSegmentWords
// ---------------------------------------------------------------------------
describe('getSegmentWords', () => {
	it('maps segment words to normalized format', () => {
		const segment: SegmentationSegment = {
			segment: 1,
			words: [
				{ location: '1:1:1', start: 0, end: 0.5, word: 'test' },
				{ location: '1:1:2', start: 0.5, end: 1.0 }
			]
		};
		expect(getSegmentWords(segment)).toEqual([
			{ location: '1:1:1', start: 0, end: 0.5, word: 'test' },
			{ location: '1:1:2', start: 0.5, end: 1.0, word: undefined }
		]);
	});

	it('returns empty array when no words', () => {
		expect(getSegmentWords({})).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// buildSubtitleAlignmentMetadata
// ---------------------------------------------------------------------------
describe('buildSubtitleAlignmentMetadata', () => {
	const segment: SegmentationSegment = {
		segment: 1,
		time_from: 1.5,
		time_to: 3.0,
		ref_from: '112:1:1',
		ref_to: '112:1:4',
		matched_text: 'test',
		special_type: undefined
	};

	const words: SegmentationWordTimestamp[] = [{ location: '112:1:1', start: 0, end: 0.3 }];

	it('builds metadata from a valid segment', () => {
		const meta = buildSubtitleAlignmentMetadata('api', segment, words);
		expect(meta).not.toBeNull();
		expect(meta!.source).toBe('api');
		expect(meta!.segment).toBe(1);
		expect(meta!.refFrom).toBe('112:1:1');
		expect(meta!.refTo).toBe('112:1:4');
		expect(meta!.words).toEqual(words);
	});

	it('returns null when segment index is missing', () => {
		const meta = buildSubtitleAlignmentMetadata('local', {}, words);
		expect(meta).toBeNull();
	});

	it('returns null when refFrom is empty', () => {
		const meta = buildSubtitleAlignmentMetadata(
			'local',
			{ segment: 1, time_from: 0, time_to: 1, ref_from: '', ref_to: '' },
			words
		);
		expect(meta).toBeNull();
	});
});

// ---------------------------------------------------------------------------
// buildStoredAlignedSegment
// ---------------------------------------------------------------------------
describe('buildStoredAlignedSegment', () => {
	const segment: SegmentationSegment = {
		segment: 2,
		ref_from: '112:1:1',
		ref_to: '112:1:4',
		matched_text: 'test',
		special_type: 'Basmala'
	};

	const words: SegmentationWordTimestamp[] = [{ location: '112:1:1', start: 0, end: 0.3 }];

	it('builds a stored segment from valid input', () => {
		const stored = buildStoredAlignedSegment(10, 'Subtitle', 500, 2000, segment, words);
		expect(stored).not.toBeNull();
		expect(stored!.clipId).toBe(10);
		expect(stored!.type).toBe('Subtitle');
		expect(stored!.startMs).toBe(500);
		expect(stored!.endMs).toBe(2000);
		expect(stored!.segment).toBe(2);
		expect(stored!.specialType).toBe('Basmala');
	});

	it('returns null when segment index is missing', () => {
		expect(buildStoredAlignedSegment(1, 'Subtitle', 0, 100, {}, words)).toBeNull();
	});
});
