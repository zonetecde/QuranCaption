import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import * as notifications from '$lib/platform/android/exportNotifications';
import ExportQueue from '$lib/services/export/ExportQueue';
import Exportation, { ExportKind, ExportState } from '$lib/classes/export/Exportation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import ExportService, { applyExportProgress } from '$lib/services/export/ExportService';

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
	globalState.uiState.activeExportId = null;
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('Android export coordination', () => {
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
				ExportState.Initializing,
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
			globalState.uiState.activeExportId = '17';
			vi.spyOn(ExportService, 'currentlyExportingProjects').mockImplementation(() =>
				globalState.exportations.filter((item) => item.isOnGoing())
			);
			vi.spyOn(ExportService, 'cleanup').mockResolvedValue();
			vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
			vi.spyOn(canceled, 'trackAnalyticsTerminal').mockReturnValue(true);
			const report = vi.spyOn(console, 'error').mockImplementation(() => {});
			const stop = Promise.withResolvers<boolean>();
			vi.mocked(invoke).mockResolvedValueOnce(reservation).mockReturnValueOnce(stop.promise);
			const cancellation = ExportQueue.cancel(canceled);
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
				await cancellation;
			}
			expect(report).toHaveBeenCalledTimes(stopped ? 0 : 1);
			expect(canceled.currentState).toBe(ExportState.Canceled);
			await ExportQueue.processExportQueue();
			expect(globalState.uiState.activeExportId).toBe('18');
			expect(waiting.currentState).toBe(ExportState.Initializing);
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
		globalState.uiState.activeExportId = '1';
		await ExportQueue.processExportQueue();
		expect(current.pausedAt).toBeUndefined();
		expect(single.currentState).toBe(ExportState.WaitingForRecord);
		jobs.pop();
		globalState.uiState.activeExportId = null;
		await ExportQueue.processExportQueue();
		expect(globalState.uiState.activeExportId).toBe('3');
		expect(next.currentState).toBe(ExportState.WaitingForRecord);
	});

	it('queues an image request until the video iframe has finished cleanup', async () => {
		const item = new Exportation(
			18,
			'images',
			'/temp/images',
			{ width: 320, height: 180 },
			0,
			1000,
			'',
			ExportState.WaitingForRecord,
			30
		);
		item.exportKind = ExportKind.Image;
		globalState.exportations = [item];
		globalState.uiState.activeExportId = '17';
		vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue([item]);
		vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
		const queue = ExportQueue as unknown as { processExportQueue: () => Promise<void> };
		await queue.processExportQueue();
		expect(globalState.uiState.activeExportId).toBe('17');
		expect(item.currentState).toBe(ExportState.WaitingForRecord);
		globalState.uiState.activeExportId = null;
		await queue.processExportQueue();
		expect(globalState.uiState.activeExportId).toBe('18');
		expect(item.currentState).toBe(ExportState.Initializing);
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
