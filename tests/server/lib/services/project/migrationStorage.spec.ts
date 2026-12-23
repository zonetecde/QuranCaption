import { expect, it, vi } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Quran } from '$lib/classes/quran/Quran';
import * as capabilities from '$lib/platform/capabilities';
import { Utilities } from '$lib/core/Utilities';
import { globalState } from '$lib/runes/globalState.svelte';
import { projectOf } from '$lib/editor/session/projectSession';
import {
	discover,
	transfer,
	selectLegacy,
	releaseSelection,
	restoreGroups,
	type Source
} from '$lib/services/project/migration/transfer';

const { files, blocked } = vi.hoisted(() => ({
	files: new Map<string, string>(),
	blocked: new Set<string>()
}));
vi.mock('@tauri-apps/api/path', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/path')>()),
	appDataDir: async () => '/data/qc',
	dataDir: async () => '/data',
	join: async (...parts: string[]) => parts.join('/').replaceAll('//', '/').replace(/\/$/, '')
}));
vi.mock('@tauri-apps/plugin-fs', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/plugin-fs')>()),
	exists: async (path: string) => files.has(path),
	readDir: async (folder: string) => {
		if (blocked.has(folder)) throw Error('EACCES');
		return [...files.keys()]
			.filter((p) => p.startsWith(folder + '/') && !p.slice(folder.length + 1).includes('/'))
			.map((p) => ({ name: p.slice(folder.length + 1), isFile: true }));
	},
	readTextFile: async (path: string) => files.get(path),
	mkdir: async (path: string) => files.set(path, ''),
	writeTextFile: async (path: string, raw: string) => files.set(path, raw),
	remove: async (path: string) => files.delete(path),
	copyFile: async (a: string, b: string) => files.set(b, files.get(a)!),
	rename: async (a: string, b: string) => {
		if (blocked.has(b)) throw Error('ENOSPC');
		files.set(b, files.get(a)!);
		files.delete(a);
	}
}));

it('isolates damaged files, resumes failed publication and never overwrites an edited copy', async () => {
	initializeClassRegistry();
	vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
	const root = '/data/qc/projects',
		min = '/data/com.minbarcaption/projects',
		library = '/data/qc/v4/projects/';
	expect(await discover()).toEqual({ sources: [], denied: [] });
	files.set(min, '');
	files.set(min + '/1.json', 'broken');
	expect((await discover()).sources[0].origin).toBe('Minbar Caption');
	files.set('/data/qc/assets/source.mp3', 'audio');
	files.set(root, '');
	files.set(root + '/2.json.bak', '');
	files.set(root + '/nested/4.json', '');
	files.set(library + '1.json', 'existing');
	const original = {
		detail: { id: 1, name: 'نسخة' },
		content: {
			assets: [
				{
					fileName: 'source.mp3',
					filePath: '/data/qc/assets/source.mp3',
					id: 10,
					type: 'audio',
					duration: { ms: 500 }
				}
			],
			timeline: {
				tracks: ['CustomClip', 'Subtitle', 'Video', 'Audio'].map((type) => ({ type, clips: [] }))
			},
			projectTranslation: { addedTranslationEditions: [], versesTranslations: {} },
			videoStyle: { styles: ['global', 'arabic'].map((target) => ({ target, categories: [] })) }
		}
	};
	const path = root + '/1.json';
	files.set(path, JSON.stringify(original));
	blocked.add(min);
	expect((await discover()).denied).toEqual(['Minbar Caption']);
	blocked.clear();
	const { sources } = await discover();
	expect(sources).toHaveLength(2);
	const progress = vi.fn();
	expect((await transfer(sources[1], [], progress)).status).toBe('failed');
	const random = vi.spyOn(Utilities, 'randomId').mockReturnValueOnce(1).mockReturnValueOnce(2);
	blocked.add(library + '2.json');
	const failure = await transfer(sources[0], [], progress);
	expect(failure.error).toContain('ENOSPC');
	expect((await discover(true)).sources).toEqual(sources);
	expect(files.has(library + '2.json')).toBe(false);
	expect((await discover()).sources).toEqual(sources);
	expect(globalState.userProjectsDetails.some((p) => p.id === 2)).toBe(false);
	blocked.clear();
	random.mockRestore();
	const copied = await transfer(sources[0], [], progress);
	expect(copied.status, copied.error).toBe('done');
	expect(
		projectOf(globalState.userProjectsDetails.find((p) => p.id === copied.id)!)
	).toBeUndefined();
	const target = library + copied.id + '.json';
	const saved = JSON.parse(files.get(target)!);
	const media = saved.content.assets[0].filePath;
	expect(media).toBe('/data/qc/assets/source.mp3');
	expect([...files.keys()].some((path) => path.startsWith('/data/qc/v4/assets/'))).toBe(false);
	expect(files.get('/data/qc/assets/source.mp3')).toBe('audio');
	saved.detail.name = 'Edit';
	const edited = JSON.stringify(saved);
	files.set(target, edited);
	expect((await discover()).sources).toEqual([sources[1]]);
	expect(await transfer(sources[0], [], progress)).toMatchObject({
		status: 'duplicate',
		id: copied.id
	});
	expect(files.get(path)).toBe(JSON.stringify(original));
	files.delete(target);
	expect((await discover(true)).sources).toEqual([sources[1]]);
	expect((await discover()).sources).toEqual(sources);
	files.set(target, edited);
	original.detail.name = 'Revised';
	files.set(path, JSON.stringify(original));
	expect((await discover()).sources).toEqual(sources);
	expect((await transfer(sources[0], [], progress)).status).toBe('changed');
	const revised = await transfer(sources[0], [], progress, true);
	expect(revised.status).toBe('done');
	expect(revised.id).not.toBe(copied.id);
	expect(files.get(target)).toBe(edited);
	expect(files.get(library + '1.json')).toBe('existing');
	expect(files.get(path)).toBe(JSON.stringify(original));
	const selected: Source[] = [];
	const backup = '/selection.json';
	const item = {
		projectId: 3,
		projectName: 'Test',
		order: 0,
		source: { kind: 'file', value: '/audio.mp3' }
	};
	files.set(library + '1.json', JSON.stringify({ ...saved, detail: { ...saved.detail, id: 1 } }));
	const group = {
		createdAt: '2025-01-01',
		updatedAt: '2025-01-03',
		version: 1,
		id: 12,
		name: 'Group',
		projects: [item]
	};
	const entry = { ...original, detail: { ...original.detail, id: 3, batchId: 12 } };
	files.set(backup, JSON.stringify({ version: 2, projects: [entry], batches: [group] }));
	expect(await selectLegacy([backup], selected)).toEqual([]);
	const imported = await transfer(selected[0], [], progress);
	expect(imported.batch).toBe(true);
	await restoreGroups(selected, [imported]);
	expect(imported.batch).toBe(false);
	const linked = JSON.parse(files.get(library + imported.id + '.json')!);
	expect(linked.detail.batchId).toBeGreaterThan(0);
	expect(linked.detail.batchId).not.toBe(12);
	await releaseSelection(selected);
	expect(files.has(selected[0].path)).toBe(false);
	expect(files.has(backup)).toBe(true);
	vi.spyOn(capabilities, 'isAndroid', 'get').mockReturnValue(true);
	original.detail.id = 4;
	files.set(path, JSON.stringify(original));
	const android = await transfer(sources[0], [], progress);
	const androidMedia = JSON.parse(files.get(library + android.id + '.json')!).content.assets[0]
		.filePath;
	expect(androidMedia).toBe('/data/qc/v4/assets/' + android.id + '/0-source.mp3');
	expect(files.get(androidMedia)).toBe('audio');
	expect(files.get(media)).toBe('audio');
	vi.restoreAllMocks();
});
