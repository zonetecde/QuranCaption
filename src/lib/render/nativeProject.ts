import {
	durationMs,
	frameRate,
	frameTime,
	sourceMs,
	timelineMsToSeconds,
	toSeconds
} from '$lib/core/time';
import { AssetClip, AssetType, TrackType, type Project } from '$lib/classes';
import { VideoTrackTiming } from '$lib/core/VideoTrackTiming';
import { assertRenderableTracks, renderTrack } from '$lib/core/tracks';

/**
 * Résout le même calendrier visuel pour les médias et les calques du projet.
 * @param {Project} project Révision à afficher.
 * @returns {Array<{clip:AssetClip,start:number,end:number}>} Plans en millisecondes.
 */
export function videoSchedule(project: Project) {
	const { timeline, videoStyle } = project.content;
	assertRenderableTracks(timeline.tracks);
	const clips = renderTrack(timeline.tracks, TrackType.Video).clips.filter(
		(clip): clip is AssetClip => clip instanceof AssetClip
	);
	const styles = videoStyle.getStylesOfTarget('global');
	const transition = String(styles.findStyle('video-clip-transition')?.value ?? 'none');
	const fade = Math.max(0, Number(styles.findStyle('video-clip-transition-duration')?.value ?? 0));
	const crossfade = VideoTrackTiming.shouldUseCrossfade(clips, TrackType.Video, transition, fade);
	const explicit = VideoTrackTiming.hasExplicitTiming(clips, TrackType.Video);
	return clips.map((clip, i) => {
		const offset = VideoTrackTiming.getCrossfadeOffsetBeforeClip(
			clips,
			i,
			crossfade,
			explicit,
			fade
		);
		return { clip, start: clip.startTime - offset, end: clip.endTime - offset };
	});
}

/** Résout le réglage de la couche importée dans le projet sans muter les anciens fichiers.
 * @param {Project} project Révision à afficher.
 * @returns {object} Couleur de découpe et paramètres de composition.
 */
export function nativeSettings(project: Project) {
	const front = project.content.foreground;
	const rgb = [1, 3, 5].map((i) => parseInt((front?.color ?? '#00ff00').slice(i, i + 2), 16) / 255);
	const [tolerance, softness, spill, opacity, scale, x, y] = front?.values ?? [0, 0, 0, 1, 1, 0, 0];
	return {
		enabled: front?.enabled ?? false,
		values: [
			[...rgb, tolerance],
			[softness, spill, opacity, scale],
			[x, y, 0, 0]
		]
	};
}

/** Décrit les médias dans le repère absolu de la timeline. Les chemins restent locaux.
 * @param {Project} project Révision à afficher.
 * @param {number} fps Cadence demandée pour la scène.
 * @returns {object} Clips ordonnés et durées en secondes.
 */
export function nativeMedia(project: Project, fps = 30) {
	const content = project.content;
	const rate = frameRate(fps);
	const duration = Math.max(
		toSeconds(frameTime(1, rate)),
		toSeconds(durationMs(content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms))
	);
	const styles = content.videoStyle.getStylesOfTarget('global');
	const schedule = videoSchedule(project);
	/** Extrait les bornes et le volume des clips.
	 * @param {readonly unknown[]} clips Éléments de piste. @param {boolean} video Utiliser les bornes visuelles des transitions.
	 * @returns {object[]} Descriptions de décodage.
	 */
	function sources(clips: readonly unknown[], video = false) {
		return clips
			.filter((clip): clip is AssetClip => clip instanceof AssetClip)
			.map((clip, index) => {
				const asset = content.getAssetById(clip.assetId);
				const image = asset.type === AssetType.Image;
				const start = video ? schedule[index].start : clip.startTime;
				// En V3 deux clips contigus sont souvent séparés d’une milliseconde.
				const next = clips[index + 1];
				const end =
					start +
					(clip.endTime - clip.startTime) +
					(next instanceof AssetClip && next.startTime === clip.endTime + 1 ? 1 : 0);
				const full =
					clip.loopUntilAudioEnd || (video && image && clips.length === 1 && clip.endTime === 0);
				return {
					path: asset.filePath,
					start: timelineMsToSeconds(start),
					end: full ? duration : timelineMsToSeconds(end),
					offset: toSeconds(sourceMs(clip.sourceStartTime ?? 0)),
					image,
					repeat: clip.loopUntilAudioEnd ?? false,
					volume: (clip.volumePercent ?? 100) / 100,
					zoom: image && clip.animateImageZoom ? clip.imageZoomEnd : 1,
					reload: asset.mediaReloadToken
				};
			})
			.filter((c) => c.end > c.start)
			.sort((a, b) => a.start - b.start);
	}
	const front = content.assets.find((asset) => asset.id === content.foreground?.assetId);
	return {
		...rate,
		duration,
		playbackDuration: timelineMsToSeconds(content.timeline.getPlaybackDuration().ms),
		videos: sources(
			schedule.map(({ clip }) => clip),
			true
		),
		audios: sources(renderTrack(content.timeline.tracks, TrackType.Audio).clips),
		front: front
			? {
					path: front.filePath,
					start: 0,
					end: duration,
					offset: 0,
					image: front.type === AssetType.Image,
					repeat: true,
					volume: 0,
					zoom: 1
				}
			: null,
		transition: styles.findStyle('video-clip-transition')?.value ?? 'none',
		transitionMs: Number(styles.findStyle('video-clip-transition-duration')?.value ?? 0),
		fade: styles.findStyle('video-and-audio-fade')?.value ?? {}
	};
}
