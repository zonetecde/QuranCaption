import { invoke } from '@tauri-apps/api/core';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import type { AssetClip } from '$lib/classes/Clip.svelte';
import { TrackType } from '$lib/classes/enums';
import LL from '$lib/i18n/i18n-svelte';
import { globalState } from '$lib/runes/main.svelte';
import { getProjectSession } from '$lib/editor/projectSession';
import type { Project } from '$lib/classes/Project';

const normalizing = new WeakSet<Project>();

/**
 * Aligne la sonie des clips audibles sur une cible commune sans modifier les fichiers source.
 * @param {number} [trackId] Piste portant le clip sélectionné, sinon la piste audible.
 * @returns {Promise<void>} Fin de l'analyse et de l'application des gains.
 */
export async function normalizeTimelineAudio(trackId?: number): Promise<void> {
	const project = globalState.currentProject;
	if (!project || normalizing.has(project)) return;
	const { history } = getProjectSession(project);
	const current = history.checkpoint();
	const track = project.content.timeline.getMediaTrack(TrackType.Audio, trackId);
	const timelineClips = [...(track?.clips ?? [])];
	const inputs = timelineClips
		.filter((clip): clip is AssetClip => clip.type === 'Asset' && clip.duration > 0)
		.map((clip) => {
			const asset = project.content.getAssetById(clip.assetId);
			return {
				clip,
				asset,
				sourcePath: asset?.filePath,
				reloadToken: asset?.mediaReloadToken,
				startMs: clip.sourceStartTime ?? 0,
				durationMs: clip.duration,
				volumePercent: clip.volumePercent
			};
		});
	const tools = get(LL).tools;
	if (!track || !inputs.some(({ volumePercent }) => volumePercent > 0)) {
		toast.error(Reflect.get(tools, 'normalizeAudioNoClips')());
		return;
	}

	normalizing.add(project);
	const loadingToast = toast.loading(get(LL).common.loading());
	try {
		const measurements: { clip: AssetClip; loudness: number; peak: number }[] = [];
		for (const { clip, sourcePath, startMs, durationMs, volumePercent } of inputs) {
			if (globalState.currentProject !== project) return;
			if (volumePercent === 0) continue;
			if (!sourcePath) throw new Error(`Missing audio asset for clip ${clip.id}`);
			const result = await invoke<[number, number] | null>('measure_audio_loudness', {
				sourcePath,
				startMs,
				durationMs
			});
			if (result) measurements.push({ clip, loudness: result[0], peak: result[1] });
		}
		if (globalState.currentProject !== project) return;
		if (!measurements.length) {
			toast.error(Reflect.get(tools, 'normalizeAudioNoClips')());
			return;
		}
		if (
			!current() ||
			!project.content.timeline.tracks.includes(track) ||
			track.clips.length !== timelineClips.length ||
			track.clips.some((clip, index) => clip !== timelineClips[index]) ||
			inputs.some(
				({ clip, asset, sourcePath, reloadToken, startMs, durationMs, volumePercent }) =>
					project.content.getAssetById(clip.assetId) !== asset ||
					asset?.filePath !== sourcePath ||
					asset?.mediaReloadToken !== reloadToken ||
					(clip.sourceStartTime ?? 0) !== startMs ||
					clip.duration !== durationMs ||
					clip.volumePercent !== volumePercent
			)
		)
			throw new Error('Audio clips changed during normalization');

		// Abaisse la cible au besoin pour respecter 200 % et une crête vraie de -1 dBTP par clip.
		const target = measurements.reduce(
			(level, { loudness, peak }) =>
				Math.min(level, loudness + Math.min(20 * Math.log10(2), -1 - peak)),
			-16
		);
		history.track('normalize timeline audio', () => {
			for (const { clip, loudness } of measurements) {
				clip.volumePercent = Math.min(
					200,
					Number((100 * 10 ** ((target - loudness) / 20)).toFixed(2))
				);
			}
		});
		toast.success(Reflect.get(tools, 'normalizeAudioSuccess')());
	} catch (error) {
		console.error('Audio normalization failed:', error);
		toast.error(Reflect.get(tools, 'normalizeAudioFailed')());
	} finally {
		toast.dismiss(loadingToast);
		normalizing.delete(project);
	}
}
