import { chooseOption, openOptions } from '../select';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { invoke } from '@tauri-apps/api/core';
import Settings from '$lib/classes/settings/Settings.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { get } from 'svelte/store';
import { globalState } from '$lib/runes/globalState.svelte';
import LL, { locale, setLocale } from '$lib/i18n/i18n-svelte';
import { library } from '$lib/services/translations/translationCatalog.svelte';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import FirstLaunchLanguageModal from '$lib/components/home/modals/FirstLaunchLanguageModal.svelte';
import LanguageSwitcher from '$lib/components/shared/LanguageSwitcher.svelte';
import FirstLaunchSetup from '$lib/components/home/FirstLaunchSetup.svelte';
import '../../../../../src/app.css';

const platform = vi.hoisted(() => ({ mediaTools: 'managed' }));
vi.mock('$lib/platform/capabilities', async (original) => ({
	...(await original<typeof import('$lib/platform/capabilities')>()),
	capabilities: platform
}));
vi.mock('$lib/runes/globalState.svelte', () => ({
	globalState: { settings: { persistentUiState: { hasSelectedLanguage: true } } }
}));
vi.mock('$lib/classes/settings/Settings.svelte', () => ({ default: { save: vi.fn() } }));
vi.mock('$lib/services/styles/FontProvider', () => ({ default: { loadLayout: vi.fn() } }));
vi.mock('$lib/services/app/AnalyticsService', () => ({
	AnalyticsService: { track: vi.fn(), diagnose: vi.fn() }
}));
vi.mock('$lib/services/translations/translationCatalog.svelte', async (original) => ({
	...(await original<typeof import('$lib/services/translations/translationCatalog.svelte')>()),
	library: { catalogs: {}, installed: {}, progress: {} },
	localLibrary: vi.fn(),
	syncLibrary: vi.fn()
}));
vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn(),
	Channel: class {}
}));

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

test('offers the same four interface languages on first launch and in settings', async () => {
	loadLocale('ar');
	const modal = render(FirstLaunchLanguageModal, { confirm: vi.fn() });
	const choices = modal.container.querySelectorAll('button[aria-pressed]');
	expect(Array.from(choices, (choice) => choice.querySelector('bdi')?.textContent)).toEqual([
		'English',
		'Français',
		'العربية',
		'Bahasa Indonesia'
	]);
	await modal.getByRole('button', { name: 'العربية' }).click();
	expect(get(locale)).toBe('ar');
	await modal.getByRole('button', { name: get(LL).home.continue() }).click();
	expect(globalState.settings!.persistentUiState.language).toBe('ar');

	const settings = render(LanguageSwitcher);
	const select = settings.container.querySelector<HTMLButtonElement>('.panel-select')!;
	expect(
		(await openOptions(select)).map(
			(option) => option.querySelector<HTMLElement>('[data-value]')!.dataset.value
		)
	).toEqual(['en', 'fr', 'ar', 'id']);
	expect(select.value).toBe('ar');
	for (const language of ['fr', 'id', 'ar', 'en'] as const) {
		loadLocale(language);
		await chooseOption(select, language);
		expect(get(locale)).toBe(language);
		expect(globalState.settings!.persistentUiState.language).toBe(language);
		expect(settings.container.querySelector('label')?.textContent).toBe(get(LL).common.language());
	}
	expect(Settings.save).toHaveBeenCalledTimes(5);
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
	const next = screen.getByRole('button', { name: 'Continue', exact: true });
	await expect.element(next).toBeDisabled();
	expect(document.body.textContent).not.toContain('yt-dlp');
	await screen.getByRole('button', { name: 'Install', exact: true }).click();
	await expect.element(screen.getByRole('alert')).toBeVisible();
	await expect.element(next).toBeDisabled();
	expect(complete).not.toHaveBeenCalled();
	await screen.getByRole('button', { name: 'Install', exact: true }).click();
	await next.click();
	expect(complete).toHaveBeenCalledOnce();
});

test('requires a connection on a fresh Android profile without invoking desktop tools', async () => {
	platform.mediaTools = 'native';
	vi.mocked(QPCFontProvider.loadLayout).mockRejectedValueOnce('offline');
	const complete = vi.fn();
	const screen = render(FirstLaunchSetup, { complete });
	await expect.element(screen.getByRole('alert')).toHaveTextContent('Connect to the internet');
	const next = screen.getByRole('button', { name: 'Continue', exact: true });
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
		version_output: name + ' version 9',
		error_code: null,
		attempts: []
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
