import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { Quran } from '$lib/classes/quran/Quran';
import { prepareRender } from '$lib/services/export/prepareRender';
import * as notifications from '$lib/platform/android/exportNotifications';
import ExportQueue from '$lib/services/export/ExportQueue';
import { runExport } from '$lib/services/export/runExport';
import Exportation, { ExportKind, ExportState } from '$lib/classes/export/Exportation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import ExportService, { applyExportProgress } from '$lib/services/export/ExportService';

vi.mock('$lib/services/export/prepareRender', () => ({ prepareRender: vi.fn() }));
vi.mock('@tauri-apps/plugin-deep-link', () => ({ getCurrent: vi.fn(), onOpenUrl: vi.fn() }));
vi.mock('$lib/services/app/UserAttentionService', () => ({ notifyLongTaskCompletion: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn(async () => null)
}));
vi.mock('$lib/platform/capabilities', async (original) => ({
	...(await original<typeof import('$lib/platform/capabilities')>()),
	isAndroid: true
}));
vi.mock('$lib/services/project/ProjectService', () => ({
	ProjectService: { ensureFolder: vi.fn(async () => '/data/exports') }
}));

afterEach(() => {
	globalState.exportations = [];
	vi.unstubAllGlobals();
	vi.mocked(invoke).mockReset();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('Android export coordination', () => {
	it('opens the monitor on launch and on subsequent completion taps only', async () => {
		const open = vi.fn();
		const unlisten = vi.fn();
		const link = 'qurancaption://export-monitor';
		vi.mocked(onOpenUrl).mockResolvedValue(unlisten);
		vi.mocked(getCurrent).mockResolvedValue([link]);
		const stop = notifications.onExportNotificationClick(open);
		await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
		const handle = vi.mocked(onOpenUrl).mock.calls[0][0];
		handle(['qurancaption://other']);
		expect(open).toHaveBeenCalledOnce();
		handle([link]);
		expect(open).toHaveBeenCalledTimes(2);
		stop();
		await Promise.resolve();
		expect(unlisten).toHaveBeenCalledOnce();
	});

	it('keeps the activity screen awake when export can run in the background', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', globalThis);
		try {
			await notifications.start('20', 'video.mp4');
			await notifications.backgroundReady();
			expect(invoke).toHaveBeenCalledWith('mark_android_export_background_ready', {
				exportId: '20'
			});
			expect(invoke).not.toHaveBeenCalledWith('set_android_export_keep_screen_on', {
				enabled: false
			});
		} finally {
			await notifications.stop();
			vi.unstubAllGlobals();
		}
	});

	it('keeps publication errors visible when a notification cancellation is too late', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', globalThis);
		try {
			await notifications.start('21', 'video.mp4');
			vi.mocked(invoke).mockResolvedValueOnce(true).mockResolvedValueOnce(null);
			notifications.update(99, ExportState.CreatingVideo);
			await vi.advanceTimersByTimeAsync(0);
			expect(invoke).toHaveBeenLastCalledWith('cancel_export', { exportId: '21' });
			expect(notifications.cancellationRequested).toBe(false);
		} finally {
			await notifications.stop();
			vi.unstubAllGlobals();
		}
	});

	it('isolates cancellation and background readiness between consecutive exports', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', globalThis);
		await notifications.start('22', 'one.mp4');
		await notifications.backgroundReady();
		const update = Promise.withResolvers<boolean>();
		vi.mocked(invoke).mockReturnValueOnce(update.promise).mockResolvedValueOnce(false);
		notifications.update(1, ExportState.CreatingVideo);
		const stopping = notifications.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(invoke).not.toHaveBeenCalledWith('stop_android_export_foreground_service', {
			exportId: '22'
		});
		update.resolve(true);
		await stopping;
		expect(invoke).toHaveBeenCalledWith('cancel_export', { exportId: '22' });
		expect(notifications.cancellationRequested).toBe(false);
		await notifications.start('23', 'two.mp4');
		try {
			await notifications.backgroundReady();
			expect(notifications.cancellationRequested).toBe(false);
			expect(invoke).toHaveBeenCalledWith('mark_android_export_background_ready', {
				exportId: '23'
			});
		} finally {
			await notifications.stop();
		}
	});

	it.each(['quran', 'project'])(
		'preserves a %s load error after notification cancellation',
		async (step) => {
			vi.stubGlobal('window', globalThis);
			await notifications.start('24', 'a.mp4');
			vi.mocked(invoke).mockResolvedValueOnce(true).mockResolvedValueOnce(true);
			notifications.update(10, ExportState.CreatingVideo);
			await notifications.stop();
			const item = new Exportation(
				25,
				'b.mp4',
				'/temp/b.mp4',
				{ width: 320, height: 180 },
				0,
				1000,
				'',
				ExportState.Initializing,
				30
			);
			globalState.exportations = [item];
			const terminal = vi.spyOn(item, 'trackAnalyticsTerminal').mockReturnValue(true);
			const load = vi.spyOn(Quran, 'load').mockResolvedValue();
			if (step === 'quran') load.mockRejectedValue(new Error('READ_FAILED'));
			else vi.spyOn(ExportService, 'loadProject').mockRejectedValue(new Error('READ_FAILED'));
			vi.spyOn(ExportService, 'cleanup').mockResolvedValue();
			vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
			await runExport(item);
			expect(item.currentState).toBe(ExportState.Error);
			expect(terminal).toHaveBeenCalledTimes(1);
			expect(invoke).not.toHaveBeenCalledWith('render_project', expect.anything());
		}
	);

	it.each([
		[false, true],
		[false, false],
		[null, true]
	] as const)(
		'waits for Android cleanup even after a notification released the reservation (%s, stop succeeds: %s)',
		async (reservation, stopped) => {
			const canceled = new Exportation(
				17,
				'a.mp4',
				'/temp/a.mp4',
				{ width: 320, height: 180 },
				0,
				1000,
				'',
				ExportState.WaitingForRecord,
				30
			);
			const waiting = new Exportation(
				18,
				'b.mp4',
				'/temp/b.mp4',
				{ width: 320, height: 180 },
				0,
				1000,
				'',
				ExportState.WaitingForRecord,
				30
			);
			globalState.exportations = [waiting, canceled];
			waiting.exportKind = ExportKind.Image;
			vi.stubGlobal('window', globalThis);
			vi.spyOn(Quran, 'load').mockResolvedValue();
			vi.spyOn(ExportService, 'loadProject').mockResolvedValue({} as never);
			vi.spyOn(ExportService, 'flushExportLogs').mockResolvedValue();
			const prepare = Promise.withResolvers<Awaited<ReturnType<typeof prepareRender>>>();
			vi.mocked(prepareRender)
				.mockReturnValueOnce(prepare.promise)
				.mockResolvedValue({
					media: {},
					captions: [],
					output: { ranges: [] },
					totalDuration: 1000
				} as never);
			vi.spyOn(ExportService, 'currentlyExportingProjects').mockImplementation(() =>
				globalState.exportations.filter((item) => item.isOnGoing())
			);
			vi.spyOn(ExportService, 'cleanup').mockResolvedValue();
			vi.spyOn(canceled, 'trackAnalyticsTerminal').mockReturnValue(true);
			const report = vi.spyOn(console, 'warn').mockImplementation(() => {});
			const stop = Promise.withResolvers<boolean>();
			vi.mocked(invoke).mockImplementation(async (cmd, args) => {
				if (cmd === 'cancel_export') return reservation;
				if (
					cmd === 'stop_android_export_foreground_service' &&
					Reflect.get(args!, 'exportId') === '17'
				)
					return stop.promise;
				if (cmd === 'render_project') return 'content://downloads/18';
				if (cmd === 'android_export_name') return 'image.png';
				return false;
			});
			await ExportQueue.processExportQueue();
			await vi.waitFor(() =>
				expect(prepareRender).toHaveBeenCalledWith(
					expect.anything(),
					canceled,
					canceled.finalFileName
				)
			);
			await ExportQueue.cancel(canceled);
			prepare.resolve({} as never);
			try {
				await vi.waitFor(() =>
					expect(invoke).toHaveBeenLastCalledWith('stop_android_export_foreground_service', {
						exportId: '17'
					})
				);
				await ExportQueue.processExportQueue();
				expect(waiting.currentState).toBe(ExportState.WaitingForRecord);
			} finally {
				if (stopped) stop.resolve(true);
				else stop.reject('Unable to stop the service');
				await vi.waitFor(() => expect(Reflect.get(ExportQueue, 'running').size).toBe(0));
			}
			expect(report).toHaveBeenCalledTimes(stopped ? 0 : 1);
			expect(canceled.currentState).toBe(ExportState.Canceled);
			await ExportQueue.processExportQueue();
			expect(ExportService.cleanup).toHaveBeenCalledTimes(1);
			await vi.waitFor(() => expect(waiting.currentState).toBe(ExportState.Exported));
			expect(waiting.finalFilePath).toBe('content://downloads/18');
			expect(waiting.finalFileName).toBe('image.png');
			expect(ExportService.cleanup).toHaveBeenCalledTimes(2);
		}
	);

	it('finishes the current batch file before starting a single video ahead of the next one', async () => {
		const [single, next, current] = [3, 2, 1].map(
			(exportId) =>
				({
					exportId,
					exportKind: ExportKind.Video,
					currentState: exportId === 1 ? ExportState.CreatingVideo : ExportState.WaitingForRecord,
					batch: exportId === 3 ? undefined : { runId: 'batch' }
				}) as Exportation
		);
		const jobs = [single, next, current];
		vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue(jobs);
		vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
		const start = vi
			.spyOn(
				ExportQueue as unknown as { startExport: (id: string) => Promise<void> },
				'startExport'
			)
			.mockResolvedValue();
		await ExportQueue.processExportQueue();
		expect(current.pausedAt).toBeUndefined();
		expect(single.currentState).toBe(ExportState.WaitingForRecord);
		jobs.pop();
		expect(start).not.toHaveBeenCalled();
		await ExportQueue.processExportQueue();
		expect(start).toHaveBeenCalledWith('3');
		expect(next.currentState).toBe(ExportState.WaitingForRecord);
	});

	it('updates live progress, coalesces writes and persists the published URI immediately', async () => {
		vi.useFakeTimers();
		const item = new Exportation(
			7,
			'a.mp4',
			'/temp/a.mp4',
			{ width: 320, height: 180 },
			0,
			1000,
			'',
			ExportState.Initializing,
			30
		);
		globalState.exportations = [item];
		vi.spyOn(item, 'trackAnalyticsTerminal').mockReturnValue(true);
		const save = vi.spyOn(ExportService, 'saveExports');
		const progress = {
			exportId: 7,
			currentState: ExportState.CreatingVideo,
			progress: 10,
			currentTime: 100
		};
		applyExportProgress(progress);
		applyExportProgress({ ...progress, progress: 20 });
		expect(item.percentageProgress).toBe(20);
		expect(save).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(750);
		expect(save).toHaveBeenCalledTimes(1);
		applyExportProgress({ ...progress, progress: 90 });
		// La copie définitive a commencé, mais le coordinateur n'a pas encore reçu son URI.
		vi.mocked(invoke).mockResolvedValueOnce(null);
		const cleanup = vi.spyOn(ExportService, 'cleanup').mockResolvedValue();
		await ExportQueue.cancel(item);
		expect(item.currentState).toBe(ExportState.CreatingVideo);
		expect(cleanup).not.toHaveBeenCalled();
		applyExportProgress({
			...progress,
			currentState: ExportState.Exported,
			progress: 100,
			finalFilePath: 'content://downloads/7'
		});
		expect(item.finalFilePath).toBe('content://downloads/7');
		expect(save).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(750);
		expect(save).toHaveBeenCalledTimes(2);
	});
});
