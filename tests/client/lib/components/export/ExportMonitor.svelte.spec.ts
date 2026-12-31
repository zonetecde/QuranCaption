import { chooseOption } from '../select';
import { afterEach, beforeEach, test, expect, vi } from 'vitest';
import { render, cleanup } from 'vitest-browser-svelte';
import { page, userEvent } from 'vitest/browser';
import { tick } from 'svelte';
import '../../../../../src/app.css';
import TitleBar from '$lib/components/shell/TitleBar.svelte';
import Monitor from '$lib/components/export/ExportMonitor.svelte';
import { time, percent, elapsed, format, openExportedFile } from '$lib/components/export/monitor';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { globalState as g } from '$lib/runes/globalState.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import Exportation, { ExportKind, ExportState as E } from '$lib/classes/export/Exportation.svelte';
import ExportService, { applyExportProgress } from '$lib/services/export/ExportService';
import ExportQueue from '$lib/services/export/ExportQueue';
import { startRun, finishRun, plannedCount, batchRuns } from '$lib/services/export/batchRuns';
import type { Batch, BatchProjectItem, BatchVariant } from '$lib/classes/project/Batch';
import ModalManager from '$lib/components/modals/ModalManager';
import { promptSession } from '$lib/services/app/promptSession.svelte';
import { exists } from '@tauri-apps/plugin-fs';
import { isAndroid } from '$lib/platform/capabilities';
import { deleteMediaFile } from '$lib/platform/mediaRemoval';

vi.mock('@tauri-apps/api/window', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/window')>()),
	getCurrentWindow: vi.fn().mockReturnValue({
		label: 'main',
		isMaximized: vi.fn().mockResolvedValue(false),
		onResized: vi.fn().mockResolvedValue(vi.fn()),
		requestUserAttention: vi.fn().mockResolvedValue(undefined)
	})
}));
vi.mock('$lib/platform/mediaRemoval', async (original) => ({
	...(await original<typeof import('$lib/platform/mediaRemoval')>()),
	deleteMediaFile: vi.fn()
}));

vi.mock('@tauri-apps/plugin-fs', async (original) => ({
	...(await original<typeof import('@tauri-apps/plugin-fs')>()),
	exists: vi.fn(async () => false),
	stat: vi.fn(async () => ({ size: 512 }))
}));
vi.mock('$lib/services/project/projectThumbnail', async (original) => ({
	...(await original<typeof import('$lib/services/project/projectThumbnail')>()),
	readThumbnail: vi.fn(async () => undefined)
}));

/** @param {number} id Identifiant isolé. @param {E} state Étape. @returns {Exportation} Sortie de test. */
function job(id: number, state = E.Exported) {
	const j = new Exportation(
		id,
		'Test ' + id + '.mp4',
		'C:/test/' + id + '.mp4',
		{ width: 640, height: 360 },
		0,
		447000,
		'67:5',
		state,
		30,
		37
	);
	j.sourceProjectId = 999;
	j.outputCodec = 'H.264';
	j.audioKbps = 256;
	j.date = new Date(Date.now() - id * 1000).toISOString();
	j.renderStartedAt = j.date;
	if (state === E.Exported) j.totalExportTimeMs = 54000;
	return j;
}
/** @param {string} selector Cible du clic. @returns {Promise<void>} Vue actualisée. */
async function click(selector: string) {
	document.querySelector<HTMLButtonElement>(selector)!.click();
	await tick();
}
/** @param {Exportation[]} jobs Sorties à afficher. @returns {Promise<void>} Premier affichage. */
async function open(...jobs: Exportation[]) {
	g.exportations = jobs;
	g.uiState.showExportMonitor = true;
	render(Monitor);
	await tick();
}
beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	g.settings = new Settings();
	vi.spyOn(ExportService, 'saveExports').mockResolvedValue(undefined);
	vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(true);
	vi.spyOn(ExportQueue, 'processExportQueue').mockResolvedValue(undefined);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.mocked(deleteMediaFile).mockReset();
	g.uiState.showExportMonitor = false;
	g.settings = undefined;
	g.exportations = [];
	for (const run of batchRuns.values()) finishRun(run);
	Object.assign(promptSession, { success: false, failed: false, groups: 0 });
});
test('keeps QuranReflect during parallel exports next to the correct job', async () => {
	await page.viewport(1240, 960);
	const primary = job(37, E.CreatingVideo);
	const secondary = job(38, E.CreatingVideo);
	primary.reflectionContext = {
		multiSurah: false,
		surahs: [
			{ surah: 1, firstAyah: 2, lastAyah: 3, ranges: [{ from: 2, to: 3 }], wholeSurah: false }
		]
	};
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ reflections: [] })));
	try {
		await open(secondary, primary);
		const card = document.querySelector<HTMLElement>('.invite')!;
		expect(card.previousElementSibling?.textContent).toContain(primary.finalFileName);
		expect(card.nextElementSibling?.textContent).toContain(secondary.finalFileName);
		expect(card.getBoundingClientRect().top).toBe(
			card.previousElementSibling!.getBoundingClientRect().bottom
		);
		expect(card.offsetWidth).toBe(card.previousElementSibling!.clientWidth);
		g.settings!.persistentUiState.hideReflectionPromptAfterExport = true;
		await tick();
		expect(document.querySelector('.invite')).toBeNull();
	} finally {
		vi.unstubAllGlobals();
	}
});
test('opens an empty history, closes with Escape and reopens the queue', async () => {
	await open();
	expect(document.querySelector('.empty')?.textContent).toContain('No exports');
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	await tick();
	expect(document.querySelector('.monitor')).toBeNull();
	g.exportations = [job(1, E.CreatingVideo)];
	g.uiState.showExportMonitor = true;
	await tick();
	expect(document.querySelectorAll('.hero')).toHaveLength(1);
	await click('.monitor header button:last-child');
	expect(g.uiState.showExportMonitor).toBe(false);
});
test('shows the encoded recovery file in the failed export details without replacing the requested path', async () => {
	await page.viewport(1440, 900);
	const item = job(1, E.CreatingVideo);
	await open(item);
	const recoveryPath = 'C:/test/QC-Recovery-1234567890abcdef.mp4';
	applyExportProgress({
		exportId: 1,
		currentState: E.Error,
		progress: 100,
		currentTime: 0,
		errorLog:
			'QC_EXPORT:' +
			JSON.stringify({ stage: 'publish', error: 'Access is denied (os error 5)', recoveryPath })
	});
	await tick();
	await click('.job .meta');
	const card = document.querySelector('.errorCard')!;
	expect(card.textContent).toContain('Encoding finished');
	expect(card.textContent).toContain(recoveryPath);
	expect(card.textContent).toContain(isAndroid ? 'Share file' : 'Show in folder');
	expect(item.finalFilePath).toBe('C:/test/1.mp4');
	expect(item.currentState).toBe(E.Error);
	vi.mocked(exists).mockClear();
	vi.spyOn(ModalManager, 'errorModal').mockResolvedValue(undefined);
	if (isAndroid) {
		const invoke = vi.fn().mockResolvedValue(true);
		vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
		try {
			await openExportedFile(item, 'share');
			expect(invoke.mock.calls[0]?.slice(0, 2)).toEqual([
				'share_android_export',
				{ uri: recoveryPath, mimeType: 'video/mp4' }
			]);
		} finally {
			vi.unstubAllGlobals();
		}
	} else {
		await openExportedFile(item, 'reveal');
		expect(exists).toHaveBeenCalledWith(recoveryPath);
	}
});

test('aligns mixed-direction filenames with the export metadata', async () => {
	await page.viewport(1440, 900);
	const item = job(1);
	item.finalFileName = '004 النساء - An-Nisa.mp4';
	await open(item);
	const button = document.querySelector<HTMLElement>('.job .name')!;
	const label = button.querySelector('bdi')!;
	expect(label.textContent).toBe(item.finalFileName);
	expect(getComputedStyle(label).direction).toBe('rtl');
	expect(label.getBoundingClientRect().left).toBeCloseTo(button.getBoundingClientRect().left, 0);
	button.parentElement!.dir = 'rtl';
	expect(label.getBoundingClientRect().right).toBeCloseTo(button.getBoundingClientRect().right, 0);
});
test('limits history DOM and retains selection, scroll and filters when resizing', async () => {
	await page.viewport(1440, 900);
	const jobs = Array.from({ length: 1000 }, (_, i) => job(i));
	jobs[0].sourceSpeaker = 'المنشاوي';
	await open(...jobs);
	expect(document.querySelectorAll('.job').length).toBeLessThan(80);
	await click('.job .meta');
	expect(document.querySelector('.extra')?.textContent).toContain('8.28×');
	const feed = document.querySelector<HTMLElement>('.feedList')!;
	feed.scrollTop = 80;
	await click('.expand');
	expect(document.querySelector('.monitor.big')).toBeTruthy();
	expect(document.querySelector('aside h3')?.textContent).toBe(jobs[0].finalFileName);
	expect(feed.scrollTop).toBe(80);
	await click('.expand');
	expect(document.querySelector('.extra')).toBeTruthy();
	const input = document.querySelector<HTMLInputElement>('.searchBar input')!;
	input.value = 'المنشاوي';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	expect(document.querySelectorAll('.job')).toHaveLength(1);
	await click('.expand');
	expect(input.value).toBe('المنشاوي');
	expect(document.querySelector('aside')?.textContent).toContain('Source project unavailable');
});
test('distinguishes manual pause, automatic pause and FIFO without reordering jobs', async () => {
	const a = job(1, E.CreatingVideo),
		b = job(2, E.CreatingVideo),
		c = job(3, E.WaitingForRecord);
	b.pausedAt = Date.now();
	await open(c, b, a);
	expect(document.querySelectorAll('.hero')).toHaveLength(2);
	expect(document.querySelectorAll('.hero.paused .tools button')).toHaveLength(1);
	expect(document.querySelector('.job .name')?.textContent).toBe(c.finalFileName);
	await click('.hero .tools button');
	expect(a.manualPause).toBe(true);
	a.pausedAt = Date.now();
	await tick();
	await click('.hero .tools button');
	expect(a.manualPause).toBe(false);
	expect(g.exportations.map((x) => x.exportId)).toEqual([3, 2, 1]);
});
test('shows a paused batch without offering manual resume during a single export', async () => {
	const batch = job(1, E.CreatingVideo);
	batch.batch = { runId: 'run', batchId: 5, name: 'Batch', order: 1, total: 3 };
	batch.pausedAt = Date.now();
	await open(job(2, E.CreatingVideo), batch);
	expect(document.querySelector('.hero.paused .progressHead')?.textContent).toContain('Paused');
	expect(document.querySelectorAll('.hero.paused .tools button')).toHaveLength(1);
});

test('does not cancel a finished job or accept late progress after cancellation', async () => {
	const a = job(1, E.Initializing);
	await open(a);
	const cancel = vi.spyOn(ExportQueue, 'cancel').mockResolvedValue(undefined);
	vi.mocked(ModalManager.confirmModal).mockImplementationOnce(async () => {
		a.currentState = E.Exported;
		return true;
	});
	await click('.stop');
	expect(cancel).not.toHaveBeenCalled();
	await tick();
	expect(document.querySelector('.searchBar')).toBeTruthy();
	a.currentState = E.Canceled;
	applyExportProgress({ exportId: 1, currentState: E.CreatingVideo, currentTime: 1, progress: 10 });
	expect(a.currentState).toBe(E.Canceled);
});
test('filters failures, copies the full log and removes only matching entries', async () => {
	const a = job(1, E.Error),
		b = job(2, E.CreatingVideo);
	a.errorLog = 'MEDIA_NOT_FOUND\\nclip.wav';
	const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
	await open(a, b, job(3), job(4, E.Canceled));
	await click('.fail');
	expect(document.querySelectorAll('.job')).toHaveLength(1);
	await click('.job .meta');
	await click('.errorCard > button');
	expect(copy).toHaveBeenCalledWith('MEDIA_NOT_FOUND\nclip.wav');
	await click('.clean');
	await chooseOption(document.querySelector('footer .panel-select'), E.Error);
	await click('footer button.ms-auto');
	await tick();
	expect(g.exportations.map((x) => x.exportId)).toEqual([2, 3, 4]);
	expect(ExportService.saveExports).toHaveBeenCalledOnce();
});
test('protects uploading videos and active batch results during bulk cleanup', async () => {
	const batch = { id: 1, name: 'Lot' } as Batch;
	const plan = ['Français', 'English'].map((name, id) => ({
		item: { projectName: 'Test' } as BatchProjectItem,
		v: { id, name } as BatchVariant
	}));
	const first = startRun(batch, plan, 1, 2),
		second = startRun(batch, plan, 0);
	expect(first.id).not.toBe(second.id);
	const a = job(1),
		b = job(2);
	b.batch = first.outputs[0];
	await open(a, b, job(3), job(4, E.WaitingForRecord));
	expect(plannedCount()).toBe(3);
	expect(document.querySelectorAll('.group')).toHaveLength(2);
	await click('.group');
	expect(document.querySelector('.feedList')?.textContent).toContain('Français');
	await click('.monitor nav button:nth-child(2)');
	await click('.job .meta');
	vi.spyOn(ModalManager, 'youtubeUploadModal').mockImplementation(async (_job, update) => {
		update({ status: 'uploading', progress: 2 });
	});
	await click('.extra .more button:nth-child(3)');
	await click('.clean');
	await click('footer button.ms-auto');
	await tick();
	expect(g.exportations.map((x) => x.exportId)).toEqual([1, 2, 4]);
	expect(plannedCount()).toBe(3);
});
test('keeps elapsed time still during a pause, validates progress and handles missing files', async () => {
	const item = job(1, E.CreatingVideo);
	item.renderStartedAt = new Date(5000).toISOString();
	item.pausedAt = 15000;
	item.pausedMs = 3000;
	expect(elapsed(item, 90000)).toBe(7000);
	expect([percent(-1), percent(NaN), percent(111)]).toEqual([0, 0, 100]);
	expect(time(14400000)).toBe('04:00:00');
	item.exportKind = ExportKind.Image;
	expect(format(item)).toBe('PNG');
	item.exportKind = ExportKind.Text;
	item.finalFileName = 'test.vtt';
	expect(format(item)).toBe('VTT');
	const error = vi.spyOn(ModalManager, 'errorModal').mockResolvedValue(undefined);
	await openExportedFile(item);
	expect(exists).toHaveBeenCalledWith(item.finalFilePath);
	expect(error).toHaveBeenCalledOnce();
});

test('keeps the mobile list position across full-screen details and returns one level at a time', async () => {
	await page.viewport(390, 844);
	await open(...Array.from({ length: 50 }, (_, i) => job(i)));
	await click('.expand');
	const feed = document.querySelector<HTMLElement>('.feedList')!;
	feed.scrollTop = 180;
	await click('.job .meta');
	expect(document.querySelector('aside')).toBeTruthy();
	await click('aside .cap button');
	await tick();
	expect(feed.scrollTop).toBe(180);
	expect(document.querySelector('.monitor.big')).toBeTruthy();
	await click('.expand');
	expect(document.querySelector('.monitor.big')).toBeNull();
	await page.viewport(1440, 900);
});

test('shows only new failures in the title bar and clears the indicator when opened', async () => {
	await page.viewport(1440, 900);
	const active = job(3, E.CreatingVideo);
	g.exportations = [active, job(2, E.Error)];
	render(TitleBar);
	await tick();
	expect(document.querySelector('#export-button .track')).toBeTruthy();
	expect(document.querySelector('#export-button .unread')).toBeNull();
	active.currentState = E.Error;
	await tick();
	expect(document.querySelector('#export-button .unread')).toBeTruthy();
	await click('#export-button');
	expect(document.querySelector('#export-button .unread')).toBeNull();
	document.body.click();
	await tick();
	expect(g.uiState.showExportMonitor).toBe(false);
});
test('retains the batch identity through serialization without persisting the running clock', () => {
	const output = job(7);
	output.batch = {
		runId: 'second',
		batchId: 5,
		name: 'Batch',
		variantId: 12,
		variant: 'Français',
		order: 2,
		total: 30
	};
	output.videoPhaseStart = 500;
	const data = output.toJSON();
	expect(data.videoPhaseStart).toBeUndefined();
	const restored = Exportation.fromJSON(data) as Exportation;
	expect(restored.batch).toEqual(output.batch);
	expect(restored.finalFileName).toBe(output.finalFileName);
	expect(restored.totalExportTimeMs).toBe(54000);
});
test('keeps new results outside the confirmed selection and ignores pending jobs', async () => {
	const a = job(1),
		b = job(2, E.WaitingForRecord);
	await open(a, b);
	await click('.monitor nav button:nth-child(2)');
	vi.mocked(ModalManager.confirmModal).mockImplementationOnce(async () => {
		g.exportations.unshift(job(3));
		return true;
	});
	await click('.clean');
	await click('footer button.ms-auto');
	await tick();
	expect(g.exportations.map((j) => j.exportId)).toEqual([3, 2]);
});

/** @param {number} index Position de la ligne. @returns {Promise<void>} Menu disponible. */
async function rightClick(index: number) {
	if (document.querySelector('[role=menu]')) await userEvent.keyboard('{Escape}');
	await page.getByRole('article').nth(index).click({ button: 'right' });
}
test('keeps the expanded row visible above its details in a compact monitor', async () => {
	await page.viewport(1280, 720);
	await open(...Array.from({ length: 30 }, (_, i) => job(i)));
	const feed = document.querySelector<HTMLElement>('.feedList')!;
	const row = feed.querySelectorAll<HTMLElement>('.job')[3];
	row.querySelector<HTMLButtonElement>('.meta')!.click();
	await tick();
	await tick();
	expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(
		feed.getBoundingClientRect().top - 1
	);
	expect(feed.querySelector('.extra')!.getBoundingClientRect().top).toBeLessThan(
		feed.getBoundingClientRect().bottom
	);
});
test('removes only the right-clicked entry, keeping its file', async () => {
	await open(job(1), job(2));
	await rightClick(1);
	expect(document.querySelector('[role=menu]')?.textContent).toContain('Show in folder');
	await page.getByRole('menuitem', { name: 'Remove from history' }).click();
	expect(g.exportations.map((j) => j.exportId)).toEqual([1]);
	expect(deleteMediaFile).not.toHaveBeenCalled();
});
test('requires confirmation, keeps the entry on disk errors and deletes only the selected file on success', async () => {
	const target = job(2);
	await open(job(1), target);
	vi.mocked(ModalManager.confirmModal).mockResolvedValueOnce(false);
	await rightClick(1);
	await page.getByRole('menuitem', { name: 'Delete file' }).click();
	expect(ModalManager.confirmModal).toHaveBeenCalledWith(
		expect.stringContaining(target.finalFilePath)
	);
	expect(deleteMediaFile).not.toHaveBeenCalled();
	await click('.job:nth-of-type(2) .meta');
	vi.mocked(deleteMediaFile).mockRejectedValueOnce(new Error('File in use'));
	await page.getByRole('button', { name: 'Delete file', exact: true }).click();
	expect(g.exportations).toHaveLength(2);
	expect(ExportService.saveExports).not.toHaveBeenCalled();
	await page.getByRole('button', { name: 'Delete file', exact: true }).click();
	expect(deleteMediaFile).toHaveBeenLastCalledWith(target.finalFilePath);
	expect(g.exportations.map((j) => j.exportId)).toEqual([1]);
	expect(ExportService.saveExports).toHaveBeenCalledOnce();
});
test('protects active exports, image folders and overwritten destinations', async () => {
	const active = job(1, E.CreatingVideo),
		images = job(2),
		old = job(3);
	images.exportKind = ExportKind.Image;
	old.finalFilePath = active.finalFilePath;
	await open(active, images, old);
	await rightClick(0);
	expect(document.querySelector('[role=menu]')?.textContent).toContain('Pause');
	expect(document.querySelector('[role=menu]')?.textContent).not.toContain('Remove from history');
	active.currentState = E.Exported;
	await tick();
	for (const i of [1, 2]) {
		await rightClick(i);
		expect(document.querySelector('[role=menu]')?.textContent).toContain('Remove from history');
		expect(document.querySelector('[role=menu]')?.textContent).not.toContain('Delete file');
	}
	await rightClick(0);
	vi.mocked(ModalManager.confirmModal).mockImplementationOnce(async () => {
		const next = job(4, E.WaitingForRecord);
		next.finalFilePath = active.finalFilePath;
		g.exportations.unshift(next);
		return true;
	});
	await page.getByRole('menuitem', { name: 'Delete file' }).click();
	expect(deleteMediaFile).not.toHaveBeenCalled();
	expect(g.exportations).toHaveLength(4);
});
