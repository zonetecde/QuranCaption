import { afterEach, expect, test, vi } from 'vitest';
import { page } from '@vitest/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import NewUpdateModal from '$lib/components/home/modals/NewUpdateModal.svelte';
import { VersionService, type ReleaseEntry } from '$lib/services/app/VersionService.svelte';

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
		await page.getByRole('combobox').selectOptions(previous.id);
	}
	await vi.waitFor(() => expect(container.querySelector('h3')?.textContent).toBe(previous.title));
});
