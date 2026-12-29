import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { allowed } from '$lib/services/app/analyticsCatalogue';
import { it, expect, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import {
	type Resource,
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

it('checks the QC catalog once at launch and on demand without replacing installed texts', async () => {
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
	const qc = { ...row, id: 'qc-a', sha256: 'old' };
	const retired = { ...qc, language: 'tr', id: 'qc-tur-diyanetisleri1' };
	const yeni = { ...qc, language: 'tr', id: 'qc-tur-diyanetisleri-yeni' };
	const qpc = { ...row, id: 'qpc2', language: '', sha256: 'cached' };
	let qpc1 = { ...qpc, id: 'qpc1', sha256: 'previous' };
	const installed: Record<string, unknown> = { qpc2: { bytes: 10, item: qpc } };
	let downloads = 0;
	let refreshes = 0;
	const checks: boolean[] = [];
	let offline = false;
	let lastVersion = '1';
	let corrupt = true;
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
			if (refresh && provider === 'qc') {
				checks.push((args as { force: boolean }).force);
				if (offline) throw Error('offline');
			} else if (refresh) {
				refreshes++;
				expect(provider).toBe('packs');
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
							? [qc, retired, yeni, ...(refresh ? [{ ...qc, id: 'qc-new', language: 'tr' }] : [])]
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
				if (corrupt) {
					corrupt = false;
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
	expect(translationCatalog.getEdition(retired.id)?.key).toBe(retired.id);
	expect(translationCatalog.availableTranslations.Turkish.translations.map((e) => e.key)).toEqual([
		yeni.id
	]);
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
	expect(checks).toEqual([]);
	await Promise.all([syncLibrary(), syncLibrary()]);
	expect(checks).toEqual([false]);
	expect(translationCatalog.getEdition('qc-new')?.key).toBe('qc-new');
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
	expect(refreshes).toBe(1);
	expect(downloads).toBe(1);
	expect(edition.version).toBe('1');
	expect(checks).toEqual([false]);
	await syncLibrary(true);
	expect(checks).toEqual([false, true]);
	expect(refreshes).toBe(2);
	offline = true;
	const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
	await syncLibrary(true);
	expect(warning).toHaveBeenCalledWith('qc', expect.any(Error));
	warning.mockRestore();
	expect(library.failures.qc).toBe(true);
	expect(translationCatalog.getEdition('qc-new')?.key).toBe('qc-new');
	expect(downloads).toBe(1);
	expect(translationCatalog.getEdition('enc-a')?.version).toBe('1');
	const selection = translationCatalog.getEdition('qc-a')!;
	const before = refreshes;
	await expect(editionText(selection)).rejects.toThrow('resource_verses');
	expect(refreshes).toBe(before);
	const [first, second] = await Promise.all([editionText(selection), editionText(selection)]);
	expect(first).toBe(second);
	expect(refreshes).toBe(before);
	expect(downloads).toBe(3);
	expect(translationCatalog.getEdition('qc-a')?.version).toBe('1');
	expect(translationCatalog.getTranslationMetadata('French').flag).toBe('/ui/flags/fr.png');
	expect(translationCatalog.getTranslationMetadata('Urdu (Latin)').flag).toBe('/ui/flags/pk.png');
	expect(translationCatalog.getTranslationMetadata('Unknown').flag).toBe('/ui/flags/language.svg');
	for (const name of ['json', 'binary']) {
		const bytes = await packBytes('qc-a', name);
		expect(bytes).toBeInstanceOf(ArrayBuffer);
		expect(new TextDecoder().decode(bytes)).toBe('AB');
	}
	expect(downloads).toBe(3);
	await removeResource(edition.key);
	expect(library.installed[edition.key]).toBeUndefined();
	const beforePages = refreshes;
	await packBytes('qpc1', 'verse-mapping.json');
	expect(refreshes).toBe(beforePages + 1);
	expect(library.installed.qpc1.item?.sha256).toBe('current');
	clock.mockRestore();
});

it('reports a blocked font transfer once with bounded details and lets the user retry', async () => {
	const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => {});
	const diagnose = vi.spyOn(AnalyticsService, 'diagnose').mockImplementation(() => {});
	const qpc = { id: 'qpc4', size: 10, fonts: 5, version: '3', sha256: 'trusted' };
	library.catalogs.packs = { synced: Date.now(), items: [qpc as Resource] };
	let failed = true;
	vi.mocked(invoke).mockImplementation(async (command, args) => {
		if (command === 'resource_list') return {};
		if (command === 'resource_catalog') return { synced: Date.now(), items: [qpc] };
		if (command === 'resource_read') return [65];
		if (command === 'resource_install' && failed) {
			(args as { progress: { onmessage: (n: number) => void } }).progress.onmessage(11);
			throw 'cdn: HTTP 403';
		}
	});
	try {
		await expect(packBytes('qpc4', '1')).rejects.toBe('cdn: HTTP 403');
		expect(diagnose).toHaveBeenCalledTimes(1);
		expect(track).toHaveBeenCalledWith(
			'resources_finished',
			expect.objectContaining({
				resource_pack: 'qpc4',
				resource_step: 'cdn',
				provider: 'packs',
				attempt: 1,
				received_bytes: 11,
				total_bytes: 15,
				diagnostic_code: 'forbidden',
				http_status: 403
			})
		);
		expect(
			allowed('resources_finished', {
				resource_pack: 'private name',
				resource_step: 'https://test',
				http_status: 800
			})
		).toEqual({});
		failed = false;
		expect(new Uint8Array(await packBytes('qpc4', '1'))).toEqual(new Uint8Array([65]));
		expect(library.failures.qpc4).toBeUndefined();
		vi.mocked(invoke).mockRejectedValueOnce('checksum');
		await expect(packBytes('qpc4', '1')).rejects.toBe('checksum');
		expect(diagnose).toHaveBeenLastCalledWith('font', 'read', 'checksum', {
			resourcePack: 'qpc4',
			provider: 'packs',
			resourceStep: 'read'
		});
	} finally {
		track.mockRestore();
		diagnose.mockRestore();
	}
});

it('retries the pack catalog after the network comes back', async () => {
	const pack = { id: 'riwayat', size: 10, fonts: 0, version: '1', sha256: 'trusted' };
	let requests = 0;
	vi.mocked(invoke).mockImplementation(async (command, args) => {
		if (command === 'resource_list') return {};
		if (command === 'resource_catalog') {
			const { provider, refresh } = args as { provider: string; refresh: boolean };
			if (provider === 'packs' && refresh) {
				if (++requests === 1) throw Error('offline');
				return { synced: Date.now(), items: [pack] };
			}
			return { synced: 0, items: [] };
		}
		if (command === 'resource_read') return [65];
	});
	library.catalogs.packs = { synced: 0, items: [] };
	await syncLibrary(true);
	expect(library.failures.packs).toBe(true);
	expect(new Uint8Array(await packBytes('riwayat', '1'))).toEqual(new Uint8Array([65]));
	expect(requests).toBe(2);
});
