import { invoke } from '@tauri-apps/api/core';
import type { AssetClip } from '$lib/classes/Clip.svelte';
import { TrackType } from '$lib/classes/enums';
import { getProjectSession } from '$lib/editor/projectSession';
import type { Project } from '$lib/classes/Project';

type Result = 'normalized' | 'empty' | 'cancelled';
const normalizing = new WeakSet<Project>();

/**
 * Aligne la sonie des clips audibles sur une cible commune sans modifier les fichiers source.
 * @param {Project} project Document cible.
 * @param {number} [trackId] Piste portant le clip sélectionné, sinon la piste audible.
 * @param {AbortSignal} [signal] Annulation à la fermeture de la vue appelante.
 * @returns {Promise<Result>} Résultat de la normalisation.
 */
export async function normalizeTimelineAudio(
	project: Project,
	trackId?: number,
	signal?: AbortSignal
): Promise<Result> {
	if (signal?.aborted || normalizing.has(project)) return 'cancelled';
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
	if (!track || !inputs.some(({ volumePercent }) => volumePercent > 0)) {
		return 'empty';
	}

	normalizing.add(project);
	try {
		const measurements: { clip: AssetClip; loudness: number; peak: number }[] = [];
		for (const { clip, sourcePath, startMs, durationMs, volumePercent } of inputs) {
			if (signal?.aborted) return 'cancelled';
			if (volumePercent === 0) continue;
			if (!sourcePath) throw new Error(`Missing audio asset for clip ${clip.id}`);
			const result = await invoke<[number, number] | null>('measure_audio_loudness', {
				sourcePath,
				startMs,
				durationMs
			});
			if (result) measurements.push({ clip, loudness: result[0], peak: result[1] });
		}
		if (signal?.aborted) return 'cancelled';
		if (!measurements.length) {
			return 'empty';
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
		return 'normalized';
	} finally {
		normalizing.delete(project);
	}
}
