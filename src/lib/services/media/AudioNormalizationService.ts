import { invoke } from '@tauri-apps/api/core';
import type { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { TrackType } from '$lib/classes/enums';
import { getProjectSession } from '$lib/editor/session/projectSession';
import type { Project } from '$lib/classes/project/Project';

type Result = 'normalized' | 'empty' | 'cancelled';
const normalizing = new WeakSet<Project>();

/**
 * @param {AssetClip} clip Occurrence sonore à mesurer.
 * @returns {number} Gain de référence de la courbe, ou gain fixe du clip.
 */
function peakGain(clip: AssetClip): number {
	return (
		clip.curves?.volumePercent?.reduce((peak, key) => Math.max(peak, key.value), 0) ??
		clip.volumePercent
	);
}

/**
 * Aligne la sonie des clips audibles sur une cible commune sans modifier les fichiers source.
 * @param {Project} project Document cible.
 * @param {number} [trackId] Piste portant le clip sélectionné, sinon toutes les pistes audibles.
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
	const { timeline } = project.content;
	const tracks =
		trackId === undefined
			? timeline.tracks.filter((track) => track.type === TrackType.Audio && !track.hidden)
			: [timeline.getMediaTrack(TrackType.Audio, trackId)];
	const sources = tracks.map((track) => ({ track, clips: [...track.clips] }));
	if (
		sources.some(
			({ track, clips }) =>
				track.locked &&
				clips.some(
					(clip) => clip.type === 'Asset' && clip.duration > 0 && peakGain(clip as AssetClip) > 0
				)
		)
	)
		return 'cancelled';
	const inputs = sources
		.flatMap(({ clips }) => clips)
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
				volumePercent: peakGain(clip)
			};
		});
	if (!inputs.some(({ volumePercent }) => volumePercent > 0)) {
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
			sources.some(
				({ track, clips }) =>
					!timeline.tracks.includes(track) ||
					track.clips.length !== clips.length ||
					track.clips.some((clip, index) => clip !== clips[index])
			) ||
			inputs.some(
				({ clip, asset, sourcePath, reloadToken, startMs, durationMs, volumePercent }) =>
					project.content.getAssetById(clip.assetId) !== asset ||
					asset?.filePath !== sourcePath ||
					asset?.mediaReloadToken !== reloadToken ||
					(clip.sourceStartTime ?? 0) !== startMs ||
					clip.duration !== durationMs ||
					peakGain(clip) !== volumePercent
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
				const gain = Math.min(200, Number((100 * 10 ** ((target - loudness) / 20)).toFixed(2)));
				// Le maximum atteint la cible, les écarts entre les clés restent proportionnels.
				const peak = peakGain(clip);
				for (const key of clip.curves?.volumePercent ?? []) key.value = (key.value / peak) * gain;
				clip.volumePercent = gain;
			}
		});
		return 'normalized';
	} finally {
		normalizing.delete(project);
	}
}
