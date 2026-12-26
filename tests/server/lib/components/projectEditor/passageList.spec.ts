import { describe, expect, it } from 'vitest';
import { meetsMinimum, passageKey } from '$lib/components/projectEditor/tabs/passageList';
import { panelContext } from '$lib/components/projectEditor/panelContext.svelte';

describe('panel lifecycle', () => {
	it('includes the word threshold in both speech and recitation', () => {
		expect([0, 2, 3, 4].filter((count) => meetsMinimum(count, 3))).toEqual([3, 4]);
		expect(meetsMinimum(0, 0)).toBe(true);
	});
	it('matches vocalised source and translated text with a single search key', () => {
		expect(passageKey('أَهْلًا')).toBe(passageKey('اهلا'));
		expect(passageKey('Édition')).toBe('edition');
	});
	it('keeps queries and selection across remounts but isolates projects and views', () => {
		const project = {};
		const list = panelContext(project, 'media');
		list.query = 'abc';
		list.selected.push(3);
		expect(panelContext(project, 'media').selected).toEqual([3]);
		expect(panelContext({}, 'media').query).toBe('');
		expect(panelContext(project, 'subtitles').query).toBe('');
	});
});
