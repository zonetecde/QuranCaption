import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import ModalManager from '$lib/components/modals/ModalManager';
import { loadAllLocales } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/globalState.svelte';
import ExportService from '$lib/services/export/ExportService';
import Exportation, { ExportKind, ExportState } from '$lib/classes/export/Exportation.svelte';

vi.mock('@tauri-apps/api/core', { spy: true });
vi.mock('@tauri-apps/api/window', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/window')>()),
	getCurrentWindow: () => ({ label: 'main' })
}));

loadAllLocales();

afterEach(() => {
	globalState.exportations = [];
	vi.clearAllMocks();
});

it('preserves the visible history on read failure and never requests an empty merge', async () => {
	const message = vi.spyOn(ModalManager, 'errorModal').mockResolvedValue();
	const ipc = vi
		.mocked(invoke)
		.mockResolvedValueOnce([
			[{ exportId: 7, currentState: ExportState.Exported }],
			'exports-corrupt-test.json'
		]);
	await ExportService.loadExports();
	expect(message).toHaveBeenCalledWith(
		expect.any(String),
		expect.any(String),
		'exports-corrupt-test.json'
	);
	await vi.waitFor(() => expect(message).toHaveBeenCalledTimes(1));
	ipc.mockRejectedValueOnce('denied');
	await expect(ExportService.loadExports()).rejects.toBe('denied');
	expect(globalState.exportations.map((item) => item.exportId)).toEqual([7]);
	expect(message).toHaveBeenCalledTimes(2);
	expect(ipc.mock.calls.map(([command]) => command)).toEqual([
		'load_export_entries',
		'load_export_entries'
	]);
});

it('retries a failed deletion without replacing entries from another window', async () => {
	const message = vi.spyOn(ModalManager, 'errorModal').mockResolvedValue();
	const ipc = vi
		.mocked(invoke)
		.mockResolvedValueOnce([
			[7, 9].map((exportId) => ({ exportId, currentState: ExportState.Exported })),
			null
		]);
	await ExportService.loadExports();
	globalState.exportations = globalState.exportations.filter((item) => item.exportId !== 7);
	ipc.mockRejectedValueOnce('disk full').mockResolvedValueOnce(null);
	await expect(ExportService.saveExports()).rejects.toBe('disk full');
	await ExportService.saveExports();
	expect(message).toHaveBeenCalledTimes(1);
	expect(ipc).toHaveBeenLastCalledWith('merge_export_entries', {
		ownedExportIds: [7],
		exports: []
	});
});

it('publishes the queued job only once the primary index commits, even if its backup fails', async () => {
	const message = vi.spyOn(ModalManager, 'errorModal').mockResolvedValue();
	const job = new Exportation(
		71,
		'a.mp4',
		'/a.mp4',
		{ width: 10, height: 10 },
		0,
		100,
		'',
		ExportState.WaitingForRecord,
		30
	);
	const ipc = vi.mocked(invoke).mockRejectedValueOnce('denied');
	await expect(ExportService.saveExports(job)).rejects.toBe('denied');
	expect(globalState.exportations).toEqual([]);
	expect(ExportService.currentlyExportingProjects()).toEqual([]);
	ipc.mockResolvedValueOnce('BACKUP_WRITE_FAILED: disk full');
	const commit = ExportService.saveExports(job);
	expect(globalState.exportations).toEqual([]);
	await commit;
	expect(message).toHaveBeenLastCalledWith(
		expect.any(String),
		expect.any(String),
		'BACKUP_WRITE_FAILED: disk full'
	);
	expect(ExportService.currentlyExportingProjects()).toEqual([job]);
	expect(job.exportKind).toBe(ExportKind.Video);
});
