import { describe, expect, it } from 'vitest';
import { TranslationsEditorState } from '$lib/classes/project/ProjectEditorState.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { SerializableBase } from '$lib/classes/serialization/SerializableBase';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import {
	buildAiWbwTranslationBatches,
	excludeLinkedAiWbwTranslationCandidates
} from '$lib/services/ai/AiWbwTranslationMappingService';

const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
const other = new Edition('other', 'other', 'Author', 'English', 'ltr', '', '', '', '');
const link = { arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 };

/**
 * Creates a candidate whose two editions can hold different word links.
 * @param {number} segmentIndex Position in the project.
 * @param {(typeof link)[] | undefined} links Links saved in the processed edition.
 * @returns {Parameters<typeof buildAiWbwTranslationBatches>[0][number]} Eligible segment.
 */
function candidate(segmentIndex: number, links: (typeof link)[] | undefined) {
	const startTime = segmentIndex * 1000;
	const translation = new VerseTranslation('text', 'reviewed');
	// Older documents can miss the field.
	translation.wbwRanges = links as (typeof link)[];
	const linkedElsewhere = new VerseTranslation('text', 'reviewed');
	linkedElsewhere.wbwRanges = [link];
	return {
		segmentIndex,
		verseKey: `1:${segmentIndex + 1}`,
		startTime,
		endTime: startTime + 1000,
		segmentArabic: 'نص',
		arabicWords: [{ index: 0, arabic: 'نص', helper: 'text' }],
		arabicWordCount: 1,
		translationText: 'text',
		translationIndexed: '0:text',
		translationUnits: ['text'],
		wordCount: 1,
		subtitle: new SubtitleClip(
			startTime,
			startTime + 1000,
			1,
			segmentIndex + 1,
			0,
			0,
			'نص',
			[],
			true,
			true,
			{ [edition.name]: translation, [other.name]: linkedElsewhere }
		)
	};
}

describe('AI WBW Translation without linked segments', () => {
	it('sends only the segments without links in the chosen edition', () => {
		const candidates = [candidate(0, [link]), candidate(1, []), candidate(2, undefined)];
		const remaining = excludeLinkedAiWbwTranslationCandidates(candidates, edition);
		const batches = buildAiWbwTranslationBatches(remaining, '', 'none', 0, 3000);
		expect(batches.flatMap((batch) => batch.request.s.map((s) => s.i))).toEqual([1, 2]);
		expect(excludeLinkedAiWbwTranslationCandidates(candidates, other)).toEqual([]);
	});

	it('keeps partially linked segments even with duplicate or out-of-range links', () => {
		const second = { ...link, arabicWordIndex: 1 };
		const items = [
			[link],
			[link, link],
			[link, { ...second, endUnitIndex: 1 }],
			[link, second]
		].map((links, i) => {
			const item = candidate(i, links);
			item.arabicWords.push({ index: 1, arabic: 'آخر', helper: 'other' });
			item.arabicWordCount = 2;
			return item;
		});
		expect(
			excludeLinkedAiWbwTranslationCandidates(items, edition).map((c) => c.segmentIndex)
		).toEqual([0, 1, 2]);
	});

	it('skips fully linked segments by default and keeps the choice saved in a project', () => {
		initializeClassRegistry();
		const saved = { __className: 'TranslationsEditorState' };
		const released = SerializableBase.deserialize(saved) as TranslationsEditorState;
		expect(released.aiWbwTranslationIncludeLinked).toBe(false);
		released.aiWbwTranslationIncludeLinked = true;
		const reopened = SerializableBase.deserialize(
			JSON.parse(JSON.stringify(released.toJSON()))
		) as TranslationsEditorState;
		expect(reopened.aiWbwTranslationIncludeLinked).toBe(true);
	});
});
