import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { Quran } from '$lib/classes/quran/Quran';
import Exportation, { ExportState } from '$lib/classes/export/Exportation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import ExportQueue from '$lib/services/export/ExportQueue';
import ExportService from '$lib/services/export/ExportService';
import { prepareRender } from '$lib/services/export/prepareRender';

vi.mock('@tauri-apps/api/core', { spy: true });
vi.mock('@tauri-apps/api/webviewWindow', () => ({ WebviewWindow: vi.fn() }));
vi.mock('$lib/services/app/UserAttentionService', () => ({ notifyLongTaskCompletion: vi.fn() }));
vi.mock('$lib/services/export/prepareRender', () => ({ prepareRender: vi.fn() }));

afterEach(() => {
	globalState.exportations = [];
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
	vi.restoreAllMocks();
});

describe.each(['macos', 'windows', 'linux'])('export coordinator on %s', (platform) => {
	beforeEach(() => {
		vi.stubEnv('TAURI_ENV_PLATFORM', platform);
		vi.stubGlobal('window', globalThis);
		const jobs = [2, 1].map(
			(id) =>
				new Exportation(
					id,
					'test',
					'/test/' + id,
					{ width: 320, height: 180 },
					0,
					1000,
					'',
					ExportState.WaitingForRecord,
					30
				)
		);
		globalState.exportations = jobs;
		vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue(jobs);
		vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
		vi.spyOn(ExportService, 'flushExportLogs').mockResolvedValue();
		vi.spyOn(Quran, 'load').mockResolvedValue();
		vi.spyOn(ExportService, 'loadExports').mockResolvedValue();
		vi.spyOn(ExportService, 'cleanup').mockResolvedValue();
		vi.spyOn(ExportService, 'loadProject').mockResolvedValue({} as never);
		vi.mocked(prepareRender).mockResolvedValue({
			media: {},
			captions: [],
			output: { ranges: [] },
			totalDuration: 1000
		} as never);
	});

	it('cancels an export during preparation without launching the encoder or cleaning twice', async () => {
		const job = globalState.exportations[1];
		const preparing = Promise.withResolvers<Awaited<ReturnType<typeof prepareRender>>>();
		vi.mocked(prepareRender).mockImplementationOnce(() => preparing.promise);
		vi.mocked(invoke).mockResolvedValue(false);
		await ExportQueue.processExportQueue();
		await vi.waitFor(() => expect(prepareRender).toHaveBeenCalled());
		await ExportQueue.cancel(job);
		preparing.resolve({} as never);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(invoke).not.toHaveBeenCalledWith('render_project', expect.anything());
		expect(ExportService.cleanup).toHaveBeenCalledTimes(1);
		expect(job.currentState).toBe(ExportState.Canceled);
	});

	it('runs concurrent exports without creating a WebView or reloading the owner index', async () => {
		const jobs = globalState.exportations;
		const first = Promise.withResolvers<string>();
		const second = Promise.withResolvers<string>();
		vi.mocked(invoke).mockImplementation(async (command, args) => {
			if (command === 'cancel_export') return true;
			if (command === 'render_project')
				return Reflect.get(args!, 'exportId') === '1' ? first.promise : second.promise;
			return 0;
		});
		await ExportQueue.processExportQueue();
		await ExportQueue.processExportQueue();
		await vi.waitFor(() =>
			expect(jobs.map((job) => job.currentState)).toEqual([
				ExportState.CreatingVideo,
				ExportState.CreatingVideo
			])
		);
		await ExportQueue.cancel(jobs[1]);
		second.resolve('/test/2');
		first.reject('EXPORT_CANCELLED');
		await vi.waitFor(() => expect(ExportService.cleanup).toHaveBeenCalledTimes(2));
		expect(jobs.map((job) => job.currentState)).toEqual([
			ExportState.Exported,
			ExportState.Canceled
		]);
		expect(WebviewWindow).not.toHaveBeenCalled();
		expect(ExportService.loadExports).not.toHaveBeenCalled();
		expect(Reflect.get(ExportQueue, 'running').size).toBe(0);
	});
});
