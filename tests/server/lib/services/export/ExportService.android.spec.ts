import { afterEach, describe, expect, it, vi } from 'vitest';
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
	isAndroid: true,
	isMobile: true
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
