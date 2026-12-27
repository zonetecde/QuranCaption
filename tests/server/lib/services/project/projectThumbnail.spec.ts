import { expect, it, vi } from 'vitest';
import { exists } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { TrackType } from '$lib/classes/enums';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { AssetClip, Clip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { newZone } from '$lib/classes/styles/overlayZones';
import type { Layer } from '$lib/render/nativeCaptions';
import { migrationThumbnail, scheduleThumbnail } from '$lib/services/project/projectThumbnail';

vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));
vi.mock('$lib/platform/appData', () => ({ v4Path: vi.fn().mockResolvedValue('test.preview') }));
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: vi.fn().mockResolvedValue(false) }));

it('renders subtitles and the project overlay without a video track during migration and editing', async () => {
	const content = await ProjectContent.getDefaultProjectContent('speech');
	const project = new Project(
		new ProjectDetail('Test', 'Name', undefined, undefined, null, null, 'speech'),
		content
	);
	const audio = content.addAssetHeadless('recitation.mp3')!;
	content.timeline.getTrack(TrackType.Audio).clips = [new AssetClip(0, 10000, audio.id)];
	content.timeline.getSubtitleTrack().clips = [new SpeechClip(1200, 2000, 'Hello')];
	const global = content.videoStyle.getStylesOfTarget('global');
	global.setStyle('overlay-enable', true);
	const top = newZone('fade-down');
	global.setStyle('overlay-zones', JSON.stringify([{}, top]));
	const render = vi.mocked(invoke).mockClear().mockResolvedValue(new ArrayBuffer(0));
	await migrationThumbnail(project);
	scheduleThumbnail(project, true);
	await vi.waitFor(() =>
		expect(render.mock.calls.filter(([op]) => op === 'render_preset_preview')).toHaveLength(2)
	);
	for (const [command, scene] of render.mock.calls) {
		if (command !== 'render_preset_preview') continue;
		expect(scene).toMatchObject({
			timeMs: 1600,
			media: { videos: [] },
			caption: {
				rows: expect.arrayContaining([
					expect.objectContaining({ subtitle: true }),
					expect.objectContaining({
						id: 'global',
						zones: [{ styles: {} }, { styles: top }],
						styles: expect.objectContaining({ 'overlay-enable': 1 })
					})
				])
			}
		});
	}
});

it('prefers a short video over a longer still and a central audio-only subtitle', async () => {
	const content = await ProjectContent.getDefaultProjectContent('speech');
	const project = new Project(
		new ProjectDetail('Test', 'Name', undefined, undefined, null, null, 'speech'),
		content
	);
	const video = content.addAssetHeadless('scene.mp4')!;
	const image = content.addAssetHeadless('image.png')!;
	const audio = content.addAssetHeadless('sound.mp3')!;
	content.timeline.getTrack(TrackType.Audio).clips = [new AssetClip(0, 10000, audio.id)];
	content.timeline.getTrack(TrackType.Video).clips = [
		new AssetClip(0, 4000, image.id),
		new AssetClip(8000, 9000, video.id)
	];
	content.timeline.getSubtitleTrack().clips = [
		new SpeechClip(1000, 2000, 'Image'),
		new SpeechClip(4500, 5500, 'Audio')
	];
	const render = vi.mocked(invoke).mockClear().mockResolvedValue(new ArrayBuffer(0));
	await migrationThumbnail(project);
	expect(render).toHaveBeenCalledWith(
		'render_preset_preview',
		expect.objectContaining({ timeMs: 8500 })
	);
});

it('renders a relocated Minbar asset without changing the saved path', async () => {
	const content = await ProjectContent.getDefaultProjectContent('speech');
	const project = new Project(
		new ProjectDetail('Test', 'Name', undefined, undefined, null, null, 'speech'),
		content
	);
	const path = 'C:/data/com.minbarstudio/assets/1/video.mp4';
	const asset = content.addAssetHeadless(path)!;
	asset.exists = false;
	content.timeline.getTrack(TrackType.Video).clips = [new AssetClip(0, 4000, asset.id)];
	const alternate = 'C:/data/com.minbarcaption/assets/1/video.mp4';
	vi.mocked(exists).mockImplementation(async (p) => p === alternate);
	const render = vi.mocked(invoke).mockClear().mockResolvedValue(new ArrayBuffer(0));
	await migrationThumbnail(project);
	expect(render).toHaveBeenCalledWith(
		'render_preset_preview',
		expect.objectContaining({
			media: expect.objectContaining({ videos: [expect.objectContaining({ path: alternate })] })
		})
	);
	expect(asset.filePath).toBe(path);
	vi.mocked(exists).mockResolvedValue(false);
});

it.each(['recitation', 'speech'] as const)(
	'freezes the central %s subtitle outside fades without changing the project',
	async (kind) => {
		const content = await ProjectContent.getDefaultProjectContent(kind);
		const project = new Project(
			new ProjectDetail('Test', 'Name', undefined, undefined, null, null, kind),
			content
		);
		const asset = content.addAssetHeadless('image.png')!;
		const second = new AssetClip(4800, 8000, asset.id);
		second.adjustments.fadeIn = 500;
		content.timeline.getTrack(TrackType.Video).clips = [
			new AssetClip(0, 4800, asset.id),
			second,
			new AssetClip(8000, 10000, asset.id)
		];
		const text =
			kind === 'speech'
				? new SpeechClip(5300, 5900, 'Hello')
				: new PredefinedSubtitleClip(5300, 5900, 'Other', 'سلام');
		content.timeline.getSubtitleTrack().clips = [
			new Clip(4900, 5100, 'Silence'),
			kind === 'speech'
				? new SpeechClip(5100, 5250, 'Fade')
				: new PredefinedSubtitleClip(5100, 5250, 'Other', 'نص'),
			text
		];
		const styles = content.videoStyle.getStylesOfTarget('arabic');
		const entry = JSON.stringify({ variant: 2, duration: 900 });
		styles.setStyle('animation-0', entry);
		styles.setStyle('animation-1', JSON.stringify({ variant: 0, duration: 200 }));
		if (kind === 'speech') {
			styles.setKeyframe('opacity', 5400, 1);
			styles.setKeyframe('opacity', 5800, 0);
		}
		const render = vi.mocked(invoke).mockClear().mockResolvedValue(new ArrayBuffer(0));
		scheduleThumbnail(project, true);
		await vi.waitFor(() =>
			expect(render).toHaveBeenCalledWith('render_preset_preview', expect.anything())
		);
		const scene = render.mock.calls.at(-1)![1] as { timeMs: number; caption: { rows: Layer[] } };
		expect(scene.timeMs).toBe(kind === 'speech' ? 5400 : 5600);
		const row = scene.caption.rows.find((row) => row.subtitle)!;
		expect(row.runs.length).toBeGreaterThan(0);
		expect(row.styles).not.toHaveProperty('animation-0');
		expect(row.styles).not.toHaveProperty('animation-1');
		expect(styles.getEffectiveValue('animation-0', text.id)).toBe(entry);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			render.mockRejectedValueOnce(new Error('Missing media'));
			await migrationThumbnail(project);
			await migrationThumbnail(project);
			expect(warn).toHaveBeenCalledOnce();
			expect(render).toHaveBeenCalledTimes(3);
		} finally {
			warn.mockRestore();
		}
	}
);
