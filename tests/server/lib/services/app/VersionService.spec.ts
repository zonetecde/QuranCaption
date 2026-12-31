import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { VersionService, type ReleaseEntry } from '$lib/services/app/VersionService.svelte';

const native = vi.hoisted(() => ({
	platform: 'windows',
	invoke: vi.fn(),
	download: vi.fn(),
	install: vi.fn(),
	close: vi.fn(),
	prepareWindowClose: vi.fn(),
	relaunch: vi.fn(),
	openUrl: vi.fn(),
	track: vi.fn(),
	diagnose: vi.fn()
}));
vi.mock('$lib/platform/capabilities', () => ({
	isWindows: true,
	get isAndroid() {
		return native.platform === 'android';
	},
	getAppVersion: async () => '4.0.2',
	getUpdateTarget: async () => ({
		platform: native.platform,
		arch: native.platform === 'android' ? 'aarch64' : 'x86_64',
		androidVersionCode: native.platform === 'android' ? 4000002 : undefined
	})
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: native.openUrl }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: native.relaunch }));
vi.mock('@tauri-apps/plugin-updater', () => ({
	Update: class {
		/** @param {{ version: string }} metadata Native offer. */
		constructor(readonly metadata: { version: string }) {}
		get version() {
			return this.metadata.version;
		}
		download = native.download;
		install = native.install;
		close = native.close;
	}
}));
vi.mock('$lib/services/app/AnalyticsService', () => ({
	AnalyticsService: { track: native.track, diagnose: native.diagnose }
}));
vi.mock('$lib/editor/session/saveBeforeLeave', () => ({
	prepareWindowClose: native.prepareWindowClose
}));

const offer: ReleaseEntry = {
	id: 'QC-4.0.10',
	version: '4.0.10',
	versionCode: 4000010,
	title: 'Quran Caption v4.0.10',
	summary: 'An export improvement.',
	markdown: '## Fixes\n\n- Accurately report downloaded bytes.',
	level: 'important',
	date: '2027-01-03T00:00:00Z'
};
const fetcher = vi.fn();

/**
 * Returns a public feed as a fresh response for each request.
 * @param {ReleaseEntry | null} [update] Authorized version.
 * @returns {Response} Simulated API result.
 */
function feed(update: ReleaseEntry | null = offer): Response {
	return Response.json({ update, history: update ? [update] : [] });
}

beforeEach(() => {
	vi.resetAllMocks();
	native.platform = 'windows';
	VersionService.currentVersion = null;
	VersionService.latestUpdate = null;
	VersionService.history = [];
	VersionService.checkState = 'idle';
	VersionService.updateState = 'idle';
	VersionService.desktopFailure = null;
	fetcher.mockImplementation(() => Promise.resolve(feed()));
	native.invoke.mockResolvedValue({ rid: 77, currentVersion: '4.0.2', version: '4.0.10' });
	native.prepareWindowClose.mockResolvedValue(true);
	native.download.mockResolvedValue(undefined);
	native.install.mockResolvedValue(undefined);
	native.close.mockResolvedValue(undefined);
	vi.stubGlobal('fetch', fetcher);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

test('counts distinct releases up to the offered version and highlights a three-release gap', () => {
	VersionService.currentVersion = '4.0.2';
	expect(VersionService.updatesBehind).toBe(0);
	VersionService.latestUpdate = { ...offer, level: 'normal' };
	expect(VersionService.updatesBehind).toBe(1);
	VersionService.history = ['4.0.11', '4.0.10', '4.0.5', '4.0.5', '4.0.2', '4.0.1'].map(
		(version) => ({ ...offer, version })
	);
	expect(VersionService.updatesBehind).toBe(2);
	expect(VersionService.updateLevel).toBe('normal');
	VersionService.history.push({ ...offer, version: '4.0.7' });
	expect(VersionService.updatesBehind).toBe(3);
	expect(VersionService.updateLevel).toBe('important');
	VersionService.latestUpdate = { ...offer, level: 'critical' };
	expect(VersionService.updateLevel).toBe('critical');
});

test('queries authorized history for the native target and rejects a downgrade', async () => {
	await expect(VersionService.checkForUpdates(true)).resolves.toMatchObject({ update: offer });
	const url = new URL(fetcher.mock.calls[0][0]);
	expect(url.origin + url.pathname).toBe('https://api.qurancaption.com/v4/updates/history');
	expect(Object.fromEntries(url.searchParams)).toEqual({
		platform: 'windows',
		arch: 'x86_64',
		version: '4.0.2',
		lang: 'en'
	});
	expect(VersionService.checkState).toBe('ready');
	fetcher.mockResolvedValueOnce(feed({ ...offer, version: '4.0.1' }));
	await expect(VersionService.checkForUpdates()).resolves.toMatchObject({ update: null });
});

test('never advertises an installed or TEST release', async () => {
	fetcher.mockResolvedValueOnce(feed({ ...offer, version: '4.0.2' }));
	await expect(VersionService.checkForUpdates()).resolves.toMatchObject({ update: null });
	fetcher.mockResolvedValueOnce(feed({ ...offer, id: 'TEST-4.0.10' }));
	await expect(VersionService.checkForUpdates()).resolves.toBeNull();
	expect(VersionService.latestUpdate).toBeNull();
});

test('clears a stale update and distinguishes network failure from a current version', async () => {
	await VersionService.checkForUpdates();
	expect(VersionService.latestUpdate).toEqual(offer);
	fetcher.mockRejectedValueOnce(new Error('offline'));
	await expect(VersionService.checkForUpdates()).resolves.toBeNull();
	expect(VersionService.latestUpdate).toBeNull();
	expect(VersionService.checkState).toBe('unavailable');
	expect(native.diagnose).toHaveBeenCalledWith('update', 'request', expect.any(Error));
	fetcher.mockResolvedValueOnce(feed(null));
	await expect(VersionService.checkForUpdates()).resolves.toMatchObject({ update: null });
	expect(VersionService.checkState).toBe('ready');
});

test('shows an Android update only for the exact code offered by Play', async () => {
	native.platform = 'android';
	native.invoke
		.mockResolvedValueOnce(4000011)
		.mockResolvedValueOnce(4000010)
		.mockRejectedValueOnce(new Error('Play unavailable'));
	await expect(VersionService.checkForUpdates()).resolves.toMatchObject({ update: null });
	expect(new URL(fetcher.mock.calls[0][0]).searchParams.get('playCode')).toBe('4000011');
	await expect(VersionService.checkForUpdates()).resolves.toMatchObject({ update: offer });
	await expect(VersionService.checkForUpdates()).resolves.toMatchObject({
		update: null,
		history: [offer]
	});
	expect(new URL(fetcher.mock.calls[2][0]).searchParams.has('playCode')).toBe(false);
	expect(VersionService.checkState).toBe('playUnavailable');
});

test('opens the fixed store URL only after Play and the API confirm the same version again', async () => {
	native.platform = 'android';
	native.invoke.mockResolvedValue(offer.versionCode);
	await VersionService.startUpdate(offer);
	expect(native.openUrl).toHaveBeenCalledOnce();
	expect(native.openUrl).toHaveBeenCalledWith(
		'https://play.google.com/store/apps/details?id=com.qurancaption'
	);
	expect(native.track).not.toHaveBeenCalledWith('app_updated', expect.anything());
	native.invoke.mockResolvedValue(null);
	await VersionService.startUpdate(offer);
	expect(native.openUrl).toHaveBeenCalledOnce();
	expect(VersionService.desktopFailure).toBeNull();
});

test('offers a manual download on desktop and clears it on retry', async () => {
	native.download.mockRejectedValueOnce(new Error('Offline'));
	await VersionService.startUpdate(offer);
	expect(VersionService.desktopFailure?.version).toBe(offer.version);
	expect(native.openUrl).not.toHaveBeenCalled();
	expect(native.install).not.toHaveBeenCalled();
	await VersionService.startUpdate(offer);
	expect(VersionService.desktopFailure).toBeNull();
	expect(native.install).toHaveBeenCalledOnce();
});

test('retries a transient manifest timeout before a successful authorized install', async () => {
	vi.useFakeTimers();
	native.invoke.mockRejectedValueOnce('Manifest timeout (30s)');
	const pending = VersionService.startUpdate(offer);
	await vi.advanceTimersByTimeAsync(1000);
	await pending;
	expect(native.invoke).toHaveBeenCalledTimes(2);
	expect(native.install).toHaveBeenCalledOnce();
	expect(fetcher).toHaveBeenCalledTimes(3);
	expect(VersionService.desktopFailure).toBeNull();
});

test.each(['windows', 'macos', 'linux'])(
	'bounds retries and offers the exact release on %s',
	async (platform) => {
		vi.useFakeTimers();
		native.platform = platform;
		native.invoke.mockRejectedValue('Manifest timeout (30s)');
		const pending = VersionService.startUpdate(offer);
		await vi.advanceTimersByTimeAsync(3000);
		await pending;
		expect(native.invoke).toHaveBeenCalledTimes(3);
		expect(native.download).not.toHaveBeenCalled();
		expect(VersionService.desktopFailure).toMatchObject({
			url: 'https://github.com/zonetecde/QuranCaption/releases/tag/QC-4.0.10',
			detail: 'QC-4.0.10 / manifest / Manifest timeout (30s)'
		});
		expect(native.diagnose).toHaveBeenCalledWith(
			'update',
			'manifest',
			expect.any(String),
			expect.objectContaining({ code: 'timeout' })
		);
		expect(native.openUrl).not.toHaveBeenCalled();
	}
);

test('never retries signature errors or exposes private details', async () => {
	native.download.mockRejectedValue('Invalid signature https://host/file?secret=private');
	await VersionService.startUpdate(offer);
	expect(native.download).toHaveBeenCalledOnce();
	expect(native.install).not.toHaveBeenCalled();
	expect(VersionService.desktopFailure?.detail).toContain('Signature verification failed');
	expect(JSON.stringify([VersionService.desktopFailure, native.diagnose.mock.calls])).not.toContain(
		'secret'
	);
});

test('retries a transient download but never retries the installer', async () => {
	vi.useFakeTimers();
	native.download.mockRejectedValueOnce(
		'Download request failed with status: 503 Service Unavailable'
	);
	native.install.mockRejectedValue('Access denied (os error 5)');
	const pending = VersionService.startUpdate(offer);
	await vi.advanceTimersByTimeAsync(1000);
	await pending;
	expect(native.download).toHaveBeenCalledTimes(2);
	expect(native.install).toHaveBeenCalledOnce();
	expect(VersionService.desktopFailure?.detail).toContain('install / permission / OS 5');
});

test('preserves the proposed release and HTTP status if reauthorization fails', async () => {
	fetcher.mockResolvedValueOnce(new Response(null, { status: 403 }));
	await VersionService.startUpdate(offer);
	expect(native.invoke).not.toHaveBeenCalled();
	expect(VersionService.latestUpdate).toBeNull();
	expect(VersionService.desktopFailure?.detail).toContain('authorization / forbidden / HTTP 403');
	expect(VersionService.desktopFailure?.version).toBe(offer.version);
});

test('keeps the release link when relaunch fails without reinstalling', async () => {
	native.relaunch.mockRejectedValue(new Error('permission denied'));
	await VersionService.startUpdate(offer);
	await VersionService.retryRestart();
	expect(native.install).toHaveBeenCalledOnce();
	expect(VersionService.desktopFailure?.detail).toContain('restart / permission');
	expect(VersionService.desktopFailure?.version).toBe(offer.version);
});

test('blocks a desktop installation after suspension during download and closes the native resource', async () => {
	native.download.mockImplementation(async (progress) => {
		progress({ event: 'Started', data: { contentLength: 25 } });
		progress({ event: 'Progress', data: { chunkLength: 10 } });
		fetcher.mockResolvedValueOnce(feed(null));
	});
	await VersionService.startUpdate(offer);
	expect(native.invoke).toHaveBeenCalledWith('check_qc_update', { tag: offer.id });
	expect(VersionService.totalBytes).toBe(25);
	expect(VersionService.downloadedBytes).toBe(10);
	expect(native.prepareWindowClose).not.toHaveBeenCalled();
	expect(native.install).not.toHaveBeenCalled();
	expect(native.close).toHaveBeenCalledOnce();
	expect(VersionService.updateError).toBe('authorization');
	expect(VersionService.desktopFailure?.version).toBe(offer.version);
});

test('rejects a mismatched native manifest and respects a canceled save or export prompt', async () => {
	native.invoke.mockResolvedValueOnce({ rid: 77, currentVersion: '4.0.2', version: '4.0.11' });
	await VersionService.startUpdate(offer);
	expect(native.download).not.toHaveBeenCalled();
	expect(VersionService.updateError).toBe('manifest');
	expect(native.invoke).toHaveBeenCalledOnce();
	expect(VersionService.desktopFailure?.version).toBe(offer.version);
	native.prepareWindowClose.mockResolvedValueOnce(false);
	await VersionService.startUpdate(offer);
	expect(native.download).toHaveBeenCalledOnce();
	expect(native.prepareWindowClose).toHaveBeenCalledOnce();
	expect(native.install).not.toHaveBeenCalled();
	expect(VersionService.updateState).toBe('idle');
});

test('downloads, protects work, rechecks, and installs once for concurrent desktop requests', async () => {
	await Promise.all([VersionService.startUpdate(offer), VersionService.startUpdate(offer)]);
	expect(native.download).toHaveBeenCalledOnce();
	expect(native.prepareWindowClose.mock.invocationCallOrder[0]).toBeLessThan(
		native.install.mock.invocationCallOrder[0]
	);
	expect(fetcher).toHaveBeenCalledTimes(3);
	expect(native.install).toHaveBeenCalledOnce();
	expect(native.relaunch).toHaveBeenCalledOnce();
	expect(native.close).toHaveBeenCalledOnce();
});

test('distinguishes viewed and offered versions without recounting authorization checks', async () => {
	await VersionService.checkForUpdates();
	await VersionService.checkForUpdates(true);
	VersionService.track('notes_opened', { ...offer, id: 'QC-4.0.1', version: '4.0.1' });
	expect(native.track.mock.calls.filter(([name]) => name === 'app_update_detected')).toHaveLength(
		1
	);
	expect(native.track).toHaveBeenCalledWith(
		'app_update_notes_opened',
		expect.objectContaining({ target_version: '4.0.1', offered_version: '4.0.10' })
	);
});
