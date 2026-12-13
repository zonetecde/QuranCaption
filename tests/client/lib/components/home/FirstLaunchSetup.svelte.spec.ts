import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { invoke } from '@tauri-apps/api/core';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { library } from '$lib/services/translationCatalog.svelte';
import QPCFontProvider from '$lib/services/FontProvider';
import FirstLaunchSetup from '$lib/components/home/FirstLaunchSetup.svelte';
import '../../../../../src/app.css';

const platform = vi.hoisted(() => ({ mediaTools: 'managed' }));
vi.mock('$lib/platform/capabilities', () => ({ capabilities: platform }));
vi.mock('$lib/runes/main.svelte', () => ({
	globalState: { settings: { persistentUiState: { hasSelectedLanguage: true } } }
}));
vi.mock('$lib/classes/Settings.svelte', () => ({ default: { save: vi.fn() } }));
vi.mock('$lib/services/FontProvider', () => ({ default: { loadLayout: vi.fn() } }));
vi.mock('$lib/services/translationCatalog.svelte', () => ({
	library: { catalogs: {}, installed: {}, progress: {} },
	localLibrary: vi.fn(),
	syncLibrary: vi.fn()
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), Channel: class {} }));

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	library.catalogs = {};
	vi.mocked(QPCFontProvider.loadLayout).mockResolvedValue(undefined);
});
afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

test('keeps startup hidden while detecting media tools on an existing profile', async () => {
	platform.mediaTools = 'managed';
	library.catalogs.packs = { synced: 1, items: [] };
	const detection = Promise.withResolvers<unknown>();
	vi.mocked(invoke).mockReturnValueOnce(detection.promise);
	const complete = vi.fn();
	const screen = render(FirstLaunchSetup, { complete });

	await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('media_dependencies_status'));
	expect(document.body.textContent).not.toContain('Checking media tools…');
	await expect
		.element(screen.getByText('Welcome to Quran Caption', { exact: true }))
		.not.toBeVisible();
	expect(complete).not.toHaveBeenCalled();

	detection.resolve([{ package: 'media', state: 'detected' }]);
	await expect.poll(() => complete.mock.calls.length).toBe(1);
});

test('blocks Windows until installation succeeds without requiring the optional download tools', async () => {
	platform.mediaTools = 'managed';
	const tool = { package: 'media', state: 'missing', size: 75000000, revision: 1 };
	vi.mocked(invoke)
		.mockResolvedValueOnce([tool, { ...tool, package: 'yt-dlp' }])
		.mockRejectedValueOnce('network')
		.mockResolvedValueOnce([{ ...tool, state: 'installed' }]);
	const complete = vi.fn();
	const screen = render(FirstLaunchSetup, { complete });
	const next = screen.getByRole('button', { name: 'Continue' });
	await expect.element(next).toBeDisabled();
	expect(document.body.textContent).not.toContain('yt-dlp');
	await screen.getByRole('button', { name: 'Install' }).click();
	await expect.element(screen.getByRole('alert')).toBeVisible();
	await expect.element(next).toBeDisabled();
	expect(complete).not.toHaveBeenCalled();
	await screen.getByRole('button', { name: 'Install' }).click();
	await next.click();
	expect(complete).toHaveBeenCalledOnce();
});

test('requires a connection on a fresh Android profile without invoking desktop tools', async () => {
	platform.mediaTools = 'native';
	vi.mocked(QPCFontProvider.loadLayout).mockRejectedValueOnce('offline');
	const complete = vi.fn();
	const screen = render(FirstLaunchSetup, { complete });
	await expect.element(screen.getByRole('alert')).toHaveTextContent('Connect to the internet');
	const next = screen.getByRole('button', { name: 'Continue' });
	await expect.element(next).toBeDisabled();
	await screen.getByRole('button', { name: 'Retry' }).click();
	await next.click();
	expect(complete).toHaveBeenCalledOnce();
	expect(invoke).not.toHaveBeenCalled();
});

test('rechecks both macOS executables and accepts an installed offline profile', async () => {
	platform.mediaTools = 'bundled';
	library.catalogs.packs = { synced: 1, items: [] };
	vi.mocked(QPCFontProvider.loadLayout).mockRejectedValueOnce('offline');
	const tools = ['ffmpeg', 'ffprobe'].map((name) => ({
		name,
		resolved_path: '/app/' + name,
		version_output: name + ' version 9'
	}));
	vi.mocked(invoke).mockResolvedValueOnce(tools.slice(0, 1)).mockResolvedValueOnce(tools);
	const complete = vi.fn();
	const screen = render(FirstLaunchSetup, { complete });
	await expect.element(screen.getByRole('alert')).toHaveTextContent('Reinstall');
	expect(complete).not.toHaveBeenCalled();
	await screen.getByRole('button', { name: 'Retry' }).click();
	await expect.poll(() => complete.mock.calls.length).toBe(1);
	expect(invoke).toHaveBeenCalledWith('diagnose_media_binaries', { requiredOnly: true });
});
