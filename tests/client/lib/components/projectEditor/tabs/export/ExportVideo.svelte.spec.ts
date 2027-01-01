import { chooseOption, openOptions } from '../../../select';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { get } from 'svelte/store';
import { tick } from 'svelte';
import ExportPreview from '$lib/components/projectEditor/tabs/export/ExportPreview.svelte';
import SettingsModal from '$lib/components/settings/Settings.svelte';
import ExportVideo from '$lib/components/projectEditor/tabs/export/ExportVideo.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import ExportImages from '$lib/components/projectEditor/tabs/export/ExportImages.svelte';
import { retainedRanges } from '$lib/services/export/exportRanges';
import ExportQueue from '$lib/services/export/ExportQueue';
import {
	AssetClip,
	PredefinedSubtitleClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import TitleBar from '$lib/components/shell/TitleBar.svelte';
import ExportMonitor from '$lib/components/export/ExportMonitor.svelte';
import { openPath } from '@tauri-apps/plugin-opener';
import Exportation, { ExportKind, ExportState } from '$lib/classes/export/Exportation.svelte';
import ExportService from '$lib/services/export/ExportService';
import Settings from '$lib/classes/settings/Settings.svelte';
import { ProjectEditorState } from '$lib/classes/project/ProjectEditorState.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { AssetTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetType, ProjectEditorTabs, TrackType } from '$lib/classes/enums';
import { Style, VideoStyle } from '$lib/classes/styles';
import { globalState } from '$lib/runes/globalState.svelte';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { exists, readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { VersionService } from '$lib/services/app/VersionService.svelte';
import { appDataDir, join } from '@tauri-apps/api/path';

import { isAndroid, isWindows } from '$lib/platform/capabilities';
import { videoEncoding } from '$lib/services/export/videoEncoding';

const androidInvoke = vi.hoisted(() => vi.fn());

vi.mock('@tauri-apps/api/window', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/window')>()),
	getCurrentWindow: vi.fn().mockReturnValue({
		label: 'main',
		isMaximized: vi.fn().mockResolvedValue(false),
		onResized: vi.fn().mockResolvedValue(vi.fn()),
		requestUserAttention: vi.fn().mockResolvedValue(undefined)
	})
}));
vi.mock('@tauri-apps/api/core', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/core')>()),
	...(import.meta.env.TAURI_ENV_PLATFORM === 'android' ? { invoke: androidInvoke } : {}),
	convertFileSrc: () => 'about:blank'
}));
vi.mock('$lib/components/projectEditor/videoPreview/VideoPreview.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));
vi.mock('$lib/render/nativeProject', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/render/nativeProject')>()),
	nativeMedia: () => ({ videos: [], audios: [] })
}));
vi.mock('@tauri-apps/plugin-opener', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/plugin-opener')>()),
	openPath: vi.fn().mockResolvedValue(undefined)
}));
vi.mock('@tauri-apps/plugin-fs', async () => ({
	...(await vi.importActual<typeof import('@tauri-apps/plugin-fs')>('@tauri-apps/plugin-fs')),
	exists: vi.fn().mockResolvedValue(true),
	stat: vi.fn(async () => ({ isDirectory: true })),
	readDir: vi.fn(async () => [
		{ isFile: true, name: '0002_950ms.png' },
		{ isFile: true, name: '0001_350ms.png' }
	]),
	readTextFile: vi.fn(),
	rename: vi.fn().mockResolvedValue(undefined),
	writeTextFile: vi.fn().mockResolvedValue(undefined)
}));
vi.mock('@tauri-apps/api/path', async () => ({
	...(await vi.importActual<typeof import('@tauri-apps/api/path')>('@tauri-apps/api/path')),
	appDataDir: vi.fn().mockResolvedValue('/test-settings'),
	join: vi.fn().mockImplementation(async (...parts: string[]) => parts.join('/'))
}));
vi.mock('$lib/components/projectEditor/tabs/export/TimeInput.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));
vi.mock('$lib/components/projectEditor/tabs/export/ExportFolderPicker.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));
vi.mock('$lib/components/projectEditor/tabs/styleEditor/Style.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));

/**
 * Installe un projet distinct pour vérifier que les options promotionnelles restent globales.
 * @returns {Promise<void>} Projet initialisé.
 */
async function openProject(): Promise<void> {
	const assets = [AssetType.Audio, AssetType.Video].map((type, index) =>
		Object.assign(new Asset(), { type, id: index + 1 })
	);
	globalState.currentProject = {
		projectEditorState: Object.assign(new ProjectEditorState(), {
			currentTab: ProjectEditorTabs.Export
		}),
		detail: { generateExportFileName: () => 'video' },
		content: new ProjectContent(
			new Timeline([
				new SubtitleTrack(),
				new AssetTrack(TrackType.Audio),
				new AssetTrack(TrackType.Video)
			]),
			assets,
			undefined,
			await VideoStyle.getDefaultVideoStyle()
		)
	} as never;
}

beforeEach(async () => {
	vi.mocked(exists).mockResolvedValue(true);
	vi.mocked(appDataDir).mockResolvedValue('/test-settings');
	vi.mocked(join).mockImplementation(async (...parts: string[]) => parts.join('/'));
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	globalState.settings.appVersion = '3.7.70';
	vi.spyOn(VersionService, 'getAppVersion').mockResolvedValue('3.7.70');
	vi.spyOn(globalState, 'getStyle').mockReturnValue(new Style({ id: 'font-size', value: 42 }));
	await openProject();
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
	globalState.currentProject = null;
	globalState.settings = undefined;
});

test('finds the community sharing switch and preserves an explicit opt-out across projects', async () => {
	const { prepare, rank, reveal } = await import('$lib/components/shell/search/navigate');
	const { entries, index } = prepare('en', false, false);
	const [hit] = rank('share translation splits', entries, index);
	expect(hit.id).toBe('export.shareTranslationSplits');
	Object.assign(globalState.currentProject!, { kind: 'recitation' });
	const video = render(ExportVideo);
	await expect
		.element(video.getByRole('switch', { name: 'Share my translation splits' }))
		.not.toBeInTheDocument();
	await cleanup();
	const ui = globalState.uiState;
	const {
		settingsTab,
		isSettingsOpen,
		openSettingsSectionDirectly,
		searchPanel,
		showExportMonitor
	} = ui;
	try {
		const save = vi.spyOn(Settings, 'save').mockResolvedValue();
		const view = render(SettingsModal, { resolve: vi.fn() });
		expect(await reveal(hit)).toBe(true);
		expect(ui.settingsTab).toBe('telemetry');
		const toggle = view.getByRole('switch', { name: 'Share my translation splits' });
		await expect.element(toggle).toBeChecked();
		await toggle.click();
		expect(save).toHaveBeenCalledOnce();
		expect(globalState.settings!.exportSettings.shareTranslationSplits).toBe(false);
		await openProject();
		Object.assign(globalState.currentProject!, { kind: 'speech' });
		expect(await reveal(hit)).toBe(true);
		await expect.element(toggle).not.toBeChecked();
	} finally {
		Object.assign(ui, {
			settingsTab,
			isSettingsOpen,
			openSettingsSectionDirectly,
			searchPanel,
			showExportMonitor
		});
	}
});

test('records only confirmed batch export choices and keeps numeric values', async () => {
	const history = vi
		.spyOn(ProjectHistoryManager, 'track')
		.mockImplementation((_label, mutate) => mutate());
	const { container } = render(ExportVideo);
	const resolution = container.querySelector<HTMLButtonElement>('.panel-select[value="0"]')!;
	await chooseOption(resolution, '720');
	expect(globalState.getExportState.outputSize).toBe(720);
	expect(history).not.toHaveBeenCalledWith('batch export settings', expect.any(Function));
	globalState.shared.batchReview.active = true;
	try {
		await openOptions(resolution);
		await userEvent.keyboard('{Escape}');
		expect(globalState.getExportState.outputSize).toBe(720);
		expect(history).not.toHaveBeenCalledWith('batch export settings', expect.any(Function));
		await chooseOption(resolution, '1080');
		expect(globalState.getExportState.outputSize).toBe(1080);
		expect(history).toHaveBeenCalledWith('batch export settings', expect.any(Function));
	} finally {
		globalState.shared.batchReview.active = false;
	}
});

test.runIf(isWindows)('only offers GPU encoding after a successful Windows probe', async () => {
	const invoke = vi.fn().mockResolvedValue('h264_nvenc');
	vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
	try {
		const opts = globalState.getExportState;
		opts.videoCodec = 'h264';
		const { container } = render(ExportVideo);
		const select = container.querySelector<HTMLButtonElement>('.panel-select[value="auto"]')!;
		const choices = await openOptions(select);
		expect(choices.some((item) => item.textContent?.includes('GPU'))).toBe(false);
		await vi.waitFor(() =>
			expect(document.querySelector('.context-menu')?.textContent).toContain('NVIDIA NVENC')
		);
		await chooseOption(select, 'hardware');
		expect(videoEncoding(opts).options.encoder).toBe('hardware');
		invoke.mockResolvedValue(null);
		opts.videoCodec = 'h265';
		await vi.waitFor(() =>
			expect(container.querySelector('footer')?.textContent).toContain('Not available')
		);
		expect(select.textContent).not.toContain('GPU');
		expect(opts.encoder).toBe('hardware');
		await chooseOption(select, 'software');
		expect(videoEncoding(opts).options.encoder).toBe('software');
	} finally {
		vi.unstubAllGlobals();
	}
});

test.runIf(isAndroid)(
	'disables unavailable Android codecs and rechecks them when the frame rate changes',
	async () => {
		const invoke = androidInvoke.mockResolvedValue(['h264']);
		try {
			const opts = globalState.getExportState;
			opts.videoCodec = 'h265';
			opts.fps = 30;
			const { container } = render(ExportVideo);
			const picker = container.querySelector<HTMLButtonElement>('.panel-select[value="h265"]')!;
			const [avc, hevc] = await openOptions(picker);
			await vi.waitFor(() => expect(hevc.disabled).toBe(true));
			expect(avc.disabled).toBe(false);
			expect(opts.videoCodec).toBe('h265');
			expect(container.querySelector('footer')?.textContent).toContain('Not available');
			invoke.mockResolvedValue(['h264', 'h265']);
			opts.fps = 24;
			await vi.waitFor(() =>
				expect(
					invoke.mock.calls.some(
						([cmd, args]) => cmd === 'android_video_formats' && args.rate.fps === 24
					)
				).toBe(true)
			);
			expect(hevc.disabled).toBe(false);
		} finally {
			androidInvoke.mockReset();
		}
	}
);

test.each([ExportVideo, ExportImages])(
	'preserves the end of subtitles after a shorter audio clip',
	(component) => {
		vi.spyOn(ProjectHistoryManager, 'track').mockImplementation((_label, mutate) => mutate());
		vi.spyOn(VerseRange.prototype, 'toString').mockReturnValue('1:1');
		globalState.getSubtitleTrack.clips = [
			new SubtitleClip(1000, 4500, 1, 1, 0, 1, 'Verse', [], true, true)
		];

		render(component);
		expect(globalState.getExportState.videoEndTime).toBe(4500);

		cleanup();
		globalState.getExportState.videoEndTime = 0;
		globalState.getAudioTrack.clips = [new AssetClip(500, 2500, 1)];

		render(component);
		expect(globalState.getExportState.videoEndTime).toBe(4500);
	}
);

test('pauses and resumes a live video without storing a restart state', async () => {
	const job = new Exportation(
		41,
		'test.mp4',
		'/out/test.mp4',
		{ width: 1280, height: 720 },
		0,
		10000,
		'',
		ExportState.CreatingVideo,
		30
	);
	const invoke = vi.fn().mockResolvedValue(true);
	vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
	vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue([job]);
	globalState.exportations = [job];
	globalState.uiState.showExportMonitor = true;
	try {
		globalState.currentProject = null;
		const { container } = render(TitleBar);
		await userEvent.click(container.querySelector('button[aria-label="Pause"]')!);
		expect(invoke.mock.calls.find(([cmd]) => cmd === 'set_export_paused')?.slice(0, 2)).toEqual([
			'set_export_paused',
			{ exportId: '41', paused: true }
		]);
		expect(container.querySelector('article.paused .progressHead')?.textContent).toContain(
			'Paused'
		);
		expect(job.toJSON()).not.toHaveProperty('manualPause');
		expect(job.toJSON()).not.toHaveProperty('pausedAt');
		await userEvent.click(container.querySelector('button[aria-label="Resume"]')!);
		expect(globalState.uiState.showExportMonitor).toBe(true);
		document.body.click();
		expect(globalState.uiState.showExportMonitor).toBe(false);
		expect(job.pausedAt).toBeNull();
		expect(job.pausedMs).toBeGreaterThanOrEqual(0);
	} finally {
		vi.unstubAllGlobals();
		globalState.uiState.showExportMonitor = false;
		globalState.exportations = [];
	}
});

test('saves the parallel video export toggle even with an empty queue', async () => {
	const save = vi.spyOn(Settings, 'save').mockResolvedValue();
	globalState.uiState.showExportMonitor = true;
	try {
		const { container } = render(ExportMonitor);
		const toggle = container.querySelector<HTMLInputElement>('#parallel-video-exports')!;
		expect(toggle.checked).toBe(true);
		await userEvent.click(container.querySelector('label[for="parallel-video-exports"]')!);
		expect(globalState.settings?.exportSettings.parallelVideoExports).toBe(false);
		expect(toggle.checked).toBe(false);
		expect(save).toHaveBeenCalledOnce();
	} finally {
		globalState.uiState.showExportMonitor = false;
	}
});

test('opens finished videos, text and the first rendered PNG by name, excluding packages and canceled jobs', async () => {
	const files = ['video.mp4', 'captions.srt', 'frames', 'archive.qc', 'canceled.mp4'];
	globalState.exportations = files.map(
		(name, i) =>
			new Exportation(
				i + 1,
				name,
				'/out/' + name,
				{ width: 1280, height: 720 },
				0,
				1000,
				'',
				i === 4 ? ExportState.Canceled : ExportState.Exported,
				30,
				100,
				0,
				'',
				i === 2 ? ExportKind.Image : name.endsWith('.mp4') ? ExportKind.Video : ExportKind.Text
			)
	);
	const video = globalState.exportations[0];
	video.totalExportTimeMs = 171116;
	video.intervals = [
		{ start: 57960, end: 160280 },
		{ start: 181614, end: 281920 }
	];
	video.verseRange = 'Surah Al-Mulk: 5-11, 14-20';
	video.outputCodec = 'H.264';
	globalState.exportations[0] = Exportation.fromJSON(video.toJSON()) as Exportation;
	globalState.uiState.showExportMonitor = true;
	try {
		const { container } = render(ExportMonitor);
		const filenames = Array.from(container.querySelectorAll<HTMLButtonElement>('article .name'));
		expect(filenames.map((b) => b.title).sort()).toEqual([...files].sort());
		for (const button of filenames) button.click();
		await expect
			.poll(() =>
				vi
					.mocked(openPath)
					.mock.calls.map(([path]) => path)
					.sort()
			)
			.toEqual(['/out/captions.srt', '/out/frames/0001_350ms.png', '/out/video.mp4']);
		const movie = filenames.find((b) => b.title === 'video.mp4')!.closest('article')!;
		await userEvent.click(movie.querySelector<HTMLButtonElement>('button.meta')!);
		await tick();
		const info = container.querySelector('.tech')?.parentElement?.textContent;
		expect(info).toMatch(/0?2:51/);
		expect(info).toContain('1280 × 720');
		expect(info).toContain('30');
		expect(info).toContain('H.264');
		expect(info).toContain('/out/video.mp4');
		expect(info).toContain('Surah Al-Mulk: 5-11, 14-20');
		expect(info).not.toContain(get(LL).export.exportRange());
		expect(info).not.toContain('→');
		expect(info).not.toContain(get(LL).exporterMonitor.openExportLogs());
		expect(container.textContent).not.toContain(get(LL).exporterMonitor.clearExportCache());
	} finally {
		globalState.uiState.showExportMonitor = false;
		globalState.exportations = [];
	}
});

test('defaults to verses and centers exclusions inside the remaining selection', async () => {
	vi.spyOn(ProjectHistoryManager, 'track').mockImplementation((_label, mutate) => mutate());
	vi.spyOn(VerseRange.prototype, 'toString').mockReturnValue('1:1');
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(0, 10000, 1, 1, 0, 1, 'Verse', [], true, true)
	];
	const state = globalState.getExportState;
	state.videoStartTime = 500;
	state.videoEndTime = 8500;
	state.addRandomBackground = true;
	const component = render(ExportVideo);
	expect(state.addRandomBackground).toBe(false);
	expect(state.exportRangeMode).toBe('verse');
	expect([state.videoStartTime, state.videoEndTime]).toEqual([0, 10000]);
	expect(
		Array.from(component.container.querySelectorAll('.left .seg:first-child button'), (button) =>
			button.textContent?.trim()
		).slice(0, 3)
	).toEqual(['By verse', 'By time', 'By meaning']);
	await component.getByRole('button', { name: 'By time' }).click();
	state.videoStartTime = 2000;
	expect(component.container.textContent).not.toContain('Removed');
	const add = component.getByRole('button', { name: 'Add skip range' });
	await add.click();
	await add.click();
	expect(component.container.querySelector('.pair.danger-color')?.textContent).toContain(
		'−00:02.00'
	);
	expect(state.skipRanges).toEqual([
		{ startTime: 5500, endTime: 6500 },
		{ startTime: 3250, endTime: 4250 }
	]);
});

test.each([2000, 12000])(
	'limits playback inherited from the editor at %i ms to the content',
	async (position) => {
		globalState.getAudioTrack.clips = [new AssetClip(0, 10000, 1)];
		globalState.getTimelineState.cursorPosition = position;
		const player = globalState.getVideoPreviewState;
		player.isPlaying = true;
		const play = vi.spyOn(player, 'playRange');
		const pause = vi.spyOn(player, 'pauseAt');
		render(ExportPreview, { ranges: [{ start: 0, end: 10000 }] });
		await tick();
		if (position < 10000) expect(play).toHaveBeenCalledWith(position, 10000);
		else expect(pause).toHaveBeenCalledWith(10000);
	}
);

test('marks skipped time and only jumps over it during export playback', async () => {
	globalState.getAudioTrack.clips = [new AssetClip(0, 10000, 1)];
	const state = globalState.getExportState;
	state.videoStartTime = 1000;
	state.videoEndTime = 9000;
	state.skipRanges = [{ startTime: 3000, endTime: 5000 }];
	const player = globalState.getVideoPreviewState;
	const timeline = globalState.getTimelineState;
	const play = vi.spyOn(player, 'playRange');
	const { container } = render(ExportPreview, {
		ranges: retainedRanges(globalState.currentProject!, 1000, 9000)
	});
	await tick();
	const viewer = container.querySelector('.workspace-viewer')!;
	expect(getComputedStyle(viewer).getPropertyValue('--skip-overlay')).toContain('#ff9933 25% 50%');
	timeline.cursorPosition = 2000;
	player.toggleExportPlayback!(timeline.cursorPosition);
	const cuts = [{ start: 3000, end: 5000 }];
	expect(play).toHaveBeenCalledWith(2000, 9000, cuts);
	player.isPlaying = true;
	await tick();
	timeline.cursorPosition = 3000;
	await tick();
	expect(play).toHaveBeenCalledTimes(1);
	player.isPlaying = false;
	timeline.cursorPosition = 4000;
	await tick();
	expect(timeline.cursorPosition).toBe(4000);
	expect(play).toHaveBeenCalledTimes(1);
	player.toggleExportPlayback!(timeline.cursorPosition);
	expect(play).toHaveBeenCalledTimes(2);
	expect(play).toHaveBeenLastCalledWith(5000, 9000, cuts);
});

test('stops at the selection end when the last part is skipped', async () => {
	globalState.getAudioTrack.clips = [new AssetClip(0, 10000, 1)];
	globalState.getExportState.videoEndTime = 9000;
	const player = globalState.getVideoPreviewState;
	const pause = vi.spyOn(player, 'pauseAt');
	render(ExportPreview, { ranges: [{ start: 0, end: 7000 }] });
	await tick();
	player.toggleExportPlayback!(8000);
	expect(pause).toHaveBeenCalledWith(9000);
});

test('groups verse fragments and snaps range and skip handles to individual clips', () => {
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(0, 2000, 1, 1, 0, 1, 'A', [], true, true),
		new SubtitleClip(2000, 4000, 1, 1, 2, 3, 'B', [], true, true),
		new SubtitleClip(4000, 6000, 1, 1, 0, 3, 'AB', [], true, true),
		new SubtitleClip(6000, 10000, 2, 1, 0, 1, 'C', [], true, true)
	];
	globalState.getAudioTrack.clips = [new AssetClip(3000, 8000, 1)];
	globalState.getVideoTrack.clips = [new AssetClip(1000, 7000, 2)];
	const state = globalState.getExportState;
	state.videoEndTime = 10000;
	state.skipRanges = [{ startTime: 4500, endTime: 5500 }];
	render(ExportPreview, {
		ranges: [
			{ start: 0, end: 4500 },
			{ start: 5500, end: 10000 }
		]
	});
	const rail = document.querySelector<HTMLElement>('.rail')!;
	expect(document.querySelector('.timeline-ruler')).toBeTruthy();
	expect(document.querySelectorAll('.lane[inert]').length).toBeGreaterThan(0);
	vi.spyOn(rail, 'setPointerCapture').mockImplementation(() => {});
	rail.style.width = '1000px';
	/** @param {string} selector Borne à déplacer. @param {number} dx Déplacement en pixels. @returns {void} */
	function drag(selector: string, dx: number) {
		rail
			.querySelector(selector)!
			.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 500 }));
		rail.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 500 + dx }));
		rail.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true }));
	}
	drag('[data-edge=start]', 198);
	drag('[data-edge=end]', -197);
	drag('[data-skip="0"][data-edge=start]', -148);
	drag('[data-skip="0"][data-edge=end]', 147);
	expect(state.videoStartTime).toBe(2000);
	expect(state.videoEndTime).toBe(8000);
	expect(state.skipRanges[0]).toEqual({ startTime: 3000, endTime: 7000 });
	const left = rail.getBoundingClientRect().left;
	const timeline = globalState.getTimelineState;
	rail.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: left + 204 }));
	expect(timeline.cursorPosition).toBe(2000);
	for (const [px, expected] of [
		[97, 1000],
		[296, 3000],
		[397, 4000],
		[704, 7000],
		[797, 8000],
		[810, 8100]
	]) {
		rail.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: left + px }));
		expect(timeline.cursorPosition).toBe(expected);
		expect(timeline.movePreviewTo).toBe(expected);
	}
	rail.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true }));
	document.querySelector<HTMLButtonElement>('.snap')!.click();
	rail.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: left + 204 }));
	expect(timeline.cursorPosition).toBe(2040);
	rail.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true }));
	drag('[data-edge=start]', 98);
	expect(state.videoStartTime).toBe(2980);
});

test('snaps By verse timeline handles to whole verses, including repeated recitations', async () => {
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(0, 2000, 1, 1, 0, 1, 'A', [], true, true),
		new SubtitleClip(2000, 4000, 1, 1, 2, 3, 'B', [], true, true),
		new SubtitleClip(4000, 6000, 1, 1, 0, 3, 'AB', [], true, true),
		new SubtitleClip(6000, 10000, 2, 1, 0, 1, 'C', [], true, true)
	];
	const state = globalState.getExportState;
	state.videoEndTime = 10000;
	state.exportRangeMode = 'verse';
	state.skipRanges = [{ startTime: 4500, endTime: 5500 }];
	const { container } = render(ExportPreview, { ranges: [{ start: 0, end: 10000 }] });
	const rail = container.querySelector<HTMLElement>('.rail')!;
	expect(rail.querySelectorAll('[data-edge]')).toHaveLength(2);
	vi.spyOn(rail, 'setPointerCapture').mockImplementation(() => {});
	rail.style.width = '1000px';
	rail
		.querySelector('[data-edge=start]')!
		.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0 }));
	rail.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 320 }));
	rail.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true }));
	expect(state.videoStartTime).toBe(4000);
	rail.querySelector<HTMLButtonElement>('[data-edge=end]')!.focus();
	await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
	expect(state.videoEndTime).toBe(6000);
	expect(state.skipRanges).toEqual([{ startTime: 4500, endTime: 5500 }]);
});

test('selects Basmala and Amin around a split verse in recitation-only video exports', async () => {
	vi.spyOn(ProjectHistoryManager, 'track').mockImplementation((_label, mutate) => mutate());
	vi.spyOn(VerseRange.prototype, 'toString').mockReturnValue('1:7');
	globalState.getSubtitleTrack.clips = [
		new PredefinedSubtitleClip(500, 1000, 'Basmala'),
		new SubtitleClip(1000, 2000, 1, 7, 0, 1, 'A', [], true, true),
		new SubtitleClip(2000, 4000, 1, 7, 2, 3, 'B', [], true, true),
		new PredefinedSubtitleClip(4000, 5000, 'Amin')
	];
	const state = globalState.getExportState;
	Object.assign(state, {
		exportRangeMode: 'verse',
		exportOnlyRecitation: true,
		videoStartTime: 1000,
		videoEndTime: 4000
	});
	const { container } = render(ExportVideo);
	const start = container.querySelector<HTMLButtonElement>('[data-boundary=start]')!;
	const end = container.querySelector<HTMLButtonElement>('[data-boundary=end]')!;
	start.focus();
	await userEvent.keyboard('{ArrowLeft}');
	end.focus();
	await userEvent.keyboard('{ArrowRight}');
	expect(start.getAttribute('aria-valuetext')).toBe('Basmala');
	expect(end.getAttribute('aria-valuetext')).toBe('Amin');
	expect([state.videoStartTime, state.videoEndTime]).toEqual([500, 5000]);
	expect(
		retainedRanges(globalState.currentProject!, state.videoStartTime, state.videoEndTime)
	).toEqual([{ start: 500, end: 5000 }]);

	container.querySelector<HTMLButtonElement>('.rail [data-edge=start]')!.focus();
	await userEvent.keyboard('{ArrowRight}');
	container.querySelector<HTMLButtonElement>('.rail [data-edge=end]')!.focus();
	await userEvent.keyboard('{ArrowLeft}');
	expect([state.videoStartTime, state.videoEndTime]).toEqual([1000, 4000]);
});

test('edits both verse boundaries across surahs and rejects invalid or reversed ranges', async () => {
	const track = vi
		.spyOn(ProjectHistoryManager, 'track')
		.mockImplementation((_label, mutate) => mutate());
	vi.spyOn(VerseRange.prototype, 'toString').mockReturnValue('8:75 – 9:2');
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(1000, 2000, 8, 75, 0, 1, 'Verse', [], true, true),
		new SubtitleClip(2001, 3000, 9, 1, 0, 1, 'Verse', [], true, true),
		new SubtitleClip(3001, 4000, 9, 2, 0, 1, 'Verse', [], true, true)
	];
	Object.assign(globalState.getExportState, {
		exportRangeMode: 'verse',
		videoStartTime: 1000,
		videoEndTime: 4000
	});
	const component = render(ExportVideo);
	const { fromAyah, toAyah } = get(LL).common;
	const button = (label: string, verse: string) =>
		component.getByRole('button', { name: `${label} ${verse}`, exact: true });

	await button(fromAyah(), '8:75').click();
	const start = component.getByRole('textbox', { name: fromAyah(), exact: true });
	await expect.element(start).toHaveFocus();
	await expect.element(start).toHaveValue('8:75');
	await start.fill('9:1');
	await userEvent.keyboard('{Enter}');
	await expect.element(button(fromAyah(), '9:1')).toHaveFocus();
	expect(globalState.getExportState.videoStartTime).toBe(2001);

	await button(toAyah(), '9:2').click();
	const end = component.getByRole('textbox', { name: toAyah(), exact: true });
	for (const invalid of ['9:999', '8:75']) {
		await end.fill(invalid);
		await userEvent.keyboard('{Enter}');
		await expect.element(end).toHaveAttribute('aria-invalid', 'true');
		expect(globalState.getExportState.videoEndTime).toBe(4000);
	}
	await userEvent.keyboard('{Escape}');
	await expect.element(button(toAyah(), '9:2')).toHaveFocus();
	await button(toAyah(), '9:2').click();
	await end.fill('9:1');
	await userEvent.keyboard('{Enter}');
	await expect
		.element(component.getByRole('slider', { name: get(LL).export.endTime() }))
		.toHaveAttribute('aria-valuetext', '9:1');
	expect(globalState.getExportState.videoEndTime).toBe(3000);
	expect(track.mock.calls.map(([label]) => label)).toEqual([
		'set export verse range start',
		'set export verse range end'
	]);
});

test('persists promotion activation and position across projects and application restarts', async () => {
	const copy = get(LL).export;
	let component = render(ExportVideo);
	const enabled = component.getByRole('switch', {
		name: copy.addQuranCaptionPromotion(),
		exact: false
	});
	await expect.element(enabled).not.toBeChecked();
	expect(globalState.settings!.exportSettings.quranCaptionPromotionPosition).toBe('end');

	expect(component.container.querySelector('img[alt="Quran Caption card"]')).toBeNull();
	await enabled.click();
	expect(component.container.querySelector('img[alt="Quran Caption card"]')).not.toBeNull();
	const position = component.getByRole('button', { name: copy.quranCaptionPromotionPosition() });
	await chooseOption(position.element(), 'start');
	await vi.waitFor(() => expect(writeTextFile).toHaveBeenCalledTimes(2));
	const [path, saved] = vi.mocked(writeTextFile).mock.calls.at(-1)!;
	expect(path).toMatch(/^\/test-settings\/v4\/settings.json\..+\.tmp$/);
	expect(JSON.parse(saved).exportSettings).toMatchObject({
		includeQuranCaptionPromotion: true,
		quranCaptionPromotionPosition: 'start'
	});
	expect(globalState.getExportState.toJSON()).not.toHaveProperty('includeQuranCaptionPromotion');
	expect(globalState.getExportState.toJSON()).not.toHaveProperty('quranCaptionPromotionPosition');

	cleanup();
	await openProject();
	component = render(ExportVideo);
	await expect
		.element(component.getByRole('switch', { name: copy.addQuranCaptionPromotion(), exact: false }))
		.toBeChecked();
	await expect
		.element(component.getByRole('button', { name: copy.quranCaptionPromotionPosition() }))
		.toHaveAttribute('value', 'start');

	cleanup();
	vi.mocked(readTextFile).mockResolvedValue(saved);
	globalState.settings = undefined;
	await Settings.load();
	component = render(ExportVideo);
	expect(globalState.settings!.exportSettings).toMatchObject({
		includeQuranCaptionPromotion: true,
		quranCaptionPromotionPosition: 'start'
	});
	await component
		.getByRole('switch', { name: copy.addQuranCaptionPromotion(), exact: false })
		.click();
	await vi.waitFor(() => expect(writeTextFile).toHaveBeenCalledTimes(3));
	expect(JSON.parse(vi.mocked(writeTextFile).mock.calls.at(-1)![1]).exportSettings).toMatchObject({
		includeQuranCaptionPromotion: false,
		quranCaptionPromotionPosition: 'start'
	});
});

test('selects whole subtitles for Speech images without changing the video range', async () => {
	Object.assign(globalState.currentProject!, { kind: 'speech' });
	globalState.getSubtitleTrack.clips = [
		new SpeechClip(0, 2000, 'A'),
		new SpeechClip(2000, 5000, 'B')
	];
	const state = globalState.getExportState;
	state.videoStartTime = 500;
	state.videoEndTime = 3000;
	const { container } = render(ExportImages);
	const handles = container.querySelectorAll<HTMLButtonElement>('[role="slider"]');
	expect(Array.from(handles, (handle) => handle.getAttribute('aria-valuetext')).sort()).toEqual([
		'#1',
		'#2'
	]);
	container.querySelector<HTMLButtonElement>('[data-boundary=start]')!.focus();
	await userEvent.keyboard('{ArrowRight}');
	expect(container.querySelector('footer')?.textContent).toContain('1 PNG');
	expect([state.videoStartTime, state.videoEndTime]).toEqual([500, 3000]);
});

test('launches image export on an isolated clone with the selected range and background settings', async () => {
	const source = globalState.currentProject!;
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(1000, 2000, 1, 1, 0, 1, 'A', [], true, true),
		new SubtitleClip(2000, 4500, 1, 1, 2, 3, 'B', [], true, true),
		new SubtitleClip(4500, 6000, 1, 2, 0, 1, 'C', [], true, true)
	];
	source.projectEditorState.export.videoStartTime = 1000;
	source.projectEditorState.export.videoEndTime = 4000;
	source.projectEditorState.export.exportWithoutBackground = true;
	const project = {
		detail: { id: 123, name: 'Image project' },
		projectEditorState: { export: { ...source.projectEditorState.export } }
	} as never;
	source.clone = vi.fn().mockReturnValue(project);
	const enqueue = vi.spyOn(ExportQueue, 'enqueue').mockResolvedValue(undefined);
	vi.spyOn(ExportService, 'getExportFolder').mockResolvedValue('/images');
	const component = render(ExportImages);
	expect(component.container.querySelector('aside.left .panel-select')).toBeNull();
	const end = component.container.querySelector<HTMLButtonElement>('[data-boundary=end]')!;
	expect(end.getAttribute('aria-valuetext')).toBe('1:1 (2)');
	end.focus();
	await userEvent.keyboard('{ArrowLeft}');
	expect(end.getAttribute('aria-valuetext')).toBe('1:1');
	expect(component.container.querySelector('footer')?.textContent).toContain('1 PNG');
	await userEvent.keyboard('{ArrowRight}');
	await userEvent.keyboard('{ArrowRight}');
	expect(component.container.querySelector('footer')?.textContent).toContain('3 PNG');
	await userEvent.keyboard('{ArrowLeft}');
	expect(component.container.querySelector('footer')?.textContent).toContain('2 PNG');
	const copy = get(LL).export as unknown as { exportImages: () => string };
	await component.getByRole('button', { name: copy.exportImages() }).click();
	await vi.waitFor(() => expect(enqueue).toHaveBeenCalledOnce());
	expect(enqueue).toHaveBeenCalledWith(
		project,
		expect.objectContaining({
			exportKind: ExportKind.Image,
			preferences: expect.objectContaining({ videoCodec: 'h264', performanceProfile: 'balanced' }),
			finalFilePath: expect.stringMatching(/^\/images\/Image project_images_\d+$/)
		})
	);
	expect(project).toMatchObject({
		projectEditorState: { export: { videoStartTime: 1000, videoEndTime: 4500 } }
	});
	expect(globalState.currentProject).toBe(source);
	expect(source.projectEditorState.export.videoStartTime).toBe(1000);
	expect(source.projectEditorState.export.videoEndTime).toBe(4000);
	expect(source.projectEditorState.export.exportWithoutBackground).toBe(true);
});

test('keeps explicit time selection and cuts after leaving and returning to Video', async () => {
	vi.spyOn(ProjectHistoryManager, 'track').mockImplementation((_label, mutate) => mutate());
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(0, 10000, 1, 1, 0, 1, 'Verse', [], true, true)
	];
	const opts = globalState.getExportState;
	const component = render(ExportVideo);
	await component.getByRole('button', { name: 'By time' }).click();
	opts.videoStartTime = 2000;
	opts.videoEndTime = 8000;
	opts.skipRanges = [{ startTime: 4000, endTime: 5000 }];
	cleanup();
	const view = render(ExportVideo);
	expect([opts.exportRangeMode, opts.videoStartTime, opts.videoEndTime]).toEqual([
		'time',
		2000,
		8000
	]);
	expect(view.container.querySelector('.pair.danger-color')?.textContent).toContain('−00:01.00');
});

test('rejects fractional keyframe intervals before a native u32 is required', async () => {
	vi.spyOn(ProjectHistoryManager, 'track').mockImplementation((_label, mutate) => mutate());
	globalState.getAudioTrack.clips = [new AssetClip(0, 10000, 1)];
	const component = render(ExportVideo);
	const submit = component.container.querySelector<HTMLButtonElement>('footer .primary')!;
	expect(submit.disabled).toBe(false);
	const input = component.container.querySelector<HTMLInputElement>('input[max="60"]')!;
	input.value = '1.5';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await Promise.resolve();
	expect(submit.disabled || Number.isInteger(globalState.getExportState.keyframes)).toBe(true);
});

test('keeps the verse selector and applies timeline cuts to a selected recitation card', async () => {
	const { meaningSource } = await import('$lib/services/export/SpeechMeaningExportService');
	vi.spyOn(ProjectHistoryManager, 'track').mockImplementation((_label, mutate) => mutate());
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(0, 10000, 1, 1, 0, 1, 'Verse', [], true, true)
	];
	const opts = globalState.getExportState;
	opts.exportRangeMode = 'meaning';
	opts.meaningRanges = [
		{
			id: 'one',
			startKey: '1:1',
			endKey: '1:1',
			startTime: 0,
			endTime: 10000,
			durationMs: 10000,
			exceedsMaxDuration: false
		}
	];
	opts.meaningSource = meaningSource(globalState.currentProject!);
	const view = render(ExportVideo);
	expect(view.container.querySelector('.rail [data-edge]')).toBeNull();
	view.container.querySelector<HTMLButtonElement>('.left button[aria-pressed=false] bdi')!.click();
	await tick();
	const start = view.container.querySelector<HTMLButtonElement>('.rail [data-edge=start]')!;
	start.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
	await tick();
	expect(opts.meaningAdjustments.one).toEqual({ startTime: 10, endTime: 10000 });
	await view.getByRole('button', { name: 'Add skip range' }).click();
	expect(view.container.querySelector('.pair.danger-color')?.textContent).toContain('−00:01.00');
});

test('exports the remaining Speech excerpt when the last active one is deselected after remount', async () => {
	const { meaningSource } = await import('$lib/services/export/SpeechMeaningExportService');
	vi.spyOn(ProjectHistoryManager, 'track').mockImplementation((_label, mutate) => mutate());
	Object.assign(globalState.currentProject!, { kind: 'speech' });
	const { ProjectDetail } = await import('$lib/classes/project/ProjectDetail.svelte');
	globalState.currentProject!.detail = new ProjectDetail(
		'Talk',
		'',
		undefined,
		undefined,
		null,
		null,
		'speech'
	);
	const { SpeechTrack } = await import('$lib/classes/timeline/tracks/SpeechTrack.svelte');
	globalState.currentProject!.content.timeline.tracks[0] = new SpeechTrack();
	globalState.getSubtitleTrack.clips = [
		new SpeechClip(0, 2000, 'A'),
		new SpeechClip(2000, 5000, 'B')
	];
	const opts = globalState.getExportState;
	opts.exportRangeMode = 'meaning';
	opts.meaningRanges = globalState.getSubtitleTrack.clips.map(({ startTime, endTime }, i) => ({
		title: 'Excerpt ' + i,
		context: '',
		id: String(i),
		startTime,
		endTime,
		durationMs: endTime - startTime,
		exceedsMaxDuration: false
	}));
	opts.meaningSource = meaningSource(globalState.currentProject!);
	const toggle = async (container: ParentNode, title: string) => {
		const button = Array.from(container.querySelectorAll('button')).find((b) =>
			b.textContent?.includes(title)
		)!;
		button.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
		await Promise.resolve();
	};
	const component = render(ExportVideo);
	const name = component.container.querySelector<HTMLInputElement>(
		'aside.right input[placeholder]'
	)!;
	await toggle(component.container, 'Excerpt 0');
	expect(name.placeholder).toBe('Excerpt 0');
	expect(name.value).toBe('');
	const rail = component.container.querySelector<HTMLElement>('.rail')!;
	vi.spyOn(rail, 'setPointerCapture').mockImplementation(() => {});
	rail.style.width = '500px';
	rail
		.querySelector('[data-edge=end]')!
		.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 200 }));
	rail.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 160 }));
	rail.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true }));
	await tick();
	expect(opts.videoEndTime).toBe(1600);
	expect(name.placeholder).toBe('Excerpt 0');
	await component.getByRole('button', { name: 'Add skip range' }).click();
	expect(opts.skipRanges).toEqual([{ startTime: 400, endTime: 1200 }]);
	expect(rail.querySelectorAll('[data-skip]')).toHaveLength(2);
	expect(component.container.querySelector('.pair.danger-color')?.textContent).toContain(
		'−00:00.80'
	);
	await toggle(component.container, 'Excerpt 1');
	expect(name.placeholder).toBe('Excerpt 1');
	opts.customFileName = 'My talk';
	expect(opts.selectedMeaningRangeIds).toEqual(['0', '1']);
	cleanup();
	const view = render(ExportVideo);
	await toggle(view.container, 'Excerpt 1');
	const field = view.container.querySelector<HTMLInputElement>('aside.right input[placeholder]')!;
	expect(field.value).toBe('My talk');
	await userEvent.clear(field);
	expect(field.placeholder).toBe('Excerpt 0');
	expect(opts.selectedMeaningRangeIds).toEqual(['0']);
	expect([opts.videoStartTime, opts.videoEndTime]).toEqual([0, 1600]);
	expect(opts.skipRanges).toEqual([{ startTime: 400, endTime: 1200 }]);
});

test('routes I and O to the exact cursor or the complete verse only while Export is active', async () => {
	const { default: ShortcutService } = await import('$lib/services/shortcuts/ShortcutService');
	vi.spyOn(ProjectHistoryManager, 'track').mockImplementation((_label, mutate) => mutate());
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(0, 2000, 1, 1, 0, 1, 'A', [], true, true),
		new SubtitleClip(2000, 4000, 1, 1, 2, 3, 'B', [], true, true),
		new SubtitleClip(4000, 6000, 1, 1, 0, 3, 'AB', [], true, true)
	];
	const opts = globalState.getExportState;
	opts.videoEndTime = 6000;
	opts.skipRanges = [{ startTime: 3300, endTime: 3500 }];
	const timeline = globalState.getTimelineState;
	ShortcutService.init();
	try {
		render(ExportPreview, { ranges: [{ start: 0, end: 6000 }] });
		timeline.cursorPosition = 1999;
		for (const extra of [{ ctrlKey: true }, { isComposing: true }])
			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', ...extra }));
		expect(opts.videoStartTime).toBe(0);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i' }));
		expect(opts.videoStartTime).toBe(1999);
		expect(timeline.cursorPosition).toBe(1999);
		opts.exportRangeMode = 'verse';
		await Promise.resolve();
		timeline.cursorPosition = 3999;
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i' }));
		expect(opts.videoStartTime).toBe(0);
		timeline.cursorPosition = 4000;
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o' }));
		expect(opts.videoEndTime).toBe(4000);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i' }));
		expect(opts.videoStartTime).toBe(0);
		expect(opts.skipRanges).toEqual([{ startTime: 3300, endTime: 3500 }]);
		opts.exportRangeMode = 'meaning';
		await Promise.resolve();
		timeline.cursorPosition = 3000;
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i' }));
		expect(opts.videoStartTime).toBe(0);
		opts.exportRangeMode = 'time';
		await Promise.resolve();
		cleanup();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i' }));
		expect(opts.videoStartTime).toBe(0);
	} finally {
		ShortcutService.cleanup();
	}
});

test('targets individual fragments in Images and resolves silence ties toward the selected edge', async () => {
	const { unitAtCursor, buildVerseRangeSliderOptions } = await import(
		'$lib/components/projectEditor/tabs/export/VerseRangeSlider'
	);
	const units = buildVerseRangeSliderOptions(
		[0, 2000, 5000].map((startTime) => ({
			verseKey: '1:1',
			startTime,
			endTime: startTime + 2000,
			newOccurrence: true
		}))
	);
	expect(unitAtCursor(units, 2000, 'start')).toBe(1);
	expect(unitAtCursor(units, 2000, 'end')).toBe(0);
	expect(unitAtCursor(units, 4500, 'start')).toBe(2);
	expect(unitAtCursor(units, 4500, 'end')).toBe(1);
	const { default: ShortcutService } = await import('$lib/services/shortcuts/ShortcutService');
	ShortcutService.init();
	try {
		globalState.getAudioTrack.clips = [new AssetClip(0, 7000, 1)];
		const { container } = render(ExportPreview, {
			imageUnits: units,
			imageStart: 0,
			imageEnd: 2,
			ranges: [{ start: 0, end: 7000 }]
		});
		globalState.getTimelineState.cursorPosition = 3999;
		const field = document.createElement('input');
		container.append(field);
		const event = new KeyboardEvent('keydown', { key: 'i', bubbles: true, cancelable: true });
		field.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
		for (const key of ['i', 'o']) {
			const keydown = new KeyboardEvent('keydown', { key, cancelable: true });
			window.dispatchEvent(keydown);
			expect(keydown.defaultPrevented).toBe(true);
		}
		expect(globalState.getExportState.videoStartTime).toBe(0);
		expect(globalState.getExportState.videoEndTime).toBe(0);
	} finally {
		ShortcutService.cleanup();
	}
});

test.each(['Cancel', 'Replace', 'Keep both'])(
	'resolves a desktop export collision with %s',
	async (choice) => {
		const { default: ExportFileService } = await import('$lib/services/export/ExportFileService');
		vi.mocked(exists).mockImplementation(async (path) => path === '/out/video.mp4');
		const publish = vi.fn().mockResolvedValue(undefined);
		const result = ExportFileService.destination('/out/video.mp4', true, publish);
		await vi.waitFor(() => expect(document.querySelector('.modal-wrapper')).toBeTruthy());
		const button = Array.from(
			document.querySelectorAll<HTMLButtonElement>('.modal-wrapper button')
		).find((b) => b.textContent?.trim() === choice);
		expect(button).toBeDefined();
		button!.click();
		const destination = await result;
		if (choice === 'Cancel') {
			expect(destination).toBeNull();
			expect(publish).not.toHaveBeenCalled();
		} else {
			const overwrite = choice === 'Replace';
			const path = overwrite ? '/out/video.mp4' : '/out/video-1.mp4';
			expect(destination).toEqual({ path, overwrite });
			expect(publish).toHaveBeenCalledExactlyOnceWith(path, overwrite);
		}
	}
);
