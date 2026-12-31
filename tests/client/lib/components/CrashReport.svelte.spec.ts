import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, test, vi } from 'vitest';
import CrashReport, {
	automaticReports,
	automaticAttachments
} from '$lib/components/modals/CrashReport.svelte';
import { renderDiagnostics } from '$lib/services/app/analyticsDiagnostics';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

loadLocale('en');
setLocale('en');

const invoke = vi.hoisted(() => vi.fn());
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

test('a normal restart does not show a crash prompt', async () => {
	invoke.mockResolvedValueOnce([]);
	render(CrashReport);
	await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('pending_crashes'));
	expect(document.querySelector('dialog[open]')).toBeNull();
});

test('declining deletes only the current report and never opts in', async () => {
	invoke.mockResolvedValueOnce([report]).mockResolvedValueOnce(undefined);
	render(CrashReport);
	await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeTruthy());
	expect(invoke).toHaveBeenCalledTimes(1);
	expect(document.querySelector('dialog input.automatic')).toBeNull();
	document.querySelector<HTMLButtonElement>('dialog .skip')!.click();
	await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeNull());
	expect(invoke).toHaveBeenLastCalledWith('resolve_crash', {
		id: report.id,
		send: false,
		attach: false
	});
	expect(localStorage.getItem('qc-send-crash-reports')).toBeNull();
});

test('a manual retry does not change automatic reporting or the saved attachment choice', async () => {
	// Le navigateur peut conserver les diagnostics d’un autre scénario.
	renderDiagnostics.set('');
	invoke
		.mockResolvedValueOnce([report])
		.mockRejectedValueOnce('offline')
		.mockResolvedValueOnce(undefined);
	render(CrashReport);
	await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeTruthy());
	document.querySelector<HTMLInputElement>('dialog section input')!.click();
	const send = document.querySelector<HTMLButtonElement>('dialog .send')!;
	send.click();
	await vi.waitFor(() => expect(document.querySelector('dialog [role=alert]')).toBeTruthy());
	expect(localStorage.getItem('qc-send-crash-reports')).toBeNull();
	send.click();
	await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeNull());
	expect(invoke).toHaveBeenLastCalledWith('resolve_crash', {
		id: report.id,
		send: true,
		attach: false
	});
	expect(localStorage.getItem('qc-send-crash-reports')).toBeNull();
	await cleanup();
	automaticAttachments.set(false);
	automaticReports.set(true);
	invoke.mockReset().mockResolvedValueOnce([report]).mockResolvedValueOnce(undefined);
	render(CrashReport);
	await vi.waitFor(() =>
		expect(invoke).toHaveBeenLastCalledWith('resolve_crash', {
			id: report.id,
			send: true,
			attach: false
		})
	);
	expect(document.querySelector('dialog[open]')).toBeNull();
});
