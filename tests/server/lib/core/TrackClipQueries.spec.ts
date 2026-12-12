import { expect, it } from 'vitest';
import { TrackClipQueries } from '$lib/core/TrackClipQueries';

it('keeps longer clips visible after a nested interval ends and handles gaps', () => {
	const clips = [
		{ id: 10, startTime: 0, endTime: 900 },
		{ id: 11, startTime: 200, endTime: 300 },
		{ id: 12, startTime: 800, endTime: 850 },
		{ id: 13, startTime: 1000, endTime: 1100 }
	];
	expect(TrackClipQueries.findClipIndexAtTime(clips, 200)).toBe(1);
	expect(TrackClipQueries.findClipIndexAtTime(clips, 300)).toBe(1);
	expect(TrackClipQueries.findClipIndexAtTime(clips, 301)).toBe(0);
	expect(TrackClipQueries.findClipIndexAtTime(clips, 900)).toBe(0);
	expect(TrackClipQueries.findClipIndexAtTime(clips, 901)).toBe(-1);
	expect(
		TrackClipQueries.getClipsInRange(clips, {
			startMs: 500,
			endMs: 820,
			useVisualTiming: false,
			isBackgroundImageClip: () => false,
			getVisualStartTime: () => 0,
			getVisualEndTime: () => 0
		})
	).toEqual([
		{ clip: clips[0], clipIndex: 0 },
		{ clip: clips[2], clipIndex: 2 }
	]);
});

it('prefers the right side at a shared boundary and invalidates a moved index', () => {
	const owner = {
		clips: [
			{ id: 1, startTime: 0, endTime: 1000 },
			{ id: 2, startTime: 1000, endTime: 2000 }
		]
	};
	expect(TrackClipQueries.findClipIndexAtTime(owner.clips, 1000)).toBe(1);
	expect(TrackClipQueries.getClipIndexById(owner, 2)).toBe(1);
	owner.clips.reverse();
	expect(TrackClipQueries.getClipIndexById(owner, 2)).toBe(0);
	expect(TrackClipQueries.findClipIndexAtTime(owner.clips, 500)).toBe(1);
});
