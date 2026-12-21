import { expect, it, vi } from 'vitest';
import { Edition } from '$lib/classes/translations/Edition';
import {
	allRefs,
	coverage,
	languageOrder,
	parseEdition,
	template
} from '$lib/services/translations/editionImport';

it('keeps Afar when the WebView only returns the ISO code', () => {
	const lookup = vi.spyOn(Intl.DisplayNames.prototype, 'of').mockImplementation((code) => code);
	try {
		const result = languageOrder(['Afar'], 'aa-DJ', 'en', { Afar: 'aa' });
		expect(result.device).toBe('Afar');
		expect(result.display.Afar).toBe('Afar');
	} finally {
		lookup.mockRestore();
	}
});

it('prioritizes regional and script variants independently of the UI', () => {
	const names = ['English', 'French', 'Spanish', 'Traditional', 'Simplified'];
	const codes = {
		English: 'en',
		French: 'fr',
		Spanish: 'es',
		Traditional: 'zh-Hant',
		Simplified: 'zh-Hans'
	};
	expect(languageOrder(names, 'fr-CA', 'en', codes).ordered.slice(0, 2)).toEqual([
		'French',
		'English'
	]);
	expect(languageOrder(names, 'zh-TW', 'en', codes).device).toBe('Traditional');
	for (const locale of ['en-US', 'de'])
		expect([...languageOrder(names, locale, 'fr', codes).priority]).toEqual(['English']);
});

it('validates every row before returning project coverage, keeping Unicode intact', () => {
	const valid = { surah: 1, verse: 4, text: '  سلام 🌿 ' };
	const result = parseEdition(JSON.stringify([{ ...valid, surah: 2 }, valid]));
	expect(result['1:4']).toBe(valid.text);
	expect(coverage(['1:4', '1:5'], result)).toEqual({ matched: 1, extra: 1, missing: ['1:5'] });
	for (const row of [
		valid,
		null,
		{ ...valid, id: 1 },
		{ ...valid, verse: 8 },
		{ ...valid, surah: '1' },
		{ ...valid, surah: 115 },
		{ ...valid, verse: 1.5 },
		{ ...valid, text: ' ' }
	])
		expect(() => parseEdition(JSON.stringify([valid, row]))).toThrow(/ 2/);
	expect(() => parseEdition('[')).toThrow('format');
	expect(() => parseEdition('{}')).toThrow('format');
});

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('$lib/platform/appData', () => ({ v4Path: async (...parts: string[]) => parts.join('/') }));
vi.mock('@tauri-apps/api/core', () => ({
	isTauri: () => true,
	Channel: class {},
	invoke: async (cmd: string) => (cmd === 'resource_list' ? {} : { synced: 0, items: [] })
}));
vi.mock('@tauri-apps/plugin-fs', () => ({
	mkdir: vi.fn(),
	exists: async (p: string) => p === 'editions' || disk.has(p),
	readDir: async () => [...disk.keys()].map((p) => ({ name: p.split('/')[1] })),
	readTextFile: async (p: string) => disk.get(p),
	writeTextFile: async (p: string, s: string) => disk.set(p, s),
	remove: async (p: string) => disk.delete(p),
	rename: vi.fn(async (a: string, b: string) => {
		disk.set(b, disk.get(a)!);
		disk.delete(a);
	})
}));

it('reopens all 6236 references after a cold start, preserving other editions and cleaning failed writes', async () => {
	const refs = allRefs();
	expect(refs).toHaveLength(6236);
	const values = parseEdition(template(refs).replaceAll('""', '"test"'));
	const id = 'local-' + crypto.randomUUID();
	const e = new Edition(id, id, 'Test', 'Langue privée', 'rtl', '', '', '', '');
	e.personal = 'local';
	const catalog = await import('$lib/services/translations/translationCatalog.svelte');
	await catalog.installPersonal(e, values);
	await expect(catalog.installPersonal(e, values)).rejects.toThrow();
	const second = 'local-' + crypto.randomUUID();
	const { rename } = await import('@tauri-apps/plugin-fs');
	vi.mocked(rename)
		.mockImplementationOnce(async (a, b) => {
			disk.set(String(b), disk.get(String(a))!);
			disk.delete(String(a));
		})
		.mockRejectedValueOnce(Error('full'));
	await expect(
		catalog.installPersonal({ ...e, key: second, name: second }, values)
	).rejects.toThrow();
	expect(disk.size).toBe(2);
	vi.resetModules();
	const reopened = await import('$lib/services/translations/translationCatalog.svelte');
	await reopened.localLibrary();
	const local = reopened.translationCatalog.getEdition(id)!;
	expect(local).toMatchObject({ author: 'Test', language: 'Langue privée', direction: 'rtl' });
	expect((await reopened.editionText(local)).verses.at(-1)).toMatchObject({
		sura: 114,
		aya: 6,
		translation: 'test'
	});
	const { fetchSurah } = await import('$lib/services/providers/translations');
	const chapter = await fetchSurah({ edition: local, surah: 1 }, {});
	expect(chapter).toHaveLength(7);
	expect(chapter[3]).toEqual({ verse: 4, text: 'test' });
	await reopened.syncLibrary(true);
	expect(reopened.translationCatalog.getEdition(id)?.key).toBe(id);
});
