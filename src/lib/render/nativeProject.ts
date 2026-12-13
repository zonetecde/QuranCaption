import {
	durationMs,
	frameRate,
	frameTime,
	sourceMs,
	timelineMsToSeconds,
	toSeconds
} from '$lib/core/time';
import { AssetClip, AssetType, TrackType, type Project } from '$lib/classes';
import { clipValue, type ClipKey, type ClipParameter } from '$lib/core/clipParameters';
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

/**
 * Transmet les courbes en temps local, sans rééchantillonnage à chaque déplacement du curseur.
 * @param {AssetClip} clip Occurrence à composer.
 * @param {boolean} video Piste visuelle.
 * @param {boolean} image Image fixe.
 * @returns {object} Paramètres modifiables sans rouvrir le média.
 */
function appearance(clip: AssetClip, video: boolean, image: boolean) {
	const p = clip.adjustments;
	/** @param {ClipParameter} id Réglage demandé. @returns {number | ClipKey[]} Courbe ou constante. */
	function curve(id: ClipParameter) {
		return clip.curves[id] ?? clipValue(clip, id, 0);
	}
	return {
		fadeIn: p.fadeIn ?? 0,
		fadeOut: p.fadeOut ?? 0,
		volume: curve('volumePercent'),
		balance: curve('balance'),
		settings: video
			? {
					x: curve('x'),
					y: curve('y'),
					zoomX: curve('zoomX'),
					zoomY: curve('zoomY'),
					rotation: curve('rotation'),
					anchorX: curve('anchorX'),
					anchorY: curve('anchorY'),
					opacity: curve('opacity'),
					left: curve('left'),
					right: curve('right'),
					top: curve('top'),
					bottom: curve('bottom'),
					fill: !!p.fill,
					flipX: !!p.flipX,
					flipY: !!p.flipY,
					zoom: image && clip.animateImageZoom ? clip.imageZoomEnd : 1,
					chroma: !!p.chroma,
					color: [1, 3, 5].map((i) => parseInt((p.color ?? '#00ff00').slice(i, i + 2), 16) / 255),
					tolerance: curve('tolerance'),
					softness: curve('softness'),
					spill: curve('spill')
				}
			: undefined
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
			reload: asset.mediaReloadToken,
			appearance: appearance(clip, video, image)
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
		transitionMs: Number(styles.findStyle('video-clip-transition-duration')?.value ?? 0)
	};
}
