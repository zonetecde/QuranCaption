import { normalizeAudioForProject } from '$lib/services/segmentation/audio-normalize.svelte';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetClip, Clip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { AssetTrack } from '$lib/classes/timeline/tracks';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/globalState.svelte';
import { normalizeTimelineAudio } from '$lib/services/media/AudioNormalizationService';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';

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
	await normalizeTimelineAudio(globalState.currentProject!);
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
	await normalizeTimelineAudio(globalState.currentProject!);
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

	await normalizeTimelineAudio(globalState.currentProject!);

	expect(invoke).toHaveBeenCalledOnce();
	expect(clip.volumePercent).toBe(200);
});

it('isolates pending audio probes by project and drops stale metadata after replacement', async () => {
	const a = globalState.currentProject!;
	const b = a.clone() as Project;
	const other = b.content.assets[0];
	other.filePath = '/other.wav';
	let release!: (ms: number) => void;
	vi.mocked(invoke)
		.mockReturnValueOnce(
			new Promise<number>((resolve) => {
				release = resolve;
			})
		)
		.mockResolvedValueOnce(0);
	const waiting = normalizeAudioForProject(a);
	const same = normalizeAudioForProject(a);
	const stillValid = getProjectSession(b).history.checkpoint();
	await normalizeAudioForProject(b);
	expect(stillValid()).toBe(true);
	expect(other.metadata.audioRetimeNeeded).toBe(false);
	expect(invoke).toHaveBeenCalledTimes(2);
	a.content.assets[0].filePath = '/replacement.wav';
	release(600);
	await Promise.all([waiting, same]);
	expect(a.content.assets[0].metadata.audioRetimeNeeded).toBeUndefined();
	expect(invoke).toHaveBeenCalledTimes(2);
});

it('normalizes only the addressed audio track even when it is not first', async () => {
	const project = globalState.currentProject!;
	const audio = globalState.getAudioTrack;
	const overlay = new AssetTrack(TrackType.Audio);
	const clip = new AssetClip(0, 1000, project.content.assets[0].id);
	overlay.clips.push(clip);
	project.content.timeline.addTrack(overlay);
	vi.mocked(invoke).mockResolvedValueOnce([-26, -12]).mockResolvedValueOnce([-16, -3]);
	await normalizeTimelineAudio(globalState.currentProject!, audio.id);
	expect(clip.volumePercent).toBe(100);
	expect((audio.clips[0] as AssetClip).volumePercent).toBe(200);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect((audio.clips[0] as AssetClip).volumePercent).toBe(100);
});

it('normalizes all audible tracks together and leaves muted tracks alone', async () => {
	const project = globalState.currentProject!;
	const audio = globalState.getAudioTrack;
	const second = new AssetTrack(TrackType.Audio);
	const silent = new AssetTrack(TrackType.Audio);
	const occurrence = new AssetClip(0, 1000, project.content.assets[0].id);
	const muted = new AssetClip(0, 1000, project.content.assets[0].id);
	second.clips.push(occurrence);
	silent.clips.push(muted);
	silent.hidden = true;
	project.content.timeline.tracks.push(second, silent);

	vi.mocked(invoke)
		.mockResolvedValueOnce([-26, -12])
		.mockResolvedValueOnce([-16, -3])
		.mockResolvedValueOnce([-26, -12]);
	await expect(normalizeTimelineAudio(project)).resolves.toBe('normalized');

	expect(invoke).toHaveBeenCalledTimes(3);
	expect((audio.clips[0] as AssetClip).volumePercent).toBe(200);
	expect(occurrence.volumePercent).toBe(200);
	expect(muted.volumePercent).toBe(100);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(occurrence.volumePercent).toBe(100);
});

it('cancels the whole normalization before measurement when a target is locked', async () => {
	const project = globalState.currentProject!;
	const locked = new AssetTrack(TrackType.Audio);
	locked.clips.push(new AssetClip(0, 1000, project.content.assets[0].id));
	locked.locked = true;
	project.content.timeline.tracks.push(locked);

	await expect(normalizeTimelineAudio(project, locked.id)).resolves.toBe('cancelled');
	await expect(normalizeTimelineAudio(project)).resolves.toBe('cancelled');
	expect(invoke).not.toHaveBeenCalled();
	expect(getProjectSession(project).history.canUndo).toBe(false);
});

it('preserves animated volume ratios during normalization and undo', async () => {
	const clip = globalState.getAudioTrack.clips[0] as AssetClip;
	clip.volumePercent = 0;
	clip.curves.volumePercent = [
		{ time: 0, value: 0 },
		{ time: 200, value: 40 },
		{ time: 900, value: 80 }
	];
	vi.mocked(invoke).mockResolvedValueOnce([-26, -12]).mockResolvedValueOnce([-12, -2]);
	await normalizeTimelineAudio(globalState.currentProject!);
	expect(clip.curves.volumePercent.map((key) => key.value)).toEqual([0, 100, 200]);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(clip.curves.volumePercent.map((key) => key.value)).toEqual([0, 40, 80]);
});
