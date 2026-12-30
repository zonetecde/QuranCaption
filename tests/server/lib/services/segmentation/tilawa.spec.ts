import { describe, expect, it } from 'vitest';
import { loadReferenceIndex, type PhonemeEvidence, type ReferenceAssetV6 } from '@tilawa/core';
import { readFileSync } from 'node:fs';
import { getVerseWordCount, validQuranAlignment } from '$lib/core/quran';
import {
	alignTilawa,
	tilawaIndex,
	tilawaSegments
} from '$lib/services/segmentation/tilawa-alignment';
import { maddIntervals } from '$lib/services/segmentation/madd';
import { invalidTimings } from '$lib/services/segmentation/quality';

describe('Tilawa', () => {
	const index = {
		ids: new Map([
			['1:1:1', 0],
			['1:1:2', 1]
		]),
		words: [
			{ location: '1:1:1', word: 'بَاب', phones: 'بāب' },
			{ location: '1:1:2', word: 'ب', phones: 'ب' }
		],
		alphabet: ['ب', 'ā']
	};
	const evidence: PhonemeEvidence[] = [
		{
			frameMs: 40,
			inventory: 'test',
			phonemes: [],
			posteriors: {
				k: 1,
				startFrame: 0,
				nFrames: 8,
				ids: [0, 1, 2, 2, 2, 1, 0, 1],
				probs: Array(8).fill(1)
			}
		}
	];
	it('maps every Hafs verse to the editor including the two joined words', () => {
		const reference = JSON.parse(
			readFileSync('node_modules/@tilawa/core/assets/ref-v6-45.json', 'utf8')
		);
		const { words } = tilawaIndex(loadReferenceIndex(reference as ReferenceAssetV6));
		const ends = words.filter((w, i) => !words[i + 1] || words[i + 1].location.endsWith(':1'));
		expect(ends).toHaveLength(6236);
		expect(
			ends.filter((w) => {
				const [s, a, n] = w.location.split(':').map(Number);
				return getVerseWordCount(s, a) !== n;
			})
		).toEqual([]);
	});
	it('recovers the first word before lock and preserves absolute vowel times', () => {
		const start = { surah: 1, ayah: 1, word: 1 },
			end = { ...start, word: 2 };
		const candidate = { word: end, span: { start, end }, confidence: 1, cost: 0, per: 0 };
		const words = alignTilawa(index, evidence, [{ candidate, time: 0.31 }], 0.32, 0);
		expect(words.map((w) => w.location)).toEqual(['1:1:1', '1:1:2']);
		const [segment] = tilawaSegments(words);
		expect(segment.time_from).toBe(0.04);
		expect(segment.words?.[0].start).toBe(0);
		expect(invalidTimings(segment)).toBe(false);
		expect(validQuranAlignment(segment.ref_from, segment.ref_to, segment.words!)).toBe(true);
		expect(maddIntervals(words[0], 0, 40, 320)).toEqual([
			{ word: 0, letter: 1, start: 40, end: 160 }
		]);
		expect(
			tilawaSegments([
				...words,
				...words.map((w) => ({ ...w, start: w.start + 1, end: w.end + 1 }))
			])
		).toHaveLength(2);
	});
	it('keeps consecutive words in one verse across timing gaps like QRTT', () => {
		const word = { word: '', score: 1, vowels: [] };
		const segments = tilawaSegments([
			{ ...word, location: '44:33:1', start: 1, end: 2 },
			{ ...word, location: '44:33:2', start: 2.6, end: 3 },
			{ ...word, location: '44:33:3', start: 3.76, end: 4 },
			{ ...word, location: '44:33:5', start: 4, end: 5 },
			{ ...word, location: '44:34:1', start: 5, end: 6 }
		]);
		expect(segments.map((s) => [s.ref_from, s.ref_to])).toEqual([
			['44:33:1', '44:33:3'],
			['44:33:5', '44:33:5'],
			['44:34:1', '44:34:1']
		]);
		expect(segments[0].words?.[2].start).toBeCloseTo(2.76);
		expect(segments.some(invalidTimings)).toBe(false);
	});
	it('rejects silence, incomplete excerpts and unknown references', () => {
		const request = ['1:1:1', '1:1:2'];
		expect(alignTilawa(index, evidence, [], 0.32, 0, request)).toHaveLength(2);
		expect(alignTilawa(index, evidence, [], 0.32, 0, ['1:1:3'])).toEqual([]);
		expect(alignTilawa(index, [], [], 0.32, 0, request)).toEqual([]);
		const silent = {
			...evidence[0],
			posteriors: { ...evidence[0].posteriors!, ids: Array(8).fill(0) }
		};
		expect(alignTilawa(index, [silent], [], 0.32, 0, request)).toEqual([]);
	});
});
