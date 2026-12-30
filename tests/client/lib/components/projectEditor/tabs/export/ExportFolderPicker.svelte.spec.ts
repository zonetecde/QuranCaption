import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { open } from '@tauri-apps/plugin-dialog';
import { mkdir } from '@tauri-apps/plugin-fs';
import Settings from '$lib/classes/settings/Settings.svelte';
import ExportFolderPicker from '$lib/components/projectEditor/tabs/export/ExportFolderPicker.svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/globalState.svelte';
import ExportService from '$lib/services/export/ExportService';
import { isAndroid } from '$lib/platform/capabilities';

vi.mock('@tauri-apps/plugin-dialog', { spy: true });
vi.mock('@tauri-apps/plugin-fs', { spy: true });
vi.mock('@tauri-apps/api/path', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/path')>()),
	videoDir: async () => '/Videos',
	downloadDir: async () => '/Downloads',
	desktopDir: async () => '/Desktop',
	appDataDir: async () => '/data',
	isAbsolute: async (folder: string) => folder.startsWith('/'),
	join: async (...parts: string[]) => parts.join('/').replaceAll('//', '/')
}));

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

test('accepte la saisie sans allonger les favoris et conserve le sélecteur système', async () => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	const save = vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	const settings = globalState.settings.persistentUiState;
	const key = isAndroid ? 'androidExportFolder' : 'videoExportFolder';
	const screen = render(ExportFolderPicker);
	const field = screen.getByRole('combobox');
	await field.click();
	await field.fill('010');
	await userEvent.keyboard('{Enter}');
	expect(settings[key]).toBe('010');
	await field.click();
	expect(screen.getByRole('option').all()).toHaveLength(isAndroid ? 4 : 5);
	await field.fill('wrong');
	await userEvent.keyboard('{Escape}');
	expect(settings[key]).toBe('010');
	expect(save).toHaveBeenCalledTimes(1);
	await field.click();
	await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
	expect(settings[key]).toBe(isAndroid ? 'Quran Caption' : '/Videos');
	if (isAndroid) return;
	vi.mocked(open).mockResolvedValue('/selected');
	await field.click();
	await screen.getByRole('option', { name: /Choose another folder/ }).click();
	expect(settings[key]).toBe('/selected');
	await field.click();
	await field.fill('/another path');
	await userEvent.tab();
	expect(settings[key]).toBe('/another path');
});

test.skipIf(isAndroid)('crée le dossier relatif au premier export', async () => {
	globalState.settings = new Settings();
	globalState.settings.persistentUiState.videoExportFolder = '010';
	const fs = await import('@tauri-apps/plugin-fs');
	vi.mocked(fs.exists).mockResolvedValue(false);
	vi.mocked(mkdir).mockResolvedValue(undefined);
	expect(await ExportService.getExportFolder()).toBe('/data/v4/exports/010');
	expect(mkdir).toHaveBeenCalledWith('/data/v4/exports/010', { recursive: true });
});
