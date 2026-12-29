import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, test, vi } from 'vitest';
import MediaDependencies from '$lib/components/settings/MediaDependencies.svelte';
import { allowed } from '$lib/services/app/analyticsCatalogue';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

loadLocale('en');
setLocale('en');

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke,
	Channel: class {}
}));
vi.mock('$lib/components/export/monitor', () => ({ copyExportText: vi.fn() }));

afterEach(() => {
	cleanup();
	invoke.mockReset();
	vi.restoreAllMocks();
});

test('reports a missing tool after installation but accepts a compatible external runtime', async () => {
	const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => {});
	const tool = {
		package: 'deno',
		state: 'missing',
		availableVersion: '2.9.9',
		revision: 1,
		size: 80
	};
	invoke
		.mockResolvedValueOnce([tool])
		.mockResolvedValueOnce([tool])
		.mockResolvedValueOnce([{ ...tool, state: 'detected' }]);
	const screen = render(MediaDependencies);
	await screen.getByRole('button', { name: 'Install', exact: true }).click();
	await vi.waitFor(() => expect(track).toHaveBeenCalledTimes(1));
	expect(allowed('media_tools_install_failed', track.mock.calls[0][1]!)).toMatchObject({
		operation: 'deno',
		diagnostic_step: 'install',
		install_step: 'postcheck',
		diagnostic_kind: 'missing'
	});
	await screen.getByRole('button', { name: 'Install', exact: true }).click();
	await vi.waitFor(() => expect(document.querySelector('[role=alert]')).toBeNull());
	expect(track).toHaveBeenCalledTimes(1);
});

test.each([
	['yt-dlp', 'exe', '2026.12.06', 'download', 'network', 'forbidden'],
	['deno', 'zip', '2.9.9', 'deno', 'installation', 'process_exit'],
	['media', '7z', '9.1', 'verify_executable', 'verification', 'integrity']
])(
	'reports one bounded failure when repairing %s',
	async (pkg, archive, version, step, code, cause) => {
		const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => {});
		const download = step === 'download';
		const phase = download ? 'downloading' : 'testing';
		const received = download ? 14 : 80;
		invoke
			.mockResolvedValueOnce([
				{
					package: pkg,
					state: 'incompatible',
					availableVersion: version,
					revision: 3,
					size: 80,
					windowsBuild: 26100
				}
			])
			.mockImplementationOnce(async (_, { onProgress }) => {
				onProgress.onmessage({ phase, received, total: 80 });
				throw {
					code,
					step,
					http_status: download ? 403 : null,
					detail: (pkg === 'deno' ? 'deno.exe exited with 1: ' : '') + 'C:\\Users\\Private\\test'
				};
			});
		const screen = render(MediaDependencies);
		await screen.getByRole('button', { name: 'Repair' }).click();
		await vi.waitFor(() => expect(track).toHaveBeenCalledTimes(pkg === 'media' ? 2 : 1));
		expect(invoke).toHaveBeenLastCalledWith(
			'install_media_dependency',
			expect.objectContaining({ repair: true, package: pkg })
		);
		const [event, data] = track.mock.calls.at(-1)!;
		expect(event).toBe('media_tools_install_failed');
		const safe = allowed('media_tools_install_failed', data!);
		expect(safe).toMatchObject({
			archive,
			setup_surface: 'settings',
			tool_release: version,
			revision: 3,
			windows_build: 26100,
			diagnostic_step: 'repair',
			diagnostic_code: cause,
			install_step: step,
			install_phase: phase,
			error_code: code,
			received_bytes: received,
			total_bytes: 80,
			error_kind: 'failure'
		});
		expect(safe.operation).toBe(pkg === 'media' ? undefined : pkg);
		if (download) expect(safe.http_status).toBe(403);
		if (pkg === 'deno') expect(safe.diagnostic_kind).toBe('process_exit');
		expect(JSON.stringify(data)).not.toContain('Private');
	}
);
