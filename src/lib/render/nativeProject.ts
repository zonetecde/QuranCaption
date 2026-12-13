import {
	durationMs,
	frameRate,
	frameTime,
	sourceMs,
	timelineMsToSeconds,
	timelineSecondsToMs,
	toSeconds
} from '$lib/core/time';
import { AssetClip, AssetType, TrackType, type Project, type StylesData } from '$lib/classes';
import { VideoTrackTiming } from '$lib/core/VideoTrackTiming';

/**
 * Résout le même calendrier visuel pour les médias et les calques du projet.
 * @param {Project} project Révision à afficher.
 * @returns {Array<{clip:AssetClip,start:number,end:number}>} Plans en millisecondes.
 */
export function videoSchedule(project: Project) {
	const { timeline, videoStyle } = project.content;
	const styles = videoStyle.getStylesOfTarget('global');
	const transition = String(styles.findStyle('video-clip-transition')?.value ?? 'none');
	const fade = Math.max(0, Number(styles.findStyle('video-clip-transition-duration')?.value ?? 0));
	return timeline.tracks
		.filter((t) => t.type === TrackType.Video && !t.hidden)
		.reverse()
		.flatMap((lane, track) => {
			const clips = lane.clips.filter((clip): clip is AssetClip => clip instanceof AssetClip);
			const crossfade = VideoTrackTiming.shouldUseCrossfade(
				clips,
				TrackType.Video,
				transition,
				fade
			);
			const explicit = VideoTrackTiming.hasExplicitTiming(clips, TrackType.Video);
			return clips.map((clip, i) => {
				const offset = VideoTrackTiming.getCrossfadeOffsetBeforeClip(
					clips,
					i,
					crossfade,
					explicit,
					fade
				);
				return { clip, track, start: clip.startTime - offset, end: clip.endTime - offset };
			});
		});
}

/** Encode les réglages de composition d'un plan pour le shader.
 * @param {AssetClip} clip Plan vidéo.
 * @returns {object} Couleur de découpe et paramètres de composition.
 */
function nativeSettings(clip: AssetClip) {
	const front = clip.composition;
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

const mediaStyleIds = [
	'media-scale',
	'media-fill',
	'media-position-x',
	'media-position-y',
	'media-rotation'
] as const;

type MediaTransform = {
	start: number;
	values: [[number, number, number, number], [number, number, number, number]];
};

/**
 * Résout le cadrage d'un plan à chaque changement de style dans sa plage visible.
 * @param {StylesData} styles Collection globale, y compris les surcharges locales.
 * @param {readonly number[]} globalTimes Temps en millisecondes des images clés de base.
 * @param {AssetClip} clip Occurrence à composer.
 * @param {number} start Début du plan dans la timeline, en millisecondes.
 * @param {number} end Fin du plan dans la timeline, en millisecondes.
 * @returns {MediaTransform[]} États du shader, datés en secondes.
 */
function nativeTransforms(
	styles: StylesData,
	globalTimes: readonly number[],
	clip: AssetClip,
	start: number,
	end: number
): MediaTransform[] {
	const times = new Set([start]);
	for (const time of globalTimes) if (time > start && time < end) times.add(time);
	for (const id of mediaStyleIds)
		for (const time of styles.getKeyframeTimes(id, [clip.id]))
			if (time > start && time < end) times.add(time);

	const frames: MediaTransform[] = [];
	for (const time of [...times].sort((a, b) => a - b)) {
		const value = mediaStyleIds.map((id) => Number(styles.getEffectiveValue(id, clip.id, time, 0)));
		const [scale, fill, x, y, angle] = value;
		const rotation = (Math.max(-180, Math.min(180, angle)) * Math.PI) / 180;
		const values: MediaTransform['values'] = [
			[
				Math.max(100, Math.min(300, scale)) / 100,
				Number(fill > 0),
				Math.max(-100, Math.min(100, x)) / 200 + 0.5,
				Math.max(-100, Math.min(100, y)) / 200 + 0.5
			],
			[Math.cos(rotation), Math.sin(rotation), Number(rotation !== 0), 0]
		];
		const previous = frames.at(-1)?.values;
		if (!previous || values.some((row, i) => row.some((v, j) => v !== previous[i][j])))
			frames.push({ start: timelineMsToSeconds(time), values });
	}
	return frames;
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
	const transformTimes = [...new Set(mediaStyleIds.flatMap((id) => styles.getKeyframeTimes(id)))];
	/** Extrait les bornes, le flux et les paramètres de chaque occurrence.
	 * @param {AssetClip} clip Occurrence à décoder.
	 * @param {number} track Profondeur ou indice audio.
	 * @param {number} start Début visuel en millisecondes.
	 * @param {boolean} video Flux vidéo ou audio.
	 * @param {boolean} single Plan fixe unique de sa piste.
	 * @param {AssetClip} [next] Occurrence suivante de la même piste.
	 * @returns {object} Source native.
	 */
	function source(
		clip: AssetClip,
		track: number,
		start: number,
		video: boolean,
		single: boolean,
		next?: AssetClip
	) {
		const asset = content.getAssetById(clip.assetId);
		const image = asset.type === AssetType.Image;
		const end =
			start + (clip.endTime - clip.startTime) + (next?.startTime === clip.endTime + 1 ? 1 : 0);
		const full = clip.loopUntilAudioEnd || (video && image && single && clip.endTime === 0);
		const stop = full ? duration : timelineMsToSeconds(end);
		return {
			id: clip.id,
			track,
			path: asset.filePath,
			start: timelineMsToSeconds(start),
			end: stop,
			offset: toSeconds(sourceMs(clip.sourceStartTime ?? 0)),
			image,
			repeat: clip.loopUntilAudioEnd ?? false,
			volume: (clip.volumePercent ?? 100) / 100,
			zoom: image && clip.animateImageZoom ? clip.imageZoomEnd : 1,
			reload: asset.mediaReloadToken,
			settings: video ? nativeSettings(clip) : undefined,
			transforms: video
				? nativeTransforms(styles, transformTimes, clip, start, timelineSecondsToMs(stop))
				: undefined
		};
	}
	const videos = schedule.map(({ clip, track, start }, index) => {
		const next = schedule[index + 1]?.track === track ? schedule[index + 1].clip : undefined;
		return source(clip, track, start, true, !next && schedule[index - 1]?.track !== track, next);
	});
	const audios = content.timeline.tracks
		.filter((t) => t.type === TrackType.Audio && !t.hidden)
		.flatMap((lane, track) => {
			const clips = lane.clips.filter((clip): clip is AssetClip => clip instanceof AssetClip);
			return clips.map((clip, i) =>
				source(clip, track, clip.startTime, false, false, clips[i + 1])
			);
		});
	return {
		...rate,
		duration,
		playbackDuration: timelineMsToSeconds(content.timeline.getPlaybackDuration().ms),
		videos: videos.filter((c) => c.end > c.start),
		audios: audios.filter((c) => c.end > c.start).sort((a, b) => a.start - b.start),
		transition: styles.findStyle('video-clip-transition')?.value ?? 'none',
		transitionMs: Number(styles.findStyle('video-clip-transition-duration')?.value ?? 0),
		fade: styles.findStyle('video-and-audio-fade')?.value ?? {}
	};
}
