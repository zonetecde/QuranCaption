import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
	Asset,
	AssetClip,
	Clip,
	Project,
	ProjectContent,
	ProjectDetail,
	Timeline,
	TrackType
} from '$lib/classes';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';
import { AssetTrack } from '$lib/classes/Track.svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/main.svelte';
import { normalizeTimelineAudio } from '$lib/services/AudioNormalizationService';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));
vi.mock('svelte-5-french-toast', () => ({
	default: { error: vi.fn(), loading: vi.fn(), success: vi.fn(), dismiss: vi.fn() }
}));

beforeEach(() => {
	initializeClassRegistry();
	loadLocale('en');
	setLocale('en');
	vi.mocked(invoke).mockReset();
	const asset = new Asset();
	asset.filePath = '/recording.wav';
	const track = new AssetTrack(TrackType.Audio);
	const first = new AssetClip(0, 1000, asset.id);
	first.sourceStartTime = 4000;
	const second = new AssetClip(1000, 3000, asset.id);
	const muted = new AssetClip(3000, 4000, asset.id);
	muted.volumePercent = 0;
	track.clips = [first, second, muted];
	globalState.currentProject = new Project(
		new ProjectDetail('Audio', 'Reciter'),
		new ProjectContent(new Timeline([track]), [asset])
	);
	ProjectHistoryManager.resetForCurrentProject();
});

afterEach(() => {
	ProjectHistoryManager.clear();
	globalState.currentProject = null;
});

it('normalizes source ranges to one attainable level and restores their gains in one undo', async () => {
	vi.mocked(invoke).mockResolvedValueOnce([-26, -12]).mockResolvedValueOnce([-12, -2]);
	await normalizeTimelineAudio();
	expect(invoke).toHaveBeenCalledTimes(2);
	expect(invoke).toHaveBeenNthCalledWith(1, 'measure_audio_loudness', {
		sourcePath: '/recording.wav',
		startMs: 4000,
		durationMs: 1000
	});
	expect(invoke).toHaveBeenNthCalledWith(2, 'measure_audio_loudness', {
		sourcePath: '/recording.wav',
		startMs: 0,
		durationMs: 2000
	});
	expect(globalState.getAudioTrack.clips.map((clip) => (clip as AssetClip).volumePercent)).toEqual([
		200, 39.91, 0
	]);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(globalState.getAudioTrack.clips.map((clip) => (clip as AssetClip).volumePercent)).toEqual([
		100, 100, 0
	]);
	expect(ProjectHistoryManager.undo()).toBe(false);
});

it('uses the peak ceiling when it limits the common loudness', async () => {
	vi.mocked(invoke).mockResolvedValueOnce([-19, 0]).mockResolvedValueOnce([-17, -10]);
	await normalizeTimelineAudio();
	expect(globalState.getAudioTrack.clips.map((clip) => (clip as AssetClip).volumePercent)).toEqual([
		89.13, 70.79, 0
	]);
});

it('recognizes media clips even when the constructor identity differs', async () => {
	const track = globalState.getAudioTrack;
	const original = track.clips[0] as AssetClip;
	const clip = Object.assign(new Clip(0, 1000, 'Asset'), {
		assetId: original.assetId,
		sourceStartTime: original.sourceStartTime,
		volumePercent: original.volumePercent
	});
	track.clips = [clip];
	vi.mocked(invoke).mockResolvedValueOnce([-26, -12]);

	await normalizeTimelineAudio();

	expect(invoke).toHaveBeenCalledOnce();
	expect(clip.volumePercent).toBe(200);
});
