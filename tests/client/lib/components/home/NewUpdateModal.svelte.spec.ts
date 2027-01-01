import { chooseOption } from '../select';
import { afterEach, expect, test, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import NewUpdateModal from '$lib/components/home/modals/NewUpdateModal.svelte';
import { VersionService, type ReleaseEntry } from '$lib/services/app/VersionService.svelte';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }));

const notes: ReleaseEntry = {
	id: 'QC-4.0.5',
	version: '4.0.5',
	title: 'تحسين التصدير',
	summary: 'ملخّص الإصدار',
	markdown: [
		'## إصلاحات',
		'**Heading**',
		'- Item with `code`',
		'![External image](https://www.example.org/tracker.png)',
		'<img src="https://www.example.org/tracker2.png" onerror="alert(1)">',
		'[Blocked](javascript:alert%281%29)',
		'[Allowed](https://www.example.org/release)'
	].join('\r\n\r\n'),
	level: 'normal',
	date: '2026-12-22'
};
const previous = { ...notes, id: 'QC-4.0.4', version: '4.0.4', title: 'Version antérieure' };

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	VersionService.latestUpdate = null;
	VersionService.history = [];
	VersionService.checkState = 'idle';
	VersionService.updateState = 'idle';
	VersionService.desktopFailure = null;
	VersionService.updateError = null;
	document.documentElement.dir = 'ltr';
});

test.each([
	['en', "What's New", 1280],
	['fr', 'Quoi de neuf', 390],
	['ar', 'ما هو الجديد', 390],
	['id', 'Apa yang baru', 390]
] as const)('renders safe release history in %s', async (language, title, width) => {
	await page.viewport(width, 800);
	loadLocale(language);
	setLocale(language);
	document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
	vi.spyOn(VersionService, 'checkForUpdates').mockImplementation(async () => {
		VersionService.checkState = 'ready';
		VersionService.latestUpdate = notes;
		VersionService.history = [notes, previous];
		return { update: notes, history: [notes, previous] };
	});
	const { container } = render(NewUpdateModal, { mode: 'history', entry: notes, resolve: vi.fn() });
	await vi.waitFor(() => expect(container.querySelector('.release-notes')).toBeTruthy());
	expect(container.querySelector('h2')?.textContent?.toLowerCase()).toContain(title.toLowerCase());
	expect(container.querySelectorAll('h3')).toHaveLength(1);
	expect(container.querySelector('.release-content')?.getAttribute('dir')).toBe('auto');
	expect(container.querySelectorAll('img, script, iframe')).toHaveLength(0);
	expect([...container.querySelectorAll('a')].map((link) => link.href)).toEqual([
		'https://www.example.org/release'
	]);
	expect(container.querySelector('code')?.textContent).toBe('code');
	if (width > 640) {
		await page.getByRole('button', { name: previous.version }).click();
	} else {
		await chooseOption(container.querySelector('.release-select .panel-select'), previous.id);
	}
	await vi.waitFor(() => expect(container.querySelector('h3')?.textContent).toBe(previous.title));
});

test('renders only GitHub attachments in both release formats and leaves code samples intact', async () => {
	loadLocale('fr');
	setLocale('fr');
	const url = 'https://github.com/user-attachments/assets/cc8fcbd3-30b0-49ce-8349-f477fb0648b3';
	const tag = '<img width="1399" height="898" alt="image" src="' + url + '" />';
	const entry = {
		...notes,
		markdown: [
			tag,
			'![Markdown](' + url + ')',
			'`' + tag + '`',
			'![Untrusted](' + url + '?tracker=1)',
			'<img src="' + url + '" onerror="alert(1)">'
		].join('\n\n')
	};
	VersionService.history = [entry];
	vi.spyOn(VersionService, 'checkForUpdates').mockResolvedValue(null);
	const { container } = render(NewUpdateModal, { mode: 'history', entry, resolve: vi.fn() });
	const images = [...container.querySelectorAll('.release-notes img')];
	expect(images.map((image) => image.getAttribute('src'))).toEqual([url, url]);
	expect(images.map((image) => image.getAttribute('alt'))).toEqual(['image', 'Markdown']);
	expect(container.querySelector('[onerror]')).toBeNull();
	expect(container.querySelector('code')?.textContent).toBe(tag);
});

test('opens the failed release only on request, even when viewing older notes', async () => {
	loadLocale('fr');
	setLocale('fr');
	vi.mocked(openUrl).mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'checkForUpdates').mockResolvedValue(null);
	VersionService.latestUpdate = notes;
	VersionService.history = [notes, previous];
	VersionService.updateState = 'error';
	VersionService.updateError = 'manifest';
	VersionService.desktopFailure = {
		version: notes.version,
		detail: 'QC-4.0.5 / manifest / Manifest timeout (30s)',
		url: 'https://github.com/zonetecde/QuranCaption/releases/tag/QC-4.0.5'
	};
	render(NewUpdateModal, { mode: 'history', entry: previous, resolve: vi.fn() });
	expect(openUrl).not.toHaveBeenCalled();
	await expect.element(page.getByText(/Manifest timeout/)).toBeVisible();
	const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
	await page.getByRole('button', { name: /Copier l’erreur/ }).click();
	expect(write).toHaveBeenCalledWith('QC-4.0.5 / manifest / Manifest timeout (30s)');
	await page.getByRole('button', { name: /Télécharger manuellement sur GitHub/ }).click();
	expect(openUrl).toHaveBeenCalledWith(
		'https://github.com/zonetecde/QuranCaption/releases/tag/QC-4.0.5'
	);
	VersionService.latestUpdate = previous;
	await expect
		.element(page.getByRole('button', { name: /Télécharger manuellement sur GitHub/ }))
		.not.toBeInTheDocument();
});
