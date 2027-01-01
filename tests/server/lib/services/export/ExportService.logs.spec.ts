import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-fs', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/plugin-fs')>()),
	writeTextFile: vi.fn(async () => undefined)
}));
vi.mock('@tauri-apps/api/path', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/path')>()),
	appDataDir: vi.fn(async () => '/app-data'),
	join: vi.fn(async (...parts: string[]) => parts.join('/'))
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ openPath: vi.fn(async () => undefined) }));
vi.mock('@tauri-apps/api/event', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/event')>()),
	listen: vi.fn(async () => vi.fn())
}));
vi.mock('$lib/services/project/ProjectService', () => ({
	ProjectService: { ensureFolder: vi.fn(async () => '/app-data/v4/logs') }
}));

import { writeTextFile } from '@tauri-apps/plugin-fs';
import { openPath } from '@tauri-apps/plugin-opener';
import { listen } from '@tauri-apps/api/event';
import Exportation, { ExportState } from '$lib/classes/export/Exportation.svelte';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { allowed } from '$lib/services/app/analyticsCatalogue';
import { renderDiagnostics } from '$lib/services/app/analyticsDiagnostics';
import { get } from 'svelte/store';
import ExportService, {
	applyExportProgress,
	type ExportLogPayload
} from '$lib/services/export/ExportService';

/**
 * Crée une ligne de log de capture avec des caractères UTF-8.
 * @param {number | string} exportId Identifiant d'export.
 * @param {string} message Message de la ligne.
 * @returns {ExportLogPayload} Ligne prête à être mise en tampon.
 */
function createLog(
	exportId: number | string,
	message = 'Capture réussie — القرآن'
): ExportLogPayload {
	return {
		exportId,
		timestamp: '2026-10-10T16:00:00.000Z',
		level: 'info',
		source: '123-capture-0',
		message
	};
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	vi.mocked(writeTextFile).mockResolvedValue(undefined);
});

afterEach(async () => {
	await ExportService.flushExportLogs();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('export log files', () => {
	it('reports stalls and retries without failing or duplicating a successful Android export', async () => {
		const job = new Exportation(
			123,
			'private.mp4',
			'/private.mp4',
			{ width: 1280, height: 720 },
			0,
			10000,
			'',
			ExportState.CreatingVideo,
			30
		);
		job.outputCodec = 'H.264';
		vi.spyOn(ExportService, 'findExportById').mockReturnValue(job);
		const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => undefined);
		job.startAnalytics({});
		await ExportService.setupListener();
		const listener = vi
			.mocked(listen)
			.mock.calls.find(([event]) => event === 'export-log-main')![1];
		for (const payload of [
			{ incident: 'encoder_stall', attempt: 1, stallMs: 4999 },
			{ incident: 'encoder_stall', attempt: 1, stallMs: 60012 },
			{ incident: 'export_retry', attempt: 1, reason: 'timeout', progressPermille: 732 },
			{ incident: 'export_retry', attempt: 2, reason: 'gpu', progressPermille: 105 },
			{ incident: 'encoder_stall', attempt: 3, stallMs: 8200 },
			{ incident: 'export_retry', attempt: 3, reason: 'process_exit', progressPermille: 205 },
			{ incident: 'export_retry', attempt: 4, reason: 'encoder_reopen', progressPermille: 0 },
			{
				incident: 'export_retry',
				attempt: 5,
				reason: 'timeout',
				restart: true,
				progressPermille: 120
			},
			{
				incident: 'export_retry',
				attempt: 6,
				reason: 'resource_limit',
				restart: true,
				progressPermille: 55
			}
		]) {
			listener({
				event: 'export-log-main',
				id: 1,
				payload: { exportId: '123', ...payload, message: 'private' }
			});
		}
		expect(job.trackAnalyticsTerminal(ExportState.Exported)).toBe(true);
		const diagnostics = track.mock.calls
			.filter(([name]) => name === 'error_diagnostic')
			.map(([, props]) => allowed('error_diagnostic', props!));
		expect(diagnostics).toMatchObject([
			{ diagnostic_code: 'encoder_stall', duration_ms: 60012, attempt: 1 },
			{ diagnostic_code: 'encoder_fallback', reason: 'timeout', encoder: 'software' },
			{ diagnostic_code: 'export_retry', progress_permille: 732, diagnostic_step: 'encode' },
			{ diagnostic_code: 'export_retry', reason: 'gpu', diagnostic_step: 'render', attempt: 2 },
			{ diagnostic_code: 'encoder_stall', duration_ms: 8200, attempt: 3 },
			{
				diagnostic_code: 'export_retry',
				reason: 'process_exit',
				diagnostic_step: 'restart',
				attempt: 3
			},
			{
				diagnostic_code: 'export_retry',
				reason: 'encoder_reopen',
				diagnostic_step: 'restart',
				attempt: 4
			},
			{
				diagnostic_code: 'export_retry',
				reason: 'timeout',
				diagnostic_step: 'restart',
				attempt: 5
			},
			{
				diagnostic_code: 'export_retry',
				reason: 'resource_limit',
				diagnostic_step: 'restart',
				attempt: 6
			}
		]);
		for (const diagnostic of diagnostics) {
			expect(diagnostic).toMatchObject({
				operation: 'video_export',
				codec: 'H.264',
				workflow_id: job.analyticsWorkflowId
			});
		}
		expect(get(renderDiagnostics)).toContain('export_retry timeout 73.2%');
		expect(JSON.stringify(track.mock.calls)).not.toContain('private');
		expect(
			track.mock.calls.filter(([name]) => name !== 'error_diagnostic').map(([name]) => name)
		).toEqual(['video_export_started', 'video_exported']);
		expect(writeTextFile).not.toHaveBeenCalled();
	});

	it('keeps the unknown Android interruption separate from a failed rebind', async () => {
		const job = new Exportation(
			124,
			'video.mp4',
			'/video.mp4',
			{ width: 1280, height: 720 },
			0,
			297482,
			'',
			ExportState.CreatingVideo,
			30
		);
		vi.spyOn(ExportService, 'findExportById').mockReturnValue(job);
		const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => undefined);
		job.startAnalytics({});
		await ExportService.setupListener();
		const listener = vi
			.mocked(listen)
			.mock.calls.find(([event]) => event === 'export-log-main')![1];
		listener({
			event: 'export-log-main',
			id: 1,
			payload: {
				exportId: '124',
				incident: 'export_retry',
				attempt: 1,
				reason: 'unknown',
				restart: true,
				progressPermille: 196
			}
		});
		job.setVideoFailure(
			'QC_EXPORT:{"stage":"prepare","error":"Export engine unavailable: connection failed"}'
		);
		job.trackAnalyticsTerminal(ExportState.Error, { failureStage: ExportState.CreatingVideo });
		const diagnostics = track.mock.calls
			.filter(([name]) => name === 'error_diagnostic')
			.map(([, props]) => allowed('error_diagnostic', props!));
		expect(diagnostics).toMatchObject([
			{
				diagnostic_step: 'restart',
				diagnostic_code: 'export_retry',
				reason: 'unknown',
				progress_permille: 196
			},
			{ diagnostic_step: 'prepare', diagnostic_code: 'engine_unavailable' }
		]);
		const failure = track.mock.calls.find(([name]) => name === 'video_export_failed')![1];
		expect(allowed('video_export_failed', failure!)).toMatchObject({
			failure_stage: 'prepare',
			diagnostic_code: 'engine_unavailable'
		});
	});

	it('groups a large multi-worker burst into one append per export without losing lines', async () => {
		for (let index = 0; index < 10_000; index++) {
			ExportService.bufferExportLog({
				...createLog(index % 2 === 0 ? 123 : 456, `Capture ${index} — القرآن`),
				source: `worker-${index % 4}`
			});
		}
		expect(writeTextFile).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(500);
		expect(writeTextFile).toHaveBeenCalledTimes(2);
		for (const [path, content, options] of vi.mocked(writeTextFile).mock.calls) {
			expect(path).toMatch(/\/app-data\/v4\/logs\/export_(123|456)\.txt$/);
			expect((content as string).split('\n')).toHaveLength(5001);
			expect(content).toContain('— القرآن');
			expect(options).toEqual({ append: true });
		}
		expect(vi.mocked(writeTextFile).mock.calls[0][1]).toContain('[info] [worker-0] Capture 0');
		expect(vi.mocked(writeTextFile).mock.calls[1][1]).toContain('[info] [worker-1] Capture 1');
		await vi.advanceTimersByTimeAsync(500);
		expect(writeTextFile).toHaveBeenCalledTimes(2);
	});

	it('writes the last small batch after 500 ms without opening the monitor', async () => {
		ExportService.bufferExportLog(createLog('123'));
		await vi.advanceTimersByTimeAsync(499);
		expect(writeTextFile).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(writeTextFile).toHaveBeenCalledExactlyOnceWith(
			'/app-data/v4/logs/export_123.txt',
			'[2026-10-10T16:00:00.000Z] [info] [123-capture-0] Capture réussie — القرآن\n',
			{ append: true }
		);
	});

	it.each([ExportState.Exported, ExportState.Error, ExportState.Canceled])(
		'flushes logs received through the event listener immediately on %s',
		async (currentState) => {
			vi.spyOn(ExportService, 'saveExports').mockResolvedValue(undefined);
			await ExportService.setupListener();
			const logHandler = vi
				.mocked(listen)
				.mock.calls.find(([event]) => event === 'export-log-main')?.[1];
			expect(logHandler).toBeDefined();
			logHandler?.({ event: 'export-log-main', id: 1, payload: createLog(123, 'Last line') });
			applyExportProgress({ exportId: 123, currentState, progress: 100, currentTime: 1000 });
			await vi.advanceTimersByTimeAsync(0);
			expect(writeTextFile).toHaveBeenCalledTimes(1);
			expect(vi.mocked(writeTextFile).mock.calls[0][1]).toContain('Last line\n');
		}
	);

	it('keeps batches ordered when the disk is slower than incoming logs', async () => {
		let completeWrite: () => void = () => {};
		vi.mocked(writeTextFile).mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					completeWrite = resolve;
				})
		);
		ExportService.bufferExportLog(createLog(123, 'First'));
		const firstFlush = ExportService.flushExportLogs();
		await vi.advanceTimersByTimeAsync(0);
		expect(writeTextFile).toHaveBeenCalledTimes(1);
		ExportService.bufferExportLog(createLog(123, 'Second'));
		const secondFlush = ExportService.flushExportLogs();
		await vi.advanceTimersByTimeAsync(0);
		expect(writeTextFile).toHaveBeenCalledTimes(1);
		completeWrite();
		await Promise.all([firstFlush, secondFlush]);
		expect(writeTextFile).toHaveBeenCalledTimes(2);
		expect(vi.mocked(writeTextFile).mock.calls[0][1]).toContain('First\n');
		expect(vi.mocked(writeTextFile).mock.calls[1][1]).toContain('Second\n');
	});

	it('flushes pending and in-flight logs before opening the file', async () => {
		let completeWrite: () => void = () => {};
		vi.mocked(writeTextFile).mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					completeWrite = resolve;
				})
		);
		ExportService.bufferExportLog(createLog(123, 'First'));
		const firstFlush = ExportService.flushExportLogs();
		await vi.advanceTimersByTimeAsync(0);
		ExportService.bufferExportLog(createLog(123, 'Latest'));
		const opening = ExportService.openExportLogs(123);
		await vi.advanceTimersByTimeAsync(0);
		expect(openPath).not.toHaveBeenCalled();
		completeWrite();
		await Promise.all([firstFlush, opening]);
		expect(openPath).toHaveBeenCalledExactlyOnceWith('/app-data/v4/logs/export_123.txt');
		expect(vi.mocked(writeTextFile).mock.calls[1][1]).toContain('Latest\n');
	});

	it('opens an existing file without truncating it after the export has finished', async () => {
		await ExportService.openExportLogs(123);
		expect(writeTextFile).not.toHaveBeenCalled();
		expect(openPath).toHaveBeenCalledExactlyOnceWith('/app-data/v4/logs/export_123.txt');
	});

	it('continues writing future batches after an I/O failure', async () => {
		vi.mocked(writeTextFile).mockRejectedValueOnce(new Error('Disk error'));
		ExportService.bufferExportLog(createLog(123, 'Failed'));
		await expect(ExportService.flushExportLogs()).rejects.toThrow('Disk error');
		ExportService.bufferExportLog(createLog(123, 'Recovered'));
		await ExportService.flushExportLogs();
		expect(vi.mocked(writeTextFile).mock.calls[1][1]).toContain('Recovered\n');
	});

	it('reports timer write failures without failing the capture caller', async () => {
		const error = new Error('Disk error');
		vi.mocked(writeTextFile).mockRejectedValueOnce(error);
		const reportError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		expect(() => ExportService.bufferExportLog(createLog(123))).not.toThrow();
		await vi.advanceTimersByTimeAsync(500);
		expect(reportError).toHaveBeenCalledWith('Unable to write export logs:', error);
	});

	it('rejects invalid export identifiers before creating a path', async () => {
		for (const exportId of ['../other', -1, 0, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
			ExportService.bufferExportLog(createLog(exportId));
		}
		await ExportService.flushExportLogs();
		expect(writeTextFile).not.toHaveBeenCalled();
	});
});
