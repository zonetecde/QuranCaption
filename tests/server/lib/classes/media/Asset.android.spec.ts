import { expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetType } from '$lib/classes/enums';

vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));
vi.mock('$lib/platform/capabilities', async (original) => ({
	...(await original<typeof import('$lib/platform/capabilities')>()),
	isAndroid: true
}));

it('uses the video stream when Android reports a zero duration for a stock MP4', async () => {
	vi.mocked(invoke)
		.mockResolvedValueOnce(0)
		.mockResolvedValueOnce({ streams: [{ codec_type: 'video', duration: '5.000000' }] })
		.mockResolvedValue(0);
	const asset = new Asset('pexels-video.mp4');
	await asset.ensureDurationLoaded();
	expect(asset.duration.ms).toBe(5000);
	expect(asset.hasTimelineAudio()).toBe(false);
});

it('recovers the end time of an already imported video from cached streams', async () => {
	const asset = new Asset();
	asset.type = AssetType.Video;
	asset.metadata.timelineStreams = [{ type: 'video', startMs: 200, durationMs: 4800 }];
	await asset.loadTimelineStreams();
	expect(asset.duration.ms).toBe(5000);
});
