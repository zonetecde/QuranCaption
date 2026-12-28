import { afterEach, describe, expect, it, vi } from 'vitest';
import Exportation, { ExportKind, ExportState } from '$lib/classes/export/Exportation.svelte';
import { AnalyticsService, type AnalyticsWorkflow } from '$lib/services/app/AnalyticsService';

afterEach(() => vi.restoreAllMocks());

describe('video export analytics terminal guard', () => {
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
