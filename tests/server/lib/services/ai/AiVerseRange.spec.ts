import { describe, expect, it } from 'vitest';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { buildAiBoldBatches } from '$lib/services/ai/AiTranslationBoldingService';
import { buildAiWbwTranslationBatches } from '$lib/services/ai/AiWbwTranslationMappingService';

// Verse 1:2 occurs twice, with a different segment index each time.
const candidates = [1, 2, 3, 2, 4].map((verse, segmentIndex) => {
	const startTime = segmentIndex * 1000;
	const endTime = startTime + 1000;
	return {
		segmentIndex,
		verseKey: `1:${verse}`,
		startTime,
		endTime,
		segmentArabic: 'نص',
		arabicWords: [{ index: 0, arabic: 'نص', helper: 'text' }],
		arabicWordCount: 1,
		translationText: 'text',
		translationIndexed: '0:text',
		translationUnits: ['text'],
		wordCount: 1,
		hasExistingBold: false,
		subtitle: new SubtitleClip(startTime, endTime, 1, verse, 0, 0, 'نص', [], true, true)
	};
});

describe.each([
	{ start: 3000, end: 4000, expected: [3] },
	{ start: 1000, end: 4000, expected: [1, 2, 3] },
	{ start: 1999, end: 3001, expected: [1, 2, 3] }
])('AI verse selection [$start, $end)', ({ start, end, expected }) => {
	it('sends only overlapping occurrences to AI Bold', () => {
		const batches = buildAiBoldBatches(candidates, '', 'none', start, end);
		expect(batches.flatMap((batch) => batch.request.segments.map((s) => s.segmentIndex))).toEqual(
			expected
		);
	});

	it('sends only overlapping occurrences to AI WBW Translation', () => {
		const batches = buildAiWbwTranslationBatches(candidates, '', 'none', start, end);
		expect(batches.flatMap((batch) => batch.request.s.map((s) => s.i))).toEqual(expected);
	});
});
