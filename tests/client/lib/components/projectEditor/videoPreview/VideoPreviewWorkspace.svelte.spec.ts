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

vi.mock('$lib/components/projectEditor/videoPreview/nativeCaptions', () => ({
	nativeCaptions: () => []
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
