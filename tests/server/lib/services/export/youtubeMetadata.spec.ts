import { expect, it } from 'vitest';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { youtubeDraft, youtubePassages } from '$lib/services/export/youtubeMetadata';

it('freezes only the passages intersecting the exported ranges, including split verses', () => {
	const clips = [1, 2, 2, 3, 4, 5].map(
		(verse, i) =>
			new SubtitleClip(i * 1000, (i + 1) * 1000, 56, verse, 0, 0, 'word' + i, [], false, false)
	);
	const result = youtubePassages(clips, [
		{ start: 1000, end: 3000 },
		{ start: 4500, end: 5000 }
	]);
	clips[1].text = 'later edit';
	expect(result).toEqual(['56:2 word1 word2', '56:4 word4']);
	expect(youtubePassages(clips, [])).toEqual([]);
});

it('keeps all verse references when the text exceeds the context budget', () => {
	const clip = new SubtitleClip(0, 1000, 2, 1, 0, 0, 'a'.repeat(32000), [], true, true);
	expect(youtubePassages([clip], [{ start: 0, end: 1000 }])).toEqual(['2:1']);
});

it('accepts both fields together at the upload limits and rejects malformed drafts', () => {
	const valid = { title: 'A'.repeat(100), description: 'B'.repeat(1500) };
	expect(youtubeDraft(valid)).toEqual(valid);
	for (const bad of [
		null,
		{},
		{ title: 'x' },
		{ ...valid, title: ' ' },
		{ ...valid, title: valid.title + '!' },
		{ ...valid, description: valid.description + '!' },
		{ ...valid, title: 'line\nbreak' },
		{ ...valid, description: '<tag>' }
	])
		expect(() => youtubeDraft(bad)).toThrow();
});
