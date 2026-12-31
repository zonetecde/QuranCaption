import '../../../../../src/app.css';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { get } from 'svelte/store';
import Settings from '$lib/classes/settings/Settings.svelte';
import DefaultValuesSettings from '$lib/components/settings/DefaultValuesSettings.svelte';
import TelemetrySettings from '$lib/components/settings/TelemetrySettings.svelte';
import SettingsModal from '$lib/components/settings/Settings.svelte';
import { settingTargets } from '$lib/components/settings/settingTargets';
import { preferences } from '$lib/i18n/preferences';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { chooseOption } from '../select';

const invoke = vi.hoisted(() => vi.fn().mockResolvedValue(false));
vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke
}));
vi.mock('$lib/platform/capabilities', async (original) => ({
	...(await original<typeof import('$lib/platform/capabilities')>()),
	isAndroid: true,
	isMobile: true,
	isWindows: false,
	isIOS: false,
	desktopShortcuts: false
}));

const status = {
	preference: 3,
	sharing: false,
	compatibility_mode: 2,
	compatibility_recovery: 2,
	compatibility_rules: 'test',
	basic: false
};
const ui = globalState.uiState;
const original = globalState.settings;
const {
	settingsTab,
	isSettingsOpen,
	openSettingsSectionDirectly,
	showExportMonitor,
	searchPanel,
	feedbackSource
} = ui;

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue();
	invoke
		.mockReset()
		.mockImplementation(async (command) => (command === 'android_compatibility' ? status : false));
});

afterEach(async () => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	globalState.settings = original;
	Object.assign(ui, {
		settingsTab,
		isSettingsOpen,
		openSettingsSectionDirectly,
		showExportMonitor,
		searchPanel,
		feedbackSource
	});
	await page.viewport(1440, 900);
	setLocale('en');
});

test('respects a saved opt-out and waits for Android before reflecting either change', async () => {
	const view = render(TelemetrySettings);
	const toggle = view.getByRole('switch', { name: /Share Android stability/ });
	await expect.element(toggle).toBeEnabled();
	expect(invoke).toHaveBeenCalledWith('android_compatibility', { share: undefined });
	await expect.element(toggle).not.toBeChecked();
	const pending = Promise.withResolvers<typeof status>();
	invoke.mockReturnValueOnce(pending.promise);
	await toggle.click();
	expect(invoke).toHaveBeenLastCalledWith('android_compatibility', { share: true });
	await expect.element(toggle).toBeDisabled();
	await expect.element(toggle).not.toBeChecked();
	pending.resolve({ ...status, sharing: true });
	await expect.element(toggle).toBeChecked();
	await toggle.click();
	expect(invoke).toHaveBeenLastCalledWith('android_compatibility', { share: false });
	await expect.element(toggle).not.toBeChecked();
	expect(Settings.save).not.toHaveBeenCalled();
});

test.each(['en', 'fr', 'ar', 'id'] as const)(
	'reports a failed withdrawal next to the switch and allows a retry in %s',
	async (locale) => {
		loadLocale(locale);
		setLocale(locale);
		invoke.mockResolvedValueOnce({ ...status, sharing: true });
		const view = render(TelemetrySettings);
		const toggle = view.getByRole('switch', { name: get(preferences).deviceStability() });
		await expect.element(toggle).toBeChecked();
		invoke.mockRejectedValueOnce(new Error('offline'));
		await toggle.click();
		const alert = view.getByRole('alert');
		await expect.element(alert).toHaveTextContent(get(preferences).deviceStabilityError());
		expect(alert.element().closest('[data-setting]')).toHaveAttribute(
			'data-setting',
			'device-stability'
		);
		await expect.element(toggle).toBeChecked();
		await toggle.click();
		await expect.element(toggle).not.toBeChecked();
		await expect.element(view.getByRole('alert')).not.toBeInTheDocument();
	}
);

test('shows the saved preference independently of maximum recovery and preserves Vulkan zero', async () => {
	const view = render(DefaultValuesSettings);
	await expect
		.element(view.getByRole('switch', { name: /Share Android stability/ }))
		.not.toBeInTheDocument();
	const mode = view.getByRole('button', { name: /Preview compatibility mode/ });
	await expect.element(mode).toHaveTextContent('Automatic (recommended)');
	await expect.element(view.getByText(/switched to maximum compatibility mode/)).toBeVisible();
	expect(view.container.textContent).not.toContain('Device protections are active');
	invoke.mockResolvedValueOnce(2).mockResolvedValueOnce({ ...status, preference: 0 });
	await chooseOption(mode.element(), '0');
	expect(invoke).toHaveBeenCalledWith('android_preview_mode', { mode: 0 });
	expect(invoke).toHaveBeenLastCalledWith('android_compatibility');
	await expect.element(mode).toHaveTextContent('Vulkan');
});

test('keeps preview errors next to the mode selector', async () => {
	const view = render(DefaultValuesSettings);
	const mode = view.getByRole('button', { name: /Preview compatibility mode/ });
	await expect.element(mode).toBeEnabled();
	invoke.mockRejectedValueOnce(new Error('unavailable'));
	await chooseOption(mode.element(), '1');
	await expect
		.element(view.getByRole('alert'))
		.toHaveTextContent(get(preferences).previewModeError());
	await expect.element(mode).toHaveTextContent('Automatic (recommended)');
});

test('distinguishes device protections from a recovered crash', async () => {
	invoke.mockResolvedValueOnce({ ...status, compatibility_recovery: 0 });
	const view = render(DefaultValuesSettings);
	await expect.element(view.getByText(/Device protections are active/)).toBeVisible();
	expect(view.container.textContent).not.toContain('After a crash during preview');
});

test('opens Telemetry from the phone list without changing a saved translation preference', async () => {
	await page.viewport(320, 640);
	vi.stubGlobal('isTauri', true);
	globalState.settings!.exportSettings.shareTranslationSplits = false;
	const view = render(SettingsModal, { resolve: vi.fn() });
	await view.getByRole('button', { name: 'Telemetry' }).click();
	await expect.element(view.getByRole('heading', { name: 'Telemetry' })).toBeVisible();
	await expect
		.element(view.getByRole('switch', { name: 'Share my translation splits' }))
		.not.toBeChecked();
	await expect.element(view.getByRole('switch', { name: /Share Android stability/ })).toBeEnabled();
	await expect
		.element(view.getByRole('switch', { name: /Automatically send future/ }))
		.not.toBeChecked();
	const panel = view.container.querySelector('[data-settings-content]')!;
	expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
	expect(Settings.save).not.toHaveBeenCalled();
});

test('opens the switch from the phone settings search without opting in', async () => {
	await page.viewport(390, 844);
	const view = render(SettingsModal, { resolve: vi.fn() });
	await view.getByRole('searchbox', { name: 'Search settings' }).fill('stability');
	await view.getByRole('button', { name: 'Share Android stability statistics' }).click();
	const toggle = view.getByRole('switch', { name: /Share Android stability/ });
	await expect.element(toggle).toBeVisible();
	await expect.element(toggle).not.toBeChecked();
	expect(ui.settingsTab).toBe('telemetry');
	expect(invoke).not.toHaveBeenCalledWith('android_compatibility', { share: expect.any(Boolean) });
});

test('finds and reveals the Android switch in French and English without enabling sharing', async () => {
	loadLocale('fr');
	setLocale('fr');
	const targets = settingTargets(get(LL), true).filter(([, , item]) => item === 'device-stability');
	expect(targets).toHaveLength(1);
	expect(targets[0].slice(0, 3)).toEqual([
		'telemetry',
		'Partager les statistiques de stabilité Android',
		'device-stability'
	]);
	const { prepare, rank, reveal } = await import('$lib/components/shell/search/navigate');
	const { entries, index } = prepare('fr', true, false);
	expect(rank('télémétrie', entries, index)[0].id).toBe('settings.preferences.telemetry');
	expect(rank('telemetry', entries, index)[0].id).toBe('settings.preferences.telemetry');
	const [target] = rank('stabilité Android', entries, index);
	expect(target.id).toBe('setting:default-values:device-stability');
	expect(rank('share Android stability', entries, index)[0].id).toBe(target.id);
	const view = render(SettingsModal, { resolve: vi.fn() });
	expect(await reveal(target)).toBe(true);
	const section = view.container.querySelector('[data-setting="device-stability"]');
	expect(section?.getAnimations().length).toBeGreaterThan(0);
	await expect
		.element(view.getByRole('switch', { name: /statistiques de stabilité/ }))
		.not.toBeChecked();
	expect(invoke).not.toHaveBeenCalledWith('android_compatibility', { share: expect.any(Boolean) });
});
