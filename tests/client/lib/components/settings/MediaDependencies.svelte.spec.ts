import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { copyExportText } from '$lib/components/export/monitor';
import FirstLaunchSetup from '$lib/components/home/FirstLaunchSetup.svelte';
import MediaDependencies from '$lib/components/settings/MediaDependencies.svelte';
import MediaInstallHelp from '$lib/components/settings/MediaInstallHelp.svelte';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), Channel: class {} }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('$lib/services/app/AnalyticsService', () => ({
	AnalyticsService: { track: vi.fn(), diagnose: vi.fn() }
}));
vi.mock('$lib/components/export/monitor', () => ({ copyExportText: vi.fn() }));
vi.mock('$lib/platform/capabilities', () => ({
	isMobile: false,
	capabilities: { mediaTools: 'bundled' }
}));
vi.mock('$lib/runes/globalState.svelte', () => ({ globalState: {} }));
vi.mock('$lib/components/shared/LanguageSwitcher.svelte', () => ({ default: vi.fn() }));
vi.mock('$lib/components/home/modals/FirstLaunchLanguageModal.svelte', () => ({
	default: vi.fn()
}));
vi.mock('$lib/services/styles/FontProvider', () => ({ default: { loadLayout: vi.fn() } }));
vi.mock('$lib/services/translations/translationCatalog.svelte', () => ({
	library: { catalogs: {}, installed: {}, progress: {} },
	localLibrary: vi.fn(),
	syncLibrary: vi.fn()
}));

beforeEach(() => {
	vi.resetAllMocks();
	loadLocale('en');
	setLocale('en');
});

afterEach(cleanup);

const missing = {
	package: 'media',
	state: 'missing',
	availableVersion: '9.1',
	revision: 3,
	size: 75_500_000,
	zipSize: 264_300_000,
	windowsBuild: 26100
};

it('reports both attempts before opening Details and keeps the WinGet fallback until detection succeeds', async () => {
	const ready = vi.fn();
	const failure = {
		code: 'installation',
		step: 'ffprobe',
		os_code: 32,
		detail: 'C:\\Users\\Private\\ffprobe.exe'
	};
	vi.mocked(invoke)
		.mockResolvedValueOnce([missing])
		.mockRejectedValueOnce(failure)
		.mockRejectedValueOnce(failure)
		.mockResolvedValueOnce([missing])
		.mockResolvedValueOnce([{ ...missing, state: 'detected' }]);
	render(MediaDependencies, { onRequiredState: ready, onSkip: vi.fn() });
	await page.getByRole('button', { name: 'Install', exact: true }).click();
	expect(AnalyticsService.track).toHaveBeenCalledWith(
		'media_tools_install_failed',
		expect.objectContaining({ archive: '7z', os_code: 32, install_step: 'ffprobe' })
	);
	expect(document.querySelector('code')).toBeNull();
	await page.getByRole('button', { name: /Retry.*ZIP/ }).click();
	expect(AnalyticsService.track).toHaveBeenCalledWith(
		'media_tools_install_failed',
		expect.objectContaining({ archive: 'zip', total_bytes: missing.zipSize })
	);
	expect(JSON.stringify(vi.mocked(AnalyticsService.track).mock.calls)).not.toContain('Private');
	await expect.element(page.getByText(/click “Detect again”/)).toBeVisible();
	await page.getByRole('button', { name: 'Copy', exact: true }).click();
	expect(copyExportText).toHaveBeenCalledWith('winget install --id Gyan.FFmpeg --exact');
	const detect = page.getByRole('button', { name: 'Detect again' });
	await detect.click();
	expect(ready).toHaveBeenLastCalledWith(false);
	expect(document.querySelector('code')).not.toBeNull();
	await detect.click();
	expect(ready).toHaveBeenLastCalledWith(true);
	expect(document.querySelector('[role=alert]')).toBeNull();
});

it('treats a failed post-install check as a failure and still allows skipping', async () => {
	const skip = vi.fn();
	vi.mocked(invoke).mockResolvedValue([missing]);
	render(MediaDependencies, { onRequiredState: vi.fn(), onSkip: skip });
	await page.getByRole('button', { name: 'Install', exact: true }).click();
	await page.getByRole('button', { name: 'Continue without installing' }).click();
	expect(skip).toHaveBeenCalledOnce();
	expect(AnalyticsService.track).toHaveBeenCalledWith(
		'media_tools_install_failed',
		expect.objectContaining({ install_step: 'postcheck' })
	);
});

it('offers a manual install after a bundled FFprobe failure and rechecks both tools', async () => {
	const ffmpeg = {
		name: 'ffmpeg',
		resolved_path: '/usr/bin/ffmpeg',
		version_output: 'ffmpeg version 8',
		attempts: [],
		package_manager: 'apt-get'
	};
	const broken = [ffmpeg, { name: 'ffprobe', error_code: 'BINARY_NOT_FOUND', attempts: [] }];
	vi.mocked(invoke)
		.mockResolvedValueOnce(broken)
		.mockResolvedValueOnce(broken)
		.mockResolvedValueOnce([
			ffmpeg,
			{
				name: 'ffprobe',
				resolved_path: '/usr/bin/ffprobe',
				version_output: 'ffprobe version 8',
				attempts: []
			}
		]);
	render(FirstLaunchSetup, { complete: vi.fn() });
	const retry = page.getByRole('button', { name: 'Retry' });
	await expect.element(retry).toBeVisible();
	expect(document.querySelector('code')).toBeNull();
	expect(AnalyticsService.track).toHaveBeenCalledWith(
		'media_tools_detection_failed',
		expect.objectContaining({
			archive: 'bundled',
			install_step: 'ffprobe',
			error_code: 'binary_not_found'
		})
	);
	await retry.click();
	await expect
		.element(
			page.getByText(
				import.meta.env.TAURI_ENV_PLATFORM === 'macos'
					? 'brew install ffmpeg'
					: 'sudo apt-get install ffmpeg'
			)
		)
		.toBeVisible();
	await expect.element(page.getByText(/click “Retry”/)).toBeVisible();
	await retry.click();
	await expect.element(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
});

it.each([
	['brew', 'brew install ffmpeg'],
	['pacman', 'sudo pacman -S ffmpeg'],
	['dnf', 'sudo dnf install ffmpeg-free'],
	['zypper', 'sudo zypper install ffmpeg'],
	['apk', 'sudo apk add ffmpeg'],
	['unknown', null]
])('only suggests the known command for %s', (manager, command) => {
	render(MediaInstallHelp, { manager });
	expect(document.querySelector('code')?.textContent ?? null).toBe(command);
});
