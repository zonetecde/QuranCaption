import { cleanup, render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { tick } from 'svelte';
import { fillPresetThumbnails } from '$lib/components/projectEditor/tabs/styleEditor/presets/actions/localActions';
import { exists } from '@tauri-apps/plugin-fs';
import { presetRepairs } from '$lib/services/project/migration/settings';
import * as migration from '$lib/services/project/migration/transfer';
import '../../../../../src/app.css';
import ModalManager from '$lib/components/modals/ModalManager';
import { automaticReports, automaticAttachments } from '$lib/components/modals/CrashReport.svelte';
import SettingsModal from '$lib/components/settings/Settings.svelte';
import DonationProgressBar, {
	donationProgress
} from '$lib/components/home/DonationProgressBar.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { VersionService } from '$lib/services/app/VersionService.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

vi.mock('$lib/components/projectEditor/tabs/styleEditor/presets/actions/localActions', {
	spy: true
});
vi.mock('@tauri-apps/plugin-fs', { spy: true });
vi.mock('$lib/services/project/migration/settings', { spy: true });
vi.mock('$lib/services/project/migration/transfer', { spy: true });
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
	vi.useRealTimers();
	globalState.settings = original;
	ui.settingsTab = tab;
	ui.openSettingsSectionDirectly = direct;
	ui.isSettingsOpen = open;
	setLocale('en');
	await page.viewport(1440, 900);
});

test('groups automatic crash reports and their attachment in Telemetry only', async () => {
	await page.viewport(1440, 900);
	ui.settingsTab = 'bug';
	const view = render(SettingsModal, { resolve: vi.fn() });
	expect(view.container.querySelector('[data-setting="automatic-crashes"]')).toBeNull();
	vi.stubGlobal('isTauri', true);
	try {
		await view.getByRole('button', { name: 'Telemetry' }).click();
		const reports = view.getByRole('switch', { name: 'Automatically send future crash reports' });
		const attach = view.getByRole('switch', { name: 'Attach the diagnostic file' });
		await expect.element(reports).not.toBeChecked();
		await expect.element(attach).not.toBeInTheDocument();
		await reports.click();
		await expect.element(attach).toBeChecked();
		expect(localStorage.getItem('qc-send-crash-reports')).toBe('yes');
		await attach.click();
		expect(localStorage.getItem('qc-send-crash-reports')).toBe('summary');
		await reports.click();
		expect(localStorage.getItem('qc-send-crash-reports')).toBeNull();
		await expect.element(attach).not.toBeInTheDocument();
		expect(Settings.save).not.toHaveBeenCalled();
	} finally {
		automaticReports.set(false);
		automaticAttachments.set(true);
		vi.unstubAllGlobals();
	}
});

test('attaches filtered render diagnostics without displaying them in the bug form', async () => {
	const send = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
		if (!(init?.body instanceof FormData)) return new Response(null, { status: 503 });
		return Response.json({ id: JSON.parse(String(init.body.get('report'))).id }, { status: 201 });
	});
	AnalyticsService.diagnose(
		'preview',
		'render',
		'Render panic: index_out_of_bounds at media/video.rs:353:9'
	);
	AnalyticsService.diagnose('video_export', 'render', 'permission denied /Users/private/movie.mp4');
	await ModalManager.settingsModal();
	const view = render(SettingsModal, { resolve: vi.fn() });
	await view.getByRole('button', { name: 'Report a bug', exact: true }).click();
	expect(view.container.querySelector('[data-setting="render-log"]')).toBeNull();
	expect(view.container.textContent).not.toContain('index_out_of_bounds');
	for (const label of ['Bug title', 'What happens?', 'What should happen?', 'Steps to reproduce'])
		await view.getByLabelText(label).fill('example');
	await view.getByPlaceholder('name@example.com').fill('test@example.org');
	await view.getByRole('button', { name: 'Send', exact: true }).click();
	await vi.waitFor(() => expect(send).toHaveBeenCalled());
	const body = send.mock.calls.find(([, init]) => init?.body instanceof FormData)?.[1]
		?.body as FormData;
	const file = body.get('attachment') as File;
	expect(file.name).toBe('qc-settings.json');
	const text = JSON.parse(await file.text()).renderDiagnostics;
	expect(text).toContain('index_out_of_bounds at media/video.rs:353:9');
	expect(text).toContain('video_export render permission');
	expect(text).not.toContain('private');
	await view.getByRole('button', { name: 'Report another bug' }).click();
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
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(2099, 0, 15, 12));
	const now = Date.now();
	const send = vi
		.spyOn(globalThis, 'fetch')
		.mockImplementation(async () =>
			Response.json({ goal: 250, currentAmount: 12, updatedAt: new Date().toISOString() })
		);
	render(DonationProgressBar, { inline: true });
	render(DonationProgressBar);
	await Promise.all([donationProgress(), donationProgress()]);
	cleanup();
	render(DonationProgressBar, { inline: true });
	await tick();
	expect(send).toHaveBeenCalledTimes(1);
	await donationProgress('minbar-caption');
	expect(send).toHaveBeenCalledTimes(2);
	vi.setSystemTime(now + 300000);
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
	reopened.container.dir = 'rtl';
	await reopened.getByRole('button', { name: 'اقتراح فكرة', exact: true }).click();
	expect(reopened.container.querySelector('textarea')?.value).toBe('فكرة');
	await expect
		.element(reopened.getByRole('alert'))
		.toHaveTextContent(new Intl.NumberFormat('ar', { style: 'unit', unit: 'second' }).format(42));
});

test('generates only missing local preset thumbnails from About', async () => {
	ui.settingsTab = 'about';
	const settings = globalState.settings!;
	vi.mocked(exists).mockImplementation(async (path) => path === 'kept.jpg');
	settings.savedVideoStylePresets = [
		{ id: 1, thumbnail: 'kept.jpg' },
		{ id: 2 },
		{ id: 3, thumbnail: 'lost.jpg' }
	] as Settings['savedVideoStylePresets'];
	vi.mocked(fillPresetThumbnails).mockImplementationOnce(async (previous, targets, progress) => {
		progress(1);
		settings.savedVideoStylePresets = previous.map((item) => ({ ...item, thumbnail: 'kept.jpg' }));
		return targets.length;
	});
	const view = render(SettingsModal, { resolve: vi.fn() });
	const generate = view.getByRole('button', { name: 'Generate local preset thumbnails' });
	await expect.element(generate).toBeVisible();
	expect(generate.element().previousElementSibling?.textContent).toContain(
		'Generate missing thumbnails'
	);
	await generate.click();
	await expect.element(generate).not.toBeInTheDocument();
	expect(vi.mocked(fillPresetThumbnails).mock.calls[0][1].map((p) => p.id)).toEqual([2, 3]);
});

test('offers a one-time preset repair below thumbnails only for affected installations', async () => {
	ui.settingsTab = 'about';
	const settings = globalState.settings!;
	settings.legacySettingsImported = true;
	const initial = render(SettingsModal, { resolve: vi.fn() });
	expect(initial.container.textContent).not.toContain('Fix presets');
	cleanup();
	settings.legacyPresetRepairPending = true;
	const previous = settings.savedVideoStylePresets;
	vi.mocked(presetRepairs).mockResolvedValueOnce({ previous, next: [] });
	const view = render(SettingsModal, { resolve: vi.fn() });
	const fix = view.getByRole('button', { name: 'Fix presets' });
	await expect.element(fix).toBeVisible();
	expect(fix.element().previousElementSibling?.textContent).toContain(
		'Generate missing thumbnails'
	);
	await fix.click();
	await expect.element(fix).not.toBeInTheDocument();
	expect(Settings.save).toHaveBeenCalledWith([]);
	expect(settings.legacyPresetRepairPending).toBe(false);
});

test('aligns About actions, opens only an offered update above settings and resumes pending transfers', async () => {
	await page.viewport(1440, 900);
	ui.settingsTab = 'about';
	const resolve = vi.fn();
	const scan = vi
		.mocked(migration.discover)
		.mockClear()
		.mockResolvedValue({
			sources: [{ origin: 'Quran Caption 3', path: 'x', name: '1.json' }],
			denied: []
		});
	const offer = {
		id: 'v4',
		version: '4.0.1',
		title: 'New version',
		summary: '',
		date: '',
		markdown: '',
		level: 'normal'
	} as const;
	const check = vi
		.spyOn(VersionService, 'checkForUpdates')
		.mockResolvedValue({ update: null, history: [] });
	vi.spyOn(VersionService, 'track').mockImplementation(() => {});
	const view = render(SettingsModal, { resolve });
	view.container.classList.add('modal-wrapper', 'z-[10000]!');
	const transfer = view.getByRole('button', { name: 'Transfer older projects' });
	await expect.element(transfer).toBeVisible();
	expect(transfer.element().nextElementSibling?.textContent).toContain(
		'Generate missing thumbnails'
	);
	const labels = [...view.container.querySelectorAll('.pref-entry > span')];
	expect(new Set(labels.map((l) => l.getBoundingClientRect().left)).size).toBe(1);
	const button = view.getByRole('button', { name: 'Check for updates' });
	await button.click();
	expect(check).toHaveBeenCalledOnce();
	expect(document.querySelector('[data-update-modal]')).toBeNull();
	await view.getByRole('button', { name: 'Release history' }).click();
	await vi.waitFor(() =>
		expect(document.querySelector('#update-heading')?.textContent).toContain('Release history')
	);
	expect(check).toHaveBeenCalledWith(true);
	const layer = document.querySelector<HTMLElement>('[data-update-modal]')!;
	expect(Number(getComputedStyle(layer).zIndex)).toBeGreaterThan(10000);
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
	await tick();
	expect(resolve).not.toHaveBeenCalled();
	expect(layer.isConnected).toBe(false);
	VersionService.latestUpdate = offer;
	check.mockResolvedValue({ update: offer, history: [] });
	await button.click();
	await vi.waitFor(() =>
		expect(document.querySelector('[data-update-modal] h3')?.textContent).toContain(offer.title)
	);
	expect(check).toHaveBeenCalledTimes(3);
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
	VersionService.latestUpdate = null;
	await transfer.click();
	await expect
		.element(view.getByRole('button', { name: 'Transfer all projects (1)' }))
		.toBeVisible();
	expect(scan).toHaveBeenCalledOnce();
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
	await expect
		.element(view.getByRole('button', { name: 'Close without transferring' }))
		.toBeVisible();
	expect(resolve).not.toHaveBeenCalled();
	view.container.classList.remove('modal-wrapper', 'z-[10000]!');
	cleanup();
	scan.mockResolvedValue({ sources: [], denied: [] });
	const empty = render(SettingsModal, { resolve });
	await tick();
	expect(empty.getByRole('button', { name: 'Transfer older projects' }).elements()).toHaveLength(0);
	await empty.getByRole('button', { name: 'Generate missing thumbnails' }).click();
	await expect.element(empty.getByText('Thumbnails created · 0')).toBeVisible();
	localStorage.removeItem('migration-v4-complete');
	localStorage.removeItem('migration-v4');
});
