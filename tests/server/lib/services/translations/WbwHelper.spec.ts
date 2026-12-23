import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Quran, Surah, Verse, Word } from '$lib/classes/quran/Quran';
import {
	moveWordBoundary,
	recordedTimings,
	stampWordEnd
} from '$lib/components/projectEditor/tabs/subtitlesEditor/manualTimings';
import { getTimelineWbwWordLabel } from '$lib/services/translations/WbwHelper';
import { enrichSegmentationResponseWithWordTimestamps } from '$lib/services/segmentation/enrichment';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const verse = new Verse(
	1,
	['قُلْ', 'هُوَ', 'ٱللَّهُ', 'أَحَدٌ'].map((text) => new Word(text, '', ''))
);

describe('WBW Arabic labels', () => {
	beforeEach(() => {
		vi.spyOn(Quran, 'getSurahs').mockReturnValue([new Surah(112, '', '', '', 4, '', '', [verse])]);
		vi.spyOn(Quran, 'getVerse').mockResolvedValue(verse);
	});
	afterEach(() => vi.restoreAllMocks());

	it.each([undefined, '', '112:1:3', ' 112:1:3 '])(
		'resolves the Arabic word when the label is %s',
		(word) => {
			const clip = new SubtitleClip(0, 1000, 112, 1, 1, 2, 'هُوَ', [], false, true);
			expect(getTimelineWbwWordLabel(clip, { location: '112:1:3', word }, 1)).toBe('ٱللَّهُ');
		}
	);

	it('preserves provided Arabic labels and strips display markers', () => {
		const clip = new SubtitleClip(0, 1000, 112, 1, 0, 0, 'قُلْ', [], false, true);
		expect(getTimelineWbwWordLabel(clip, { location: '112:1:1', word: 'قُلْ۟' })).toBe('قُلْ');
	});

	it('uses subtitle text when Quran data is not loaded and never shows a reference', () => {
		vi.mocked(Quran.getSurahs).mockReturnValue([]);
		const clip = new SubtitleClip(0, 1000, 112, 1, 1, 2, 'هُوَ ٱللَّهُ', [], false, true);
		expect(getTimelineWbwWordLabel(clip, { location: '112:1:3' }, 1)).toBe('ٱللَّهُ');
		clip.text = '';
		expect(getTimelineWbwWordLabel(clip, { location: '112:1:3', word: '112:1:3' }, 1)).toBe('');
	});

	it('resolves predefined subtitle words by their position', () => {
		const clip = new PredefinedSubtitleClip(0, 1000, 'Other', 'بِسْمِ ٱللَّهِ');
		expect(getTimelineWbwWordLabel(clip, { location: 'basmala:2' }, 1)).toBe('ٱللَّهِ');
	});

	it('fills missing and reference-only MFA labels before storing the timestamps', async () => {
		vi.mocked(invoke).mockResolvedValueOnce({
			segments: [
				{
					segment: 1,
					words: [
						{ location: '112:1:1', word: '112:1:1', start: 0, end: 0.2 },
						{ location: '112:1:2', start: 0.2, end: 0.4 },
						{ location: '112:1:3', word: 'ٱللَّهُ', start: 0.4, end: 1 }
					]
				}
			]
		});
		const result = await enrichSegmentationResponseWithWordTimestamps({
			audio_id: 'session',
			segments: [
				{
					segment: 1,
					ref_from: '112:1:1',
					ref_to: '112:1:3',
					time_from: 0,
					time_to: 1,
					words: []
				}
			]
		});
		expect(result.segments?.[0].words).toEqual([
			{ location: '112:1:1', word: 'قُلْ', start: 0, end: 0.2 },
			{ location: '112:1:2', word: 'هُوَ', start: 0.2, end: 0.4 },
			{ location: '112:1:3', word: 'ٱللَّهُ', start: 0.4, end: 1 }
		]);
		expect(Quran.getVerse).toHaveBeenCalledOnce();
	});
});

describe('manual timing draft', () => {
	it('does not present placeholder words as measured, and keeps imported gaps', () => {
		const words = verse.words.map((word, i) => ({
			location: '112:1:' + (i + 1),
			word: word.arabic,
			start: 0,
			end: 1
		}));
		expect(recordedTimings(words, [], 1)).toEqual([]);
		const recorded = words.map((word, i) => ({
			...word,
			start: i * 0.24,
			end: i * 0.24 + 0.2
		}));
		expect(recordedTimings(words, recorded, 1)).toEqual(
			recorded.map(({ start, end }) => ({ start, end }))
		);
	});

	it('preserves initial silence and fills the last word after the penultimate stamp', () => {
		expect(stampWordEnd([], 3, 0.1, 1, 0.2)).toBeNull();
		const initial = stampWordEnd([], 3, 0.4, 1, 0.2)!;
		expect(stampWordEnd(initial, 3, 0.4, 1)).toBeNull();
		expect(stampWordEnd(initial, 3, 0.2, 1)).toBeNull();
		expect(stampWordEnd(initial, 3, 1, 1)).toBeNull();
		const second = stampWordEnd(initial, 3, 0.75, 1)!;
		expect(second).toHaveLength(3);
		expect(stampWordEnd([], 1, 0.8, 1)).toEqual([{ start: 0, end: 0.8 }]);
		expect(second).toEqual([
			{ start: 0.2, end: 0.4 },
			{ start: 0.4, end: 0.75 },
			{ start: 0.75, end: 1 }
		]);
	});

	it('moves a shared boundary within adjacent words', () => {
		const initial = stampWordEnd([], 2, 0.4, 1)!;
		expect(moveWordBoundary(initial, 0, 0.5, 1)).toEqual([
			{ start: 0, end: 0.5 },
			{ start: 0.5, end: 1 }
		]);
		expect(moveWordBoundary(initial, 0, 5, 1)[1].start).toBeLessThan(1);
		expect(initial[0].end).toBe(0.4);
	});
});
