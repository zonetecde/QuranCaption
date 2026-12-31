import { afterEach, describe, expect, it, vi } from 'vitest';
import Exportation, { ExportKind, ExportState } from '$lib/classes/export/Exportation.svelte';
import { AnalyticsService, type AnalyticsWorkflow } from '$lib/services/app/AnalyticsService';
import { allowed } from '$lib/services/app/analyticsCatalogue';
import { classifyFailure } from '$lib/services/app/analyticsDiagnostics';

vi.mock('$lib/platform/capabilities', async (original) => ({
	...(await original<typeof import('$lib/platform/capabilities')>()),
	isWindows: true
}));

afterEach(() => vi.restoreAllMocks());

describe('video export analytics terminal guard', () => {
	it.each([
		['GPU_SUBMISSION_TIMEOUT', 'timeout'],
		['GPU_EFFECTS_UNSUPPORTED', 'gpu'],
		['PREVIEW_PROCESS_EXIT', 'process_exit'],
		['EXPORT_PROCESS_EXIT_NATIVE', 'process_exit'],
		['EOF @ 121', 'decode'],
		['VIDEO_TRANSITION_HANDLE', 'invalid_timing'],
		['atlas', 'resource_limit'],
		['glyph instances', 'resource_limit']
	])('classifies the native render failure %s', (error, code) => {
		expect(classifyFailure(error, {})?.diagnostic_code).toBe(code);
	});

	it('recognizes localized Windows errors by their system code', () => {
		expect(classifyFailure('Accès refusé. (os error 5)', {})?.diagnostic_code).toBe('permission');
		expect(classifyFailure('Fichier utilisé. (os error 32)', {})?.diagnostic_code).toBe('busy');
		expect(classifyFailure('Chemin introuvable. (os error 3)', {})?.diagnostic_code).toBe(
			'missing'
		);
	});

	it.each(['prepare', 'render', 'encode', 'publish'])(
		'reports %s failures without exposing a recovery path',
		(stage) => {
			const item = new Exportation(
				1,
				'video.mp4',
				'C:/private/video.mp4',
				{ width: 1280, height: 720 },
				0,
				2000,
				'',
				ExportState.CreatingVideo,
				30
			);
			const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => undefined);
			item.startAnalytics({});
			const path = 'C:/private/QC-Recovery-1234567890abcdef.mp4';
			item.setVideoFailure(
				'Error: QC_EXPORT:' +
					JSON.stringify({
						stage,
						error: 'Access is denied (os error 5)',
						recoveryPath: path
					})
			);
			item.trackAnalyticsTerminal(ExportState.Error, { failureStage: ExportState.CreatingVideo });
			expect(item.recoveryPath).toBe(stage === 'publish' ? path : '');
			expect(item.toJSON().recoveryPath).toBe(item.recoveryPath);
			expect(item.errorLog).toBe('Access is denied (os error 5)');
			expect(JSON.stringify(track.mock.calls)).not.toContain('private');
			const events = Object.fromEntries(track.mock.calls.map(([name, p]) => [name, p]));
			expect(allowed('video_export_failed', events.video_export_failed!)).toMatchObject({
				failure_stage: stage,
				diagnostic_code: 'permission',
				os_code: 5
			});
			expect(allowed('error_diagnostic', events.error_diagnostic!)).toMatchObject({
				diagnostic_step: stage,
				operation: 'video_export'
			});
		}
	);

	it('keeps parallel attempts separate and excludes waiting and pauses from render time', () => {
		const now = vi.spyOn(Date, 'now').mockReturnValue(10000);
		const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => undefined);
		const jobs = Array.from(
			{ length: 101 },
			(_, i) =>
				new Exportation(
					i,
					'test.mp4',
					'test.mp4',
					{ width: 1920, height: 1080 },
					0,
					120000,
					'',
					ExportState.CapturingFrames,
					30,
					0,
					0,
					'',
					ExportKind.Video
				)
		);
		for (const job of jobs) job.startAnalytics({ is_batch_export: true });
		now.mockReturnValue(50000);
		for (const [i, job] of jobs.entries()) {
			if (!i) {
				expect(job.trackAnalyticsTerminal(ExportState.Canceled)).toBe(true);
				continue;
			}
			job.renderStartedAt = new Date(15000).toISOString();
			job.pausedMs = 5000;
			expect(job.trackAnalyticsTerminal(ExportState.Exported)).toBe(true);
			expect(job.trackAnalyticsTerminal(ExportState.Exported)).toBe(false);
		}
		const results = track.mock.calls.filter(([name]) => name === 'video_exported');
		expect(results).toHaveLength(100);
		expect(new Set(results.map(([, p]) => p?.workflow_id)).size).toBe(100);
		expect(results[0][1]).toMatchObject({
			queue_ms: 5000,
			pause_ms: 5000,
			render_ms: 30000,
			video_duration_seconds: 120,
			is_batch_export: true
		});
		expect(track.mock.calls.filter(([name]) => name === 'video_export_canceled')).toHaveLength(1);
	});

	it('emits only the first terminal transition with an allowlisted failure stage', () => {
		const workflow: AnalyticsWorkflow = { workflowId: 'export-1', startedAt: 100 };
		vi.spyOn(AnalyticsService, 'trackVideoExportStarted').mockReturnValue(workflow);
		const failed = vi
			.spyOn(AnalyticsService, 'trackVideoExportFailed')
			.mockImplementation(() => undefined);
		const canceled = vi
			.spyOn(AnalyticsService, 'trackVideoExportCanceled')
			.mockImplementation(() => undefined);
		const exportation = new Exportation(
			1,
			'private-name.mp4',
			'C:\\Users\\private\\private-name.mp4',
			{ width: 1920, height: 1080 },
			0,
			10_000,
			'1:1-1:7',
			ExportState.CapturingFrames,
			30,
			0,
			0,
			'',
			ExportKind.Video
		);

		exportation.errorLog = 'Disk full (os error 112) private-name.mp4';
		exportation.startAnalytics({ video_width: 1920, video_height: 1080 });
		expect(
			exportation.trackAnalyticsTerminal(ExportState.Error, {
				failureStage: ExportState.CapturingFrames
			})
		).toBe(true);
		expect(
			exportation.trackAnalyticsTerminal(ExportState.Canceled, {
				cancelSource: 'export_monitor'
			})
		).toBe(false);

		expect(failed).toHaveBeenCalledTimes(1);
		expect(failed).toHaveBeenCalledWith(
			workflow,
			expect.objectContaining({
				failure_stage: 'capturing_frames',
				diagnostic_code: 'storage_full',
				os_code: 112,
				video_width: 1920,
				video_height: 1080
			})
		);
		expect(JSON.stringify(failed.mock.calls[0][1])).not.toMatch(/private-name|Users|path/i);
		expect(canceled).not.toHaveBeenCalled();
	});
});
