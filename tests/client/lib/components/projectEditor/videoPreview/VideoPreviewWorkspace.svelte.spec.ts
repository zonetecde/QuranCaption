import VideoEditor from '$lib/components/projectEditor/tabs/videoEditor/VideoEditor.svelte';
import { CustomTextTrack } from '$lib/classes/Track.svelte';
import '../../../../../../src/app.css';
import { page } from '@vitest/browser/context';
import { display } from '$lib/runes/display.svelte';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import {
	Asset,
	AssetClip,
	AssetType,
	Duration,
	Project,
	ProjectContent,
	ProjectDetail,
	Timeline,
	TrackType
} from '$lib/classes';
import { AssetTrack, SubtitleTrack } from '$lib/classes/Track.svelte';
import Settings from '$lib/classes/Settings.svelte';
import { Category, Style, StylesData } from '$lib/classes/VideoStyle.svelte';
import { globalState } from '$lib/runes/main.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import VideoPreviewWorkspace from '$lib/components/projectEditor/videoPreview/VideoPreviewWorkspace.svelte';

vi.mock('@tauri-apps/api/event', () => ({ listen: async () => vi.fn() }));
vi.mock('@tauri-apps/api/webview', () => ({
	getCurrentWebview: () => ({ onDragDropEvent: async () => vi.fn() })
}));
vi.mock(
	'$lib/components/projectEditor/tabs/videoEditor/assetsManager/DownloadFromQuranicUniversalAudioSection.svelte',
	async () => ({
		default: (await import('../../../../stubs/EmptyComponent.svelte')).default
	})
);

const captionLayers = vi.hoisted(() => [] as string[]);
vi.mock('$lib/components/projectEditor/videoPreview/nativeCaptions', () => ({
	nativeCaptions: () =>
		captionLayers.length ? [{ rows: captionLayers.map((id) => ({ id })) }] : []
}));
vi.mock('@tauri-apps/api/core', () => ({
	invoke: vi.fn(),
	convertFileSrc: (path: string) => path
}));

vi.mock('$lib/services/ShortcutService', () => ({
	default: { registerShortcut: vi.fn(), unregisterShortcut: vi.fn() }
}));
vi.mock('$lib/components/projectEditor/videoPreview/VideoOverlay.svelte', async () => ({
	default: (await import('../../../../stubs/EmptyComponent.svelte')).default
}));

const originalSettings = globalState.settings;

/** Prépare un projet avec un MKV sur la piste audio, sans charger de fichier. @returns {Project} Projet testé. */
function createProject(): Project {
	const asset = new Asset();
	asset.id = 1;
	asset.fileName = 'recording.MKV';
	asset.filePath = '/recording.MKV';
	asset.type = AssetType.Video;
	asset.duration = new Duration(2000);
	const track = new AssetTrack(TrackType.Audio);
	track.clips = [new AssetClip(0, 2000, asset.id)];
	const project = new Project(
		new ProjectDetail('Preview', 'Reciter'),
		new ProjectContent(
			new Timeline([new AssetTrack(TrackType.Video), track, new SubtitleTrack()]),
			[asset]
		)
	);
	project.content.videoStyle.styles.push(
		new StylesData('global', [
			new Category({
				id: 'video',
				styles: [new Style({ id: 'video-dimension', value: { width: 1080, height: 1920 } })]
			})
		])
	);
	globalState.currentProject = project;
	return project;
}

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	vi.mocked(invoke)
		.mockClear()
		.mockResolvedValue({ duration: 2, time: 0, playing: false, error: '' });
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	globalState.currentProject = null;
	globalState.settings = originalSettings;
});

test('opens the actual media in the native renderer and releases it on unmount', async () => {
	createProject();
	const component = render(VideoPreviewWorkspace, { showControls: false });
	await expect
		.poll(() => vi.mocked(invoke).mock.calls)
		.toContainEqual([
			'native_preview',
			{
				request: expect.objectContaining({
					action: 'load',
					media: expect.objectContaining({
						audios: [expect.objectContaining({ path: '/recording.MKV' })]
					})
				})
			}
		]);
	component.unmount();
	await expect
		.poll(() => vi.mocked(invoke).mock.calls)
		.toContainEqual(['native_preview', { request: { action: 'stop' } }]);
});

test('exposes native playback errors in the preview', async () => {
	createProject();
	vi.mocked(invoke).mockResolvedValue({
		duration: 2,
		time: 0,
		playing: false,
		error: 'Unsupported media'
	});
	const component = render(VideoPreviewWorkspace, { showControls: false });
	await expect.poll(() => component.container.textContent).toContain('Unsupported media');
});

test('passes clip gain above 100% on load and on changes', async () => {
	const project = createProject();
	const clip = project.content.timeline.getFirstTrack(TrackType.Audio).clips[0] as AssetClip;
	clip.volumePercent = 150;
	render(VideoPreviewWorkspace, { showControls: false });
	for (const volume of [1.5, 2]) {
		clip.volumePercent = 100 * volume;
		await expect
			.poll(() => vi.mocked(invoke).mock.calls)
			.toContainEqual([
				'native_preview',
				{
					request: expect.objectContaining({
						action: 'load',
						media: expect.objectContaining({
							audios: [expect.objectContaining({ volume })]
						})
					})
				}
			]);
	}
});

test('keeps the editor and reloads the cursor and captions when Android replaces its surface', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(1280, 800);
		const project = createProject();
		const editor = project.projectEditorState;
		editor.timeline.cursorPosition = 1250;
		editor.timeline.zoom = 35;
		project.content.timeline.tracks.unshift(new CustomTextTrack());
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		const component = render(VideoEditor);
		const tracks = component.container.querySelector('#timeline');
		const preview = component.container.querySelector('#preview');
		expect(tracks).toBeTruthy();
		expect(preview).toBeTruthy();
		await expect.poll(() => display.mode).toBe('expanded');
		await expect
			.poll(() => vi.mocked(invoke).mock.calls)
			.toContainEqual(['native_preview', { request: expect.objectContaining({ action: 'load' }) }]);
		vi.mocked(invoke).mockClear();

		await page.viewport(390, 844);
		await expect.poll(() => display.mode).toBe('compact');
		expect(display.orientation).toBe('portrait');
		const drawer = component.container.querySelector<HTMLButtonElement>('.asset-switch')!;
		drawer.click();
		await expect.poll(() => drawer.getAttribute('aria-expanded')).toBe('true');
		const select = component.container.querySelector<HTMLButtonElement>(
			'[aria-label="Select media"]'
		)!;
		select.click();
		await expect.poll(() => select.getAttribute('aria-pressed')).toBe('true');
		await page.viewport(844, 390);
		await expect.poll(() => display.orientation).toBe('landscape');
		expect(component.container.querySelector('#timeline')).toBe(tracks);
		expect(component.container.querySelector('#preview')).toBe(preview);
		expect(drawer.getAttribute('aria-expanded')).toBe('true');
		expect(select.getAttribute('aria-pressed')).toBe('true');
		expect(globalState.getTimelineState.zoom).toBe(35);
		expect(vi.mocked(invoke).mock.calls).not.toContainEqual([
			'native_preview',
			{ request: { action: 'stop' } }
		]);

		window.dispatchEvent(new Event('qc-surface'));
		await expect
			.poll(() => vi.mocked(invoke).mock.calls)
			.toContainEqual([
				'native_preview',
				{ request: expect.objectContaining({ action: 'load', time: 1.25, captions: [] }) }
			]);
		expect(globalState.currentProject?.projectEditorState).toBe(editor);
		expect(globalState.getTimelineState.cursorPosition).toBe(1250);
	} finally {
		await page.viewport(...initial);
	}
});

test('a coarse pointer enables touch controls without switching the desktop layout', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	const touch = vi.spyOn(display, 'hasTouch', 'get').mockReturnValue(true);
	try {
		await page.viewport(390, 844);
		await expect.poll(() => display.compact).toBe(true);
		await page.viewport(1280, 800);
		await expect.poll(() => display.mode).toBe('expanded');
		expect(display.compact).toBe(false);
		expect(display.touchControls).toBe(true);
	} finally {
		touch.mockRestore();
		await page.viewport(...initial);
	}
});

test('replays the same passage from its first millisecond without pausing another seek', async () => {
	createProject();
	render(VideoPreviewWorkspace, { showControls: false });
	const calls = vi.mocked(invoke).mock.calls;
	await expect
		.poll(() => calls)
		.toContainEqual([
			'native_preview',
			{
				request: expect.objectContaining({ action: 'load' })
			}
		]);
	const player = globalState.getVideoPreviewState;
	player.playFrom(0);
	await expect
		.poll(() => calls)
		.toContainEqual(['native_preview', { request: { action: 'toggle' } }]);
	player.isPlaying = true;
	player.playFrom(0);
	await expect
		.poll(() =>
			calls.filter(
				([, args]) =>
					(args as { request?: { action: string; time: number } })?.request?.action === 'seek'
			)
		)
		.toHaveLength(2);
	expect(
		calls.filter(
			([, args]) => (args as { request?: { action: string } })?.request?.action === 'toggle'
		)
	).toHaveLength(1);
	expect(calls).toContainEqual([
		'native_preview',
		{ request: expect.objectContaining({ action: 'seek', time: 0 }) }
	]);
});

test('includes only requested custom layers while capturing a preset and restores the preview', async () => {
	createProject();
	const library = globalState.presetLibrary;
	const originalSelection = library.includedCustomClipIds;
	captionLayers.push('arabic', 'custom:3', 'custom:42');
	try {
		library.includedCustomClipIds = new Set([42]);
		library.isGeneratingPreview = true;
		render(VideoPreviewWorkspace, { showControls: false });
		await expect
			.poll(() => vi.mocked(invoke).mock.calls)
			.toContainEqual([
				'native_preview',
				{
					request: expect.objectContaining({
						action: 'load',
						captions: [{ rows: [{ id: 'arabic' }, { id: 'custom:42' }] }]
					})
				}
			]);
		library.isGeneratingPreview = false;
		await expect
			.poll(() => vi.mocked(invoke).mock.calls)
			.toContainEqual([
				'native_preview',
				{
					request: expect.objectContaining({
						action: 'captions',
						captions: [{ rows: captionLayers.map((id) => ({ id })) }]
					})
				}
			]);
	} finally {
		captionLayers.length = 0;
		library.isGeneratingPreview = false;
		library.includedCustomClipIds = originalSelection;
	}
});
