import { cleanup, render } from 'vitest-browser-svelte';
import { page } from '@vitest/browser/context';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { tick } from 'svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import SettingsModal from '$lib/components/settings/Settings.svelte';
import DonationProgressBar, {
	donationProgress
} from '$lib/components/home/DonationProgressBar.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { VersionService } from '$lib/services/app/VersionService.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

const ui = globalState.uiState;
const original = globalState.settings;
const tab = ui.settingsTab;
const direct = ui.openSettingsSectionDirectly;
const open = ui.isSettingsOpen;
beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	ui.openSettingsSectionDirectly = true;
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'getAppVersion').mockResolvedValue('4');
});
afterEach(async () => {
	cleanup();
	vi.restoreAllMocks();
	globalState.settings = original;
	ui.settingsTab = tab;
	ui.openSettingsSectionDirectly = direct;
	ui.isSettingsOpen = open;
	setLocale('en');
	await page.viewport(1440, 900);
});

test('isolates drafts, focuses invalid email and confirms a changed retry without losing files', async () => {
	await page.viewport(1440, 900);
	const warn = vi.spyOn(console, 'warn');
	const requests: FormData[] = [];
	vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
		if (!(init?.body instanceof FormData)) return new Response(null, { status: 503 });
		const body = init.body;
		requests.push(body);
		if (requests.length === 1) throw Error('offline');
		return Response.json({ id: JSON.parse(String(body.get('report'))).id }, { status: 201 });
	});
	await ModalManager.settingsModal();
	expect(ui.settingsTab).toBe('support');
	let view = render(SettingsModal, { resolve: vi.fn() });
	await view.getByRole('button', { name: 'Report a bug', exact: true }).click();
	for (const label of ['Bug title', 'What happens?', 'What should happen?', 'Steps to reproduce'])
		await view.getByLabelText(label).fill('example');
	const email = view.getByPlaceholder('name@example.com');
	await email.fill('test..example@example.com');
	await view.getByRole('button', { name: 'Send', exact: true }).click();
	expect(document.activeElement).toBe(email.element());
	expect(requests).toHaveLength(0);
	await email.fill('test@example.org');
	const input = view.container.querySelector<HTMLInputElement>('input[type=file]')!;
	const transfer = new DataTransfer();
	transfer.items.add(new File(['one'], 'a.txt'));
	input.files = transfer.files;
	input.dispatchEvent(new Event('change', { bubbles: true }));
	await tick();
	expect(view.getByText(/a\.txt/).elements()).toHaveLength(1);
	ui.settingsTab = 'review';
	await tick();
	await view.getByRole('button', { name: '4 / 5' }).click();
	expect((email.element() as HTMLInputElement).value).toBe('');
	ui.settingsTab = 'bug';
	await tick();
	await view.getByRole('button', { name: 'Send', exact: true }).click();
	await expect.element(view.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
	await ModalManager.settingsModal();
	cleanup();
	await ModalManager.settingsModal();
	view = render(SettingsModal, { resolve: vi.fn() });
	await expect.element(view.getByLabelText('Bug title')).toHaveValue('example');
	await expect.element(view.getByPlaceholder('name@example.com')).toHaveValue('test@example.org');
	await expect.element(view.getByText(/a\.txt/)).toBeVisible();
	await view.getByLabelText('Bug title').fill('Edited');
	await view.getByRole('button', { name: 'Retry', exact: true }).click();
	expect(requests).toHaveLength(1);
	await view.getByRole('button', { name: 'Send as new' }).click();
	await view.getByRole('button', { name: 'Report another bug' }).click();
	const reports = requests.map((body) => JSON.parse(String(body.get('report'))));
	expect(reports[1].id).not.toBe(reports[0].id);
	expect(reports[1].title).toBe('Edited');
	expect(requests[1].getAll('attachment').map((file) => (file as File).name)).toEqual([
		'qc-settings.json',
		'a.txt'
	]);
	expect(requests[1].has('project')).toBe(false);
	expect((view.getByLabelText('Bug title').element() as HTMLInputElement).value).toBe('');
	expect(warn.mock.calls.flat().join(' ')).not.toContain('ownership_invalid_mutation');
});

test('shares concurrent donation requests across mounts and recovers after expiry and failure', async () => {
	const now = Date.now();
	const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
	const send = vi
		.spyOn(globalThis, 'fetch')
		.mockImplementation(async () => Response.json({ goal: 250, currentAmount: 12 }));
	render(DonationProgressBar, { inline: true });
	render(DonationProgressBar);
	await Promise.all([donationProgress(), donationProgress()]);
	cleanup();
	render(DonationProgressBar, { inline: true });
	await tick();
	expect(send).toHaveBeenCalledTimes(1);
	await donationProgress('minbar-caption');
	expect(send).toHaveBeenCalledTimes(2);
	clock.mockReturnValue(now + 300000);
	send.mockRejectedValueOnce(Error('offline'));
	await expect(donationProgress()).rejects.toThrow('offline');
	await donationProgress();
	expect(send).toHaveBeenCalledTimes(4);
});

test('edits independent filename models from home and restores the Speech preview on reopen', async () => {
	ui.settingsTab = 'default-values';
	const view = render(SettingsModal, { resolve: vi.fn() });
	const quran = globalState.settings!.defaultValuesSettings.exportFileNameFormat;
	await view.getByRole('button', { name: 'Speech / video' }).click();
	await view.getByLabelText('Default export file name').fill('Test-{project_name}-{speaker}.mp4');
	await view.getByRole('button', { name: 'Quran recitation' }).click();
	expect(globalState.settings!.defaultValuesSettings.exportFileNameFormat).toBe(quran);
	cleanup();
	const again = render(SettingsModal, { resolve: vi.fn() });
	await again.getByRole('button', { name: 'Speech / video' }).click();
	expect(again.container.querySelector('output')?.textContent).toMatch(/^Test-.+-Speaker\.mp4$/);
});

test('preserves input on a compact RTL form when a request fails', async () => {
	await page.viewport(390, 844);
	loadLocale('ar');
	setLocale('ar');
	ui.settingsTab = 'idea';
	vi.spyOn(globalThis, 'fetch').mockResolvedValue(
		Response.json({ error: 'rate', retryAfter: 42 }, { status: 429 })
	);
	const view = render(SettingsModal, { resolve: vi.fn() });
	view.container.dir = 'rtl';
	for (const field of view.container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
		'form input, form textarea'
	)) {
		field.value = field.type === 'email' ? 'test@example.org' : 'فكرة';
		field.dispatchEvent(new Event('input', { bubbles: true }));
	}
	view.container.querySelector<HTMLFormElement>('form')!.requestSubmit();
	await expect
		.element(view.getByRole('alert'))
		.toHaveTextContent(new Intl.NumberFormat('ar', { style: 'unit', unit: 'second' }).format(42));
	cleanup();
	await ModalManager.settingsModal();
	const reopened = render(SettingsModal, { resolve: vi.fn() });
	expect(reopened.container.querySelector('textarea')?.value).toBe('فكرة');
	await expect
		.element(reopened.getByRole('alert'))
		.toHaveTextContent(new Intl.NumberFormat('ar', { style: 'unit', unit: 'second' }).format(42));
});
