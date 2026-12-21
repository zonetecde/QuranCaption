import { it, expect, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import {
	localLibrary,
	translationCatalog,
	library,
	syncLibrary,
	editionText,
	packBytes,
	removeResource
} from '$lib/services/translations/translationCatalog.svelte';
import { fetchSurah } from '$lib/services/providers/translations';

vi.mock('@tauri-apps/api/core', () => ({
	invoke: vi.fn(),
	Channel: class {},
	isTauri: () => false
}));

it('isolates providers, refreshes after seven days and shares an immutable edition across projects', async () => {
	const row = {
		title: 'Edition',
		version: '1',
		author: 'A',
		language: 'en',
		direction: 'ltr',
		file: '',
		size: 10,
		sha256: '',
		fonts: 0
	};
	const enc = { ...row, id: 'enc-a' };
	let qc = { ...row, id: 'qc-a', sha256: 'old' };
	const qpc = { ...row, id: 'qpc2', language: '', sha256: 'cached' };
	let qpc1 = { ...qpc, id: 'qpc1', sha256: 'previous' };
	const installed: Record<string, unknown> = { qpc2: { bytes: 10, item: qpc } };
	let downloads = 0;
	let refreshes = 0;
	let lastVersion = '1';
	let offline = true;
	const now = Date.now();
	const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
	const original = '  A\u00a0– « ā » [3] !\n';
	vi.mocked(invoke).mockImplementation(async (command, args) => {
		const { id, provider, refresh } =
			(args as { id: string; provider: string; refresh: boolean }) ?? {};
		if (command === 'resource_read') {
			const bytes = [65, 66];
			return (args as { name: string }).name === 'json' ? bytes : Uint8Array.from(bytes).buffer;
		}
		if (command === 'resource_list') return structuredClone(installed);
		if (command === 'resource_catalog') {
			if (refresh) {
				refreshes++;
				if (provider === 'qc' && offline) throw new Error('offline');
			}
			return {
				synced: Date.now(),
				items:
					provider === 'enc'
						? [
								{ ...enc, version: lastVersion },
								...['aa', 'ff', 'rn', 'mdh', 'mos', 'nqo'].map((language) => ({
									...enc,
									id: 'enc-' + language,
									language
								}))
							]
						: provider === 'qc'
							? [qc]
							: [qpc, qpc1]
			};
		}
		if (command === 'resource_install') {
			if (id === 'qpc1') {
				if (qpc1.sha256 === 'previous') {
					qpc1 = { ...qpc1, version: '2', sha256: 'current' };
					throw 'cdn';
				}
				expect(args).toMatchObject({ force: true });
				installed[id] = { bytes: 10, item: qpc1 };
				return qpc1;
			}
			if (id === 'qpc2') {
				expect(library.progress.qpc2).toBeUndefined();
				return qpc;
			}
			downloads++;
			if (id === 'qc-a') {
				if (qc.sha256 === 'old') {
					qc = { ...qc, version: '2', sha256: 'updated' };
					throw 'integrity';
				}
				installed[id] = { bytes: 10, item: qc };
				return qc;
			}
			installed[id] = { bytes: 10, item: { ...enc, version: lastVersion } };
			return enc;
		}
		if (command === 'resource_remove') {
			delete installed[id];
			return;
		}
		if (command === 'resource_verses')
			return {
				version: lastVersion,
				verses: [{ sura: 1, aya: 1, translation: original, footnotes: '[3] …' }]
			};
		throw Error(command);
	});
	await localLibrary();
	for (const [code, name, flag] of [
		['aa', 'Afar', 'dj'],
		['ff', 'Fulah', 'sn'],
		['rn', 'Rundi', 'bi'],
		['mdh', 'Maguindanaon', 'ph'],
		['mos', 'Mossi', 'bf'],
		['nqo', 'N’Ko', 'gn']
	]) {
		expect(translationCatalog.getEdition('enc-' + code)?.language).toBe(name);
		expect(translationCatalog.availableTranslations[name].flag).toBe('/ui/flags/' + flag + '.png');
	}
	await packBytes('qpc2', 'verse-mapping.json');
	expect(library.progress.qpc2).toBeUndefined();
	await syncLibrary();
	expect(refreshes).toBe(0);
	const editions = translationCatalog.availableTranslations.English.translations;
	expect(editions.map((e) => e.key)).toEqual(['enc-a', 'qc-a']);
	expect(translationCatalog.getEdition('qc-a')?.provider).toBe('Quran Caption');
	const edition = editions[0];
	const [a, b] = await Promise.all([editionText(edition), editionText(edition)]);
	expect(a).toBe(b);
	expect(downloads).toBe(1);
	const result = await fetchSurah({ edition, surah: 1 }, {});
	expect(result[0].text).toBe(original.replace(' [3]', ''));
	const withNotes = await fetchSurah({ edition: { ...edition, includeNotes: true }, surah: 1 }, {});
	expect(withNotes[0].text).toBe(original.replace(' [3]', '³'));
	result[0].text = 'edited';
	expect(a.verses[0].translation).toBe(original);
	expect(a.verses[0].footnotes).toBe('[3] …');
	lastVersion = '2';
	clock.mockReturnValue(now + 7 * 86400000);
	await syncLibrary();
	expect(refreshes).toBe(3);
	expect(downloads).toBe(2);
	expect(edition.version).toBe('1');
	expect(library.failures.qc).toBe(true);
	expect(translationCatalog.availableTranslations.English.translations).toHaveLength(2);
	offline = false;
	await syncLibrary(true);
	expect(downloads).toBe(2);
	expect(library.failures.qc).toBeUndefined();
	const selection = translationCatalog.getEdition('qc-a')!;
	const before = refreshes;
	const [first, second] = await Promise.all([editionText(selection), editionText(selection)]);
	expect(first).toBe(second);
	expect(refreshes).toBe(before + 1);
	expect(downloads).toBe(4);
	expect(translationCatalog.getEdition('qc-a')?.version).toBe('2');
	expect(translationCatalog.getTranslationMetadata('French').flag).toBe('/ui/flags/fr.png');
	expect(translationCatalog.getTranslationMetadata('Urdu (Latin)').flag).toBe('/ui/flags/pk.png');
	expect(translationCatalog.getTranslationMetadata('Unknown').flag).toBe('/ui/flags/language.svg');
	for (const name of ['json', 'binary']) {
		const bytes = await packBytes('qc-a', name);
		expect(bytes).toBeInstanceOf(ArrayBuffer);
		expect(new TextDecoder().decode(bytes)).toBe('AB');
	}
	expect(downloads).toBe(4);
	await removeResource(edition.key);
	expect(library.installed[edition.key]).toBeUndefined();
	const beforePages = refreshes;
	await packBytes('qpc1', 'verse-mapping.json');
	expect(refreshes).toBe(beforePages + 1);
	expect(library.installed.qpc1.item?.sha256).toBe('current');
	clock.mockRestore();
});
