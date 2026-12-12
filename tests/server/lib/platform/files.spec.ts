import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

afterEach(() => {
	vi.unstubAllEnvs();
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
