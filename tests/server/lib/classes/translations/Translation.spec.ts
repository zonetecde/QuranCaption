import { describe, expect, it } from 'vitest';

import {
	buildTranslationInlineTextSegments,
	getInlineStyleCss,
	getTranslationTrimUnits,
	normalizeTranslationInlineStyleRuns,
	replaceBoldWordIndexesInInlineStyleRuns,
	sliceTranslationTrimUnits,
	tokenizeTranslationText,
	toggleTranslationInlineStyleRuns,
	VerseTranslation
} from '$lib/classes/translations/Translation.svelte';

describe('VerseTranslation.tryRecalculateTranslationIndexes', () => {
	it('keeps exact contiguous matching when the AI text already exists verbatim in source', () => {
		const source = 'This is the Book there is no doubt about it a guide for the mindful';

		const translation = new VerseTranslation('there is no doubt about it', 'to review');
		translation.startWordIndex = 4;
		translation.endWordIndex = 9;

		translation.tryRecalculateTranslationIndexes(source);

		expect(translation.isBruteForce).toBe(false);
		expect(translation.startWordIndex).toBe(4);
		expect(translation.endWordIndex).toBe(9);
	});

	it.each([
		['–', 5],
		['—', 6]
	] as const)('aligns a space added after %s with the original word indices', (dash, end) => {
		const source = 'confirming what came before it' + dash + 'a guide for the mindful';

		const translation = new VerseTranslation(
			'confirming what came before it' + dash + ' a guide',
			'to review'
		);
		translation.startWordIndex = 0;
		translation.endWordIndex = 5;

		translation.tryRecalculateTranslationIndexes(source);

		expect(translation.isBruteForce).toBe(false);
		expect(translation.startWordIndex).toBe(0);
		expect(translation.endWordIndex).toBe(end);
	});

	it('keeps AI Error fallback when no exact or fuzzy contiguous range is close enough', () => {
		const source = 'confirming what came before it a guide for the mindful';

		const translation = new VerseTranslation('totally unrelated wording here', 'to review');
		translation.startWordIndex = 0;
		translation.endWordIndex = 3;

		translation.tryRecalculateTranslationIndexes(source);

		expect(translation.isBruteForce).toBe(true);
	});

	it('recalculates indexes for contiguous Chinese text without spaces', () => {
		const source = '一切赞颂，全归安拉，养育众世界的主，';

		const translation = new VerseTranslation('全归安拉，', 'to review');

		translation.tryRecalculateTranslationIndexes(source);

		expect(translation.isBruteForce).toBe(false);
		expect(translation.startWordIndex).toBe(5);
		expect(translation.endWordIndex).toBe(9);
	});

	it('keeps Chinese opening quotes with the following trimmed segment', () => {
		const source = '主說：「穆薩啊！你把它扔下。」';

		const firstTranslation = new VerseTranslation('主說', 'to review');
		firstTranslation.tryRecalculateTranslationIndexes(source);

		expect(firstTranslation.isBruteForce).toBe(false);
		expect(firstTranslation.startWordIndex).toBe(0);
		expect(firstTranslation.endWordIndex).toBe(2);

		const secondTranslation = new VerseTranslation('穆薩啊！你把它扔下。', 'to review');
		secondTranslation.tryRecalculateTranslationIndexes(source);

		expect(secondTranslation.isBruteForce).toBe(false);
		expect(secondTranslation.startWordIndex).toBe(3);
		expect(secondTranslation.endWordIndex).toBe(14);
	});
});

describe('translation trim units', () => {
	it('splits Chinese text into selectable units without requiring spaces', () => {
		const units = getTranslationTrimUnits('奉至仁至慈的安拉之名');

		expect(units.map((unit) => unit.text)).toEqual([
			'奉',
			'至',
			'仁',
			'至',
			'慈',
			'的',
			'安',
			'拉',
			'之',
			'名'
		]);
	});

	it('slices Chinese text without inserting spaces', () => {
		const text = '一切赞颂，全归安拉，养育众世界的主，';

		expect(sliceTranslationTrimUnits(text, 5, 9)).toBe('全归安拉，');
	});

	it('keeps Chinese punctuation as selectable units', () => {
		const units = getTranslationTrimUnits('一切讚頌，全歸安拉，');

		expect(units.map((unit) => unit.text)).toEqual([
			'一',
			'切',
			'讚',
			'頌',
			'，',
			'全',
			'歸',
			'安',
			'拉',
			'，'
		]);
	});

	it('selects either side of an em dash without inserting a space in the translation', () => {
		const text = 'In the Name of Allah—the Most Compassionate, Most Merciful.';
		const units = getTranslationTrimUnits(text);
		expect(units.slice(4, 6)).toEqual([
			{ text: 'Allah—', startIndex: 15, endIndex: 21 },
			{ text: 'the', startIndex: 21, endIndex: 24 }
		]);
		expect(sliceTranslationTrimUnits(text, 0, 4)).toBe('In the Name of Allah—');
		expect(sliceTranslationTrimUnits(text, 5, 6)).toBe('the Most');
		expect(sliceTranslationTrimUnits(text, 0, 9)).toBe(text);
		const tokens = tokenizeTranslationText(text);
		expect(tokens.map((token) => token.text).join('')).toBe(text);
		expect(tokens.find((token) => token.wordIndex === 5)?.text).toBe('the');
		const translation = new VerseTranslation(text, 'to review');
		translation.selectRange(text, 4, 5);
		expect(translation.text).toBe('Allah—the');
	});

	it('preserves ordinary hyphens, en dashes and repeated em dash boundaries', () => {
		const text = 'well-known 1–2 one—two—three';
		expect(getTranslationTrimUnits(text).map((unit) => unit.text)).toEqual([
			'well-known',
			'1–2',
			'one—',
			'two—',
			'three'
		]);
		expect(sliceTranslationTrimUnits(text, 2, 4)).toBe('one—two—three');
	});

	it('keeps space-separated text behavior', () => {
		const text = 'This is the Book';

		expect(getTranslationTrimUnits(text).map((unit) => unit.text)).toEqual([
			'This',
			'is',
			'the',
			'Book'
		]);
		expect(sliceTranslationTrimUnits(text, 1, 2)).toBe('is the');
	});
});

describe('translation inline style runs', () => {
	it('toggles a colored glow and renders the glow on the selected word in the editor', () => {
		const runs = toggleTranslationInlineStyleRuns([], 2, 0, 0, {
			bold: false,
			italic: false,
			underline: false,
			glow: '#00ff88'
		});

		expect(runs).toEqual([
			{
				startWordIndex: 0,
				endWordIndex: 0,
				bold: false,
				italic: false,
				underline: false,
				color: null,
				glow: '#00ff88'
			}
		]);
		expect(getInlineStyleCss(runs[0])).toContain('text-shadow: 0 0 5px #00ff88');
		expect(getInlineStyleCss(runs[0])).not.toContain('filter:');
	});

	it('adds a style range to an empty translation', () => {
		const runs = toggleTranslationInlineStyleRuns([], 5, 1, 3, {
			bold: true,
			italic: false,
			underline: false
		});

		expect(runs).toEqual([
			{
				startWordIndex: 1,
				endWordIndex: 3,
				bold: true,
				italic: false,
				underline: false,
				color: null
			}
		]);
	});

	it('toggles off a style on an already styled subrange', () => {
		const runs = toggleTranslationInlineStyleRuns(
			[
				{
					startWordIndex: 0,
					endWordIndex: 4,
					bold: true,
					italic: false,
					underline: false
				}
			],
			5,
			1,
			2,
			{ bold: true, italic: false, underline: false }
		);

		expect(runs).toEqual([
			{
				startWordIndex: 0,
				endWordIndex: 0,
				bold: true,
				italic: false,
				underline: false,
				color: null
			},
			{
				startWordIndex: 3,
				endWordIndex: 4,
				bold: true,
				italic: false,
				underline: false,
				color: null
			}
		]);
	});

	it('preserves unrelated flags when toggling another style', () => {
		const runs = toggleTranslationInlineStyleRuns(
			[
				{
					startWordIndex: 0,
					endWordIndex: 3,
					bold: true,
					italic: false,
					underline: false
				}
			],
			4,
			1,
			2,
			{ bold: false, italic: true, underline: false }
		);

		expect(runs).toEqual([
			{
				startWordIndex: 0,
				endWordIndex: 0,
				bold: true,
				italic: false,
				underline: false,
				color: null
			},
			{
				startWordIndex: 1,
				endWordIndex: 2,
				bold: true,
				italic: true,
				underline: false,
				color: null
			},
			{
				startWordIndex: 3,
				endWordIndex: 3,
				bold: true,
				italic: false,
				underline: false,
				color: null
			}
		]);
	});

	it('normalizes and merges adjacent runs with identical flags', () => {
		const runs = normalizeTranslationInlineStyleRuns(
			[
				{
					startWordIndex: 0,
					endWordIndex: 1,
					bold: true,
					italic: false,
					underline: false
				},
				{
					startWordIndex: 2,
					endWordIndex: 3,
					bold: true,
					italic: false,
					underline: false
				}
			],
			4
		);

		expect(runs).toEqual([
			{
				startWordIndex: 0,
				endWordIndex: 3,
				bold: true,
				italic: false,
				underline: false,
				color: null
			}
		]);
	});

	it('clears inline styles when the translation text changes manually', () => {
		const translation = new VerseTranslation('alpha beta gamma', 'reviewed');
		translation.inlineStyleRuns = [
			{
				startWordIndex: 0,
				endWordIndex: 1,
				bold: true,
				italic: true,
				underline: false
			}
		];

		translation.setTextAndClearInlineStyles('delta epsilon');

		expect(translation.text).toBe('delta epsilon');
		expect(translation.inlineStyleRuns).toEqual([]);
	});

	it('keeps inline styles when setTextAndClearInlineStyles receives the same text', () => {
		const translation = new VerseTranslation('alpha beta gamma', 'reviewed');
		translation.inlineStyleRuns = [
			{
				startWordIndex: 0,
				endWordIndex: 1,
				bold: true,
				italic: false,
				underline: true,
				color: '#ff0000'
			}
		];

		translation.setTextAndClearInlineStyles('alpha beta gamma');

		expect(translation.text).toBe('alpha beta gamma');
		expect(translation.inlineStyleRuns).toEqual([
			{
				startWordIndex: 0,
				endWordIndex: 1,
				bold: true,
				italic: false,
				underline: true,
				color: '#ff0000'
			}
		]);
	});

	it('preserves whitespace while rendering inline styled segments', () => {
		const segments = buildTranslationInlineTextSegments('one two three', [
			{
				startWordIndex: 1,
				endWordIndex: 2,
				bold: true,
				italic: false,
				underline: true
			}
		]);

		expect(segments).toEqual([
			{
				text: 'one ',
				bold: false,
				italic: false,
				underline: false,
				color: null
			},
			{
				text: 'two three',
				bold: true,
				italic: false,
				underline: true,
				color: null
			}
		]);
	});

	it('marks a word as a line break endpoint', () => {
		const runs = toggleTranslationInlineStyleRuns([], 3, 1, 1, {
			bold: false,
			italic: false,
			underline: false,
			lineBreak: true
		});

		expect(runs).toEqual([
			{
				startWordIndex: 1,
				endWordIndex: 1,
				bold: false,
				italic: false,
				underline: false,
				lineBreak: true,
				color: null
			}
		]);

		expect(buildTranslationInlineTextSegments('one two three', runs)).toEqual([
			{
				text: 'one ',
				bold: false,
				italic: false,
				underline: false,
				color: null
			},
			{
				text: 'two',
				bold: false,
				italic: false,
				underline: false,
				lineBreak: true,
				color: null
			},
			{
				text: 'three',
				bold: false,
				italic: false,
				underline: false,
				color: null
			}
		]);
	});

	it('keeps Chinese punctuation before an inline line break', () => {
		const segments = buildTranslationInlineTextSegments('一切讚頌，全歸安拉，養育眾世界的主，', [
			{
				startWordIndex: 9,
				endWordIndex: 9,
				bold: false,
				italic: false,
				underline: false,
				lineBreak: true
			}
		]);

		expect(segments).toEqual([
			{
				text: '一切讚頌，全歸安拉',
				bold: false,
				italic: false,
				underline: false,
				color: null
			},
			{
				text: '，',
				bold: false,
				italic: false,
				underline: false,
				lineBreak: true,
				color: null
			},
			{
				text: '養育眾世界的主，',
				bold: false,
				italic: false,
				underline: false,
				color: null
			}
		]);
	});

	it('replaces bold while preserving italic and underline flags', () => {
		const runs = replaceBoldWordIndexesInInlineStyleRuns(
			[
				{
					startWordIndex: 0,
					endWordIndex: 2,
					bold: true,
					italic: false,
					underline: false
				},
				{
					startWordIndex: 1,
					endWordIndex: 3,
					bold: false,
					italic: true,
					underline: true
				}
			],
			4,
			[3]
		);

		expect(runs).toEqual([
			{
				startWordIndex: 1,
				endWordIndex: 2,
				bold: false,
				italic: true,
				underline: true,
				color: null
			},
			{
				startWordIndex: 3,
				endWordIndex: 3,
				bold: true,
				italic: true,
				underline: true,
				color: null
			}
		]);
	});
});
