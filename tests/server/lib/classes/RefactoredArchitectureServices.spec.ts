import { WordTiming } from '$lib/core/WordTiming';
import { describe, expect, it } from 'vitest';

import { Clip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SubtitleVisualMergeService } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
import { TrackClipQueries } from '$lib/core/TrackClipQueries';

describe('refactored architecture services', () => {
	it('chooses the closest valid word boundary for a subtitle split', () => {
		const clip = new SubtitleClip(1_000, 3_000, 1, 1, 0, 2, 'text', [], true, true);
		clip.alignmentMetadata = {
			source: 'local',
			segment: 0,
			refFrom: '1:1:1',
			refTo: '1:1:3',
			matchedText: 'text',
			timeFrom: 1,
			timeTo: 3,
			words: [
				{ location: '1:1:1', start: 0, end: 0.5 },
				{ location: '1:1:2', start: 0.5, end: 1.2 },
				{ location: '1:1:3', start: 1.2, end: 2 }
			]
		};

		expect(WordTiming.getNearestWordBoundarySplitCandidate(clip, 2_150)).toEqual({
			leftEndWordIndex: 1,
			splitTimeMs: 2_200
		});
	});

	it('normalizes a visual merge selection to the subtitle timeline order', () => {
		const first = new SubtitleClip(0, 999, 1, 1, 0, 1, 'first', [], true, false);
		const second = new SubtitleClip(1_000, 1_999, 1, 1, 2, 3, 'second', [], false, true);

		expect(SubtitleVisualMergeService.getSelection([first, second], [second, first])).toEqual({
			clips: [first, second],
			startIndex: 0,
			endIndex: 1
		});
	});

	it('finds active clips without assuming their input order', () => {
		const late = new Clip(2_000, 3_000, 'Asset');
		const early = new Clip(0, 1_000, 'Asset');

		expect(TrackClipQueries.findClipIndexAtTime([late, early], 500)).toBe(1);
	});
});
