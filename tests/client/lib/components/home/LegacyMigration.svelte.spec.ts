import { isAndroid } from '$lib/platform/capabilities';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from '@vitest/browser/context';
import { render, cleanup } from 'vitest-browser-svelte';
import { get } from 'svelte/store';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import LegacyMigration from '$lib/components/home/LegacyMigration.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';
import { readThumbnail, migrationThumbnail } from '$lib/services/project/projectThumbnail';
import { open } from '@tauri-apps/plugin-dialog';
import { discover, transfer, selectLegacy } from '$lib/services/project/migration/transfer';
import '../../../../../src/app.css';

vi.mock('$lib/services/project/projectThumbnail', { spy: true });
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));
vi.mock('$lib/services/project/migration/transfer', () => ({
	discover: vi.fn(),
	restoreGroups: vi.fn(),
	selectLegacy: vi.fn(),
	releaseSelection: vi.fn(),
	localEditions: async () => [],
	transfer: vi.fn()
}));
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.resetAllMocks();
	globalState.userProjectsDetails = [];
	localStorage.removeItem('migration-v4-complete');
	localStorage.removeItem('migration-v4');
	document.documentElement.dir = 'ltr';
});

test('skips an empty first scan', async () => {
	vi.mocked(discover).mockResolvedValue({ sources: [], denied: [] });
	const close = vi.fn();
	render(LegacyMigration, { automatic: true, close });
	await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
	expect(document.querySelector('[role=dialog]')).toBeNull();
});

for (const lang of ['fr', 'en', 'ar', 'id'] as const)
	test('shows both sources, progress and individual results in ' + lang, async () => {
		const mobile = lang === 'ar' || lang === 'id';
		await page.viewport(mobile ? 375 : 1100, mobile ? 812 : 760);
		loadLocale(lang);
		setLocale(lang);
		document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
		vi.mocked(discover).mockResolvedValue({
			sources: [
				{ origin: 'Quran Caption 3', name: '01', path: 'a' },
				{ origin: 'Minbar Caption', name: '02', path: 'b' }
			],
			denied: []
		});
		const pending = Promise.withResolvers<void>();
		vi.mocked(transfer)
			.mockResolvedValueOnce({ status: 'done', id: 10, name: '01' })
			.mockImplementationOnce(async (_s, _e, progress) => {
				progress('Al-Mulk — Muhammad Al-Luhaidan');
				await pending.promise;
				return {
					status: 'warning',
					name: '02'.repeat(60),
					id: 11,
					missing: ['folder/'.repeat(20) + 'audio.wav']
				};
			});
		const close = vi.fn();
		const screen = render(LegacyMigration, { automatic: true, close });
		const copy = get(LL).home.migration;
		const button = screen.getByRole('button', { name: copy.start() + ' (2)' });
		await expect.element(button).toBeVisible();
		const panel = document.querySelector<HTMLElement>('[role=dialog]')!;
		expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
		await page.screenshot({ path: '__screenshots__/migration-' + lang + '.png', element: panel });
		const backup = screen.getByRole('button', { name: copy.choose() });
		expect(backup.element().getBoundingClientRect().top).toBeGreaterThan(
			button.element().getBoundingClientRect().top
		);
		await screen.getByRole('button', { name: get(LL).common.close() }).click();
		await expect.element(screen.getByText(copy.warningClose())).toBeVisible();
		expect(close).not.toHaveBeenCalled();
		await screen.getByRole('button', { name: copy.resume() }).click();
		if (isAndroid) {
			expect(screen.getByRole('radio').elements()).toHaveLength(0);
		} else {
			await expect.element(screen.getByRole('radio').first()).toBeChecked();
			await expect
				.element(screen.getByRole('radio', { name: copy.recentPreviews() }))
				.toBeChecked();
			await screen.getByRole('button', { name: copy.previewHint() }).hover();
			await expect.element(screen.getByRole('tooltip')).toBeVisible();
			await screen.getByRole('radio', { name: copy.noPreviews() }).click();
		}
		await button.click();
		await vi.waitFor(() => expect(transfer).toHaveBeenCalledTimes(2));
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
		await expect.element(screen.getByText('1 / 2')).toBeVisible();
		expect(panel.textContent).toContain('50%');
		expect(panel.textContent).toContain(get(LL).exporterMonitor.elapsed());
		expect(panel.textContent).toContain(get(LL).exporterMonitor.remaining());
		expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
		if (lang === 'fr' || lang === 'ar')
			await page.screenshot({
				path: '__screenshots__/migration-progress-' + lang + '.png',
				element: panel
			});
		pending.resolve();
		await expect.element(screen.getByText(copy.report())).toBeVisible();
		expect(panel.textContent).toContain('audio.wav');
		expect(readThumbnail).not.toHaveBeenCalled();
		const list = panel.querySelector('ul')!;
		expect(list.querySelectorAll('li')).toHaveLength(2);
		expect(list.querySelectorAll('button')).toHaveLength(0);
		expect(list.querySelectorAll('[role=img]')).toHaveLength(1);
		expect(list.querySelector('li [role=img]')?.getAttribute('aria-label')).toBe(copy.done());
		expect(list.textContent).toContain(copy.warning());
		expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth + 1);
		expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
		if (lang === 'fr')
			await page.screenshot({ path: '__screenshots__/migration-report.png', element: panel });
		await screen.getByRole('button', { name: copy.library() }).click();
		expect(close).toHaveBeenCalledOnce();
	});

for (const mode of ['recentPreviews', 'allPreviews'] as const)
	test.skipIf(isAndroid)('generates only missing previews for ' + mode, async () => {
		loadLocale('en');
		setLocale('en');
		const copy = get(LL).home.migration;
		const sources = Array.from({ length: 31 }, (_, i) => ({
			name: String(i + 1),
			path: String(i),
			origin: 'Quran Caption 3' as const
		}));
		globalState.userProjectsDetails = Array.from({ length: 32 }, (_, i) => ({
			id: i + 1,
			name: String(i + 1),
			updatedAt: new Date(i)
		})) as typeof globalState.userProjectsDetails;
		vi.mocked(discover).mockResolvedValue({ sources, denied: [] });
		vi.mocked(transfer).mockImplementation(async (s) => ({
			status: 'done',
			id: Number(s.name),
			name: s.name
		}));
		vi.mocked(migrationThumbnail).mockResolvedValue();
		vi.mocked(readThumbnail).mockImplementation(async (id) =>
			id === 3 ? { key: 'ok', jpeg: 'image' } : undefined
		);
		const load = vi
			.spyOn(ProjectService, 'load')
			.mockResolvedValue({} as Awaited<ReturnType<typeof ProjectService.load>>);
		const view = render(LegacyMigration, { automatic: true, close: vi.fn() });
		if (mode === 'allPreviews') await view.getByRole('radio', { name: copy[mode]() }).click();
		await view.getByRole('button', { name: copy.start() + ' (31)' }).click();
		await expect.element(view.getByText(copy.report())).toBeVisible();
		expect(load.mock.calls[0]).toEqual([31]);
		expect(load).not.toHaveBeenCalledWith(3);
		expect(load).not.toHaveBeenCalledWith(32);
		expect(migrationThumbnail).toHaveBeenCalledTimes(mode === 'recentPreviews' ? 29 : 30);
	});

test('checks the entire library from settings even beyond 30 projects', async () => {
	loadLocale('en');
	setLocale('en');
	globalState.userProjectsDetails = Array.from({ length: 60 }, (_, i) => ({
		id: i + 1,
		name: String(i + 1),
		updatedAt: new Date(i)
	})) as typeof globalState.userProjectsDetails;
	vi.mocked(readThumbnail).mockImplementation(async (id) =>
		id === 1 ? { key: 'waveform', peaks: [1] } : { key: 'ok', jpeg: 'image' }
	);
	vi.mocked(migrationThumbnail).mockResolvedValue();
	const load = vi
		.spyOn(ProjectService, 'load')
		.mockResolvedValue({} as Awaited<ReturnType<typeof ProjectService.load>>);
	const view = render(LegacyMigration, { automatic: false, previewsOnly: true, close: vi.fn() });
	await expect
		.element(view.getByRole('status'))
		.toHaveTextContent(get(LL).home.migration.created());
	expect(load).toHaveBeenCalledExactlyOnceWith(1);
	expect(migrationThumbnail).toHaveBeenCalledOnce();
});

test('chooses a backup instead of local projects and requires explicit dismissal after Escape', async () => {
	loadLocale('en');
	setLocale('en');
	const close = vi.fn();
	vi.mocked(discover).mockResolvedValue({
		sources: [{ origin: 'Quran Caption 3', name: '1.json', path: 'x' }],
		denied: []
	});
	vi.mocked(open).mockResolvedValue(['saved.json']);
	vi.mocked(selectLegacy).mockImplementation(async (_files, sources) => {
		sources.push({ origin: 'JSON / ZIP', path: 'y', name: 'saved.json' });
		return [];
	});
	const view = render(LegacyMigration, { automatic: true, close });
	const copy = get(LL).home.migration;
	await view.getByRole('button', { name: copy.choose() }).click();
	await expect.element(view.getByText('JSON / ZIP', { exact: true })).toBeVisible();
	expect(view.getByText('Quran Caption 3', { exact: true }).elements()).toHaveLength(0);
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
	await expect.element(view.getByText(copy.warningClose())).toBeVisible();
	expect(close).not.toHaveBeenCalled();
	await view.getByRole('button', { name: copy.skip() }).click();
	expect(close).toHaveBeenCalledOnce();
	expect(transfer).not.toHaveBeenCalled();
});
