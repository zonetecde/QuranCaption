import { afterEach, expect, it, vi } from 'vitest';
import { remove } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';

vi.mock('@tauri-apps/plugin-fs', () => ({ remove: vi.fn(async () => {}) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.resetModules();
	vi.clearAllMocks();
});

it.each(['windows', 'macos', 'android'])('keeps local paths on %s', async (platform) => {
	vi.stubEnv('TAURI_ENV_PLATFORM', platform);
	const { materializeSelectedFile } = await import('$lib/platform/files');
	expect(await materializeSelectedFile('/media/a.mp4', 42)).toBe('/media/a.mp4');
	expect(invoke).not.toHaveBeenCalled();
});

it('copies a document URI into Android project storage', async () => {
	vi.stubEnv('TAURI_ENV_PLATFORM', 'android');
	const { materializeSelectedFile } = await import('$lib/platform/files');
	const uri = 'content://documents/123';
	vi.mocked(invoke).mockResolvedValue('/media/42/a.mp4');
	expect(await materializeSelectedFile(uri, 42)).toBe('/media/42/a.mp4');
	expect(invoke).toHaveBeenCalledWith('import_android_media', { uri, projectId: 42 });
});

it.each([true, false])('releases only the Android import copy (valid: %s)', async (valid) => {
	vi.stubEnv('TAURI_ENV_PLATFORM', 'android');
	const { withSelectedFile } = await import('$lib/platform/files');
	vi.mocked(invoke).mockResolvedValue('/private/copy.qc');
	const read = vi.fn().mockImplementation(async (path: string) => {
		expect(remove).not.toHaveBeenCalled();
		if (!valid) throw new Error('archive');
		return path;
	});
	const result = withSelectedFile('content://provider/42', read);
	if (valid) await expect(result).resolves.toBe('/private/copy.qc');
	else await expect(result).rejects.toThrow('archive');
	expect(remove).toHaveBeenCalledExactlyOnceWith('/private/copy.qc');
});

it('never removes a selected local file', async () => {
	const { withSelectedFile } = await import('$lib/platform/files');
	await withSelectedFile('/projects/original.qc', vi.fn().mockResolvedValue('ok'));
	expect(remove).not.toHaveBeenCalled();
});

it('uses native Tauri path operations for Android exports', async () => {
	vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
	const { join, basename, extname } = await import('$lib/platform/android/path');
	await join('/data', 'exports', '7.json');
	await basename('/data/7.json', '.json');
	await extname('/data/7.json');
	expect(invoke).toHaveBeenCalledWith(
		'plugin:path|join',
		{
			paths: ['/data', 'exports', '7.json']
		},
		undefined
	);
	expect(invoke).toHaveBeenCalledWith(
		'plugin:path|basename',
		{
			path: '/data/7.json',
			ext: '.json'
		},
		undefined
	);
	expect(invoke).toHaveBeenCalledWith('plugin:path|extname', { path: '/data/7.json' }, undefined);
});

it('loads the Android version from the application WebView', async () => {
	vi.stubEnv('TAURI_ENV_PLATFORM', 'android');
	vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
	vi.mocked(invoke).mockResolvedValue('1.2.62');
	const { VersionService } = await import('$lib/services/app/VersionService.svelte');
	expect(await VersionService.getAppVersion()).toBe('1.2.62');
	expect(invoke).toHaveBeenCalledWith('plugin:app|version', {}, undefined);
});
