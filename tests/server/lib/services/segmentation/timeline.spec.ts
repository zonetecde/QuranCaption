import { expect, it } from 'vitest';
import { PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { resolveSubtitleOverlaps } from '$lib/services/segmentation/timeline';

it('keeps introductory gaps, short gaps between cues and contiguous boundaries', () => {
	const subtitle = new PredefinedSubtitleClip(100, 400, 'Basmala');
	const next = new PredefinedSubtitleClip(450, 700, 'Amin');
	const adjacent = new PredefinedSubtitleClip(700, 950, 'Takbir');
	resolveSubtitleOverlaps([subtitle, next, adjacent]);
	expect([subtitle.startTime, next.startTime, adjacent.startTime]).toEqual([100, 450, 700]);
	expect([subtitle.endTime, next.endTime, adjacent.endTime]).toEqual([400, 700, 950]);
});

it('repairs actual overlaps without changing the ending of a partially covered cue', () => {
	const subtitle = new PredefinedSubtitleClip(100, 400, 'Basmala');
	const next = new PredefinedSubtitleClip(350, 700, 'Amin');
	resolveSubtitleOverlaps([subtitle, next]);
	expect(next).toMatchObject({ startTime: 400, endTime: 700, duration: 300 });
});
