import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, test, vi } from 'vitest';
import CrashReport, {
	automaticReports,
	automaticAttachments
} from '$lib/components/modals/CrashReport.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

loadLocale('en');
setLocale('en');

const invoke = vi.hoisted(() => vi.fn());
vi.mock('$lib/platform/capabilities', () => ({ isAndroid: true, isWindows: false }));
vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke
}));
const report = { id: 'a'.repeat(32), version: '4.1.4', time: Date.now(), size: 1024 };

afterEach(() => {
	automaticReports.set(false);
	automaticAttachments.set(true);
	invoke.mockReset();
	cleanup();
});

test.each([
	['preview', 'The video preview stopped unexpectedly'],
	['export', 'The export engine stopped unexpectedly'],
	['main', 'Quran Caption closed unexpectedly']
])('identifies the failed Android component %s', async (component, title) => {
	invoke.mockResolvedValueOnce([{ ...report, component }]).mockResolvedValueOnce(0);
	render(CrashReport);
	await vi.waitFor(() =>
		expect(document.querySelector('#crash-title')?.textContent?.trim()).toBe(title)
	);
});

test.each([
	['preview', 'The video preview stopped responding'],
	['export', 'The export engine stopped responding'],
	['main', 'Quran Caption stopped responding']
])('identifies an Android freeze in %s and sends a summary', async (component, title) => {
	invoke.mockResolvedValueOnce([{ ...report, component, anr: true }]).mockResolvedValueOnce(0);
	render(CrashReport);
	await vi.waitFor(() =>
		expect(document.querySelector('#crash-title')?.textContent?.trim()).toBe(title)
	);
	expect(document.querySelector('dialog section strong')?.textContent).toContain('Freeze report');
	expect(document.querySelector('dialog section input')).toBeNull();
	expect(document.querySelector('dialog section p')?.textContent).toContain('battery temperature');
	expect(invoke).not.toHaveBeenCalledWith('resolve_crash', expect.anything());
	document.querySelector<HTMLButtonElement>('dialog .send')!.click();
	await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeNull());
	expect(invoke).toHaveBeenLastCalledWith(
		'resolve_crash',
		expect.objectContaining({ id: report.id, send: true, attach: false })
	);
	expect(localStorage.getItem('qc-send-crash-reports')).toBeNull();
});

test('automatic sending excludes freeze files and still honors crash attachment consent', async () => {
	const anr = { ...report, id: 'b'.repeat(32), anr: true };
	automaticReports.set(true);
	invoke.mockResolvedValueOnce([anr, report]).mockResolvedValueOnce(0);
	render(CrashReport);
	await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(4));
	expect(invoke).toHaveBeenNthCalledWith(
		3,
		'resolve_crash',
		expect.objectContaining({ id: anr.id, send: true, attach: false })
	);
	expect(invoke).toHaveBeenNthCalledWith(
		4,
		'resolve_crash',
		expect.objectContaining({ id: report.id, send: true, attach: true })
	);
	expect(document.querySelector('dialog[open]')).toBeNull();
});

test('Android keeps ordinary restarts silent', async () => {
	invoke.mockResolvedValueOnce([]).mockResolvedValueOnce(0);
	render(CrashReport);
	await vi.waitFor(() =>
		expect(invoke).toHaveBeenLastCalledWith('android_preview_mode', { notice: true })
	);
	expect(document.querySelector('dialog[open]')).toBeNull();
});

test('the first crash shows the active mode without requiring permission to send a report', async () => {
	invoke.mockResolvedValueOnce([report]).mockResolvedValueOnce(1);
	render(CrashReport);
	await vi.waitFor(() =>
		expect(document.querySelector('dialog[open] .recovery')?.textContent).toContain('OpenGL ES')
	);
	document.querySelector<HTMLButtonElement>('dialog .skip')!.click();
	await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeNull());
	expect(invoke).toHaveBeenLastCalledWith('resolve_crash', {
		id: report.id,
		send: false,
		attach: false
	});
	expect(localStorage.getItem('qc-send-crash-reports')).toBeNull();
});

test('an unrelated crash shows just the report', async () => {
	invoke.mockResolvedValueOnce([report]).mockResolvedValueOnce(0);
	render(CrashReport);
	await vi.waitFor(() => expect(document.querySelector('dialog[open] section')).toBeTruthy());
	expect(document.querySelector('dialog .recovery')).toBeNull();
});

test.each([true, false])(
	'maximum mode stays visible with automatic reporting online=%s',
	async (online) => {
		automaticReports.set(true);
		invoke.mockResolvedValueOnce([report]).mockResolvedValueOnce(2);
		if (online) invoke.mockResolvedValueOnce(undefined);
		else invoke.mockRejectedValueOnce('offline');
		render(CrashReport);
		await vi.waitFor(() =>
			expect(document.querySelector('dialog[open] #crash-help')?.textContent).toContain(
				'maximum compatibility'
			)
		);
		expect(document.querySelector('dialog section')).toBeNull();
		document.querySelector<HTMLButtonElement>('dialog .send')!.click();
		await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeNull());
		expect(invoke).toHaveBeenCalledTimes(3);
	}
);
