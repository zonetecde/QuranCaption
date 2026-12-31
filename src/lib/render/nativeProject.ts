import { nativeParameter } from '$lib/core/keyframes';
import {
	durationMs,
	frameRate,
	frameTime,
	sourceMs,
	timelineMsToSeconds,
	toSeconds
} from '$lib/core/time';
import { WaveformService } from '$lib/services/media/WaveformService.svelte';
import { screenRanges } from '$lib/services/styles/TimedOverlayRanges';
import {
	recitationScreenId,
	screenCatalogue,
	type ScreenEffect,
	type ScreenControl
} from '$lib/core/screenEffects';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetType, TrackType } from '$lib/classes/enums';
import { type Project } from '$lib/classes/project/Project';
import { clipFades, clipValue, type ClipKey, type ClipParameter } from '$lib/core/clipParameters';
import type { Track } from '$lib/classes/timeline/tracks/Track.svelte';
import type { TrackTransition } from '$lib/core/transitions';
import { planTrackTransitions, sameTransitionCut } from '$lib/editor/timeline/transitionPlan';
import {
	getOverlayLayerOrder,
	getOverlayLayerZIndex
} from '$lib/services/styles/OverlayLayerService';

type PreviewTransition = { trackId: number; transition: TrackTransition };

/**
 * Résout le même calendrier visuel pour les médias et les calques du projet.
 * @param {Project} project Révision à afficher.
 * @returns {Array<{clip:AssetClip,start:number,end:number}>} Plans en millisecondes.
 */
export function videoSchedule(project: Project) {
	return project.content.timeline.tracks
		.filter((t) => t.type === TrackType.Video && !t.hidden)
		.reverse()
		.flatMap((lane, track) =>
			lane.clips
				.filter((clip): clip is AssetClip => clip instanceof AssetClip)
				.map((clip, index) => ({
					clip,
					track,
					trackId: lane.id,
					// Un écart de 1 ms au bord de la piste laisse toute la première image vide.
					start:
						index === 0 && clip.startTime <= 1 && clip.endTime > clip.startTime
							? 0
							: clip.startTime,
					end: clip.endTime
				}))
		);
}

/**
 * Resolves the cuts that the native scene can render with the current source media.
 * @param {Project} project Project owning the media.
 * @param {Track} track Track whose transitions are projected.
 * @param {PreviewTransition} [preview] Temporary appearance on the hovered cut.
 * @returns {Array} Valid transition geometry and settings.
 */
function projectedTransitions(project: Project, track: Track, preview?: PreviewTransition) {
	const entries =
		preview?.trackId === track.id
			? [
					...track.transitions.filter((item) => !sameTransitionCut(item, preview.transition)),
					preview.transition
				]
			: track.transitions;
	return planTrackTransitions(project, track, entries).map(
		({ transition, cutTime, start, end }) => {
			const { outgoingId, incomingId, effect, curve, settings } = transition;
			return {
				outgoingId,
				incomingId,
				effect,
				curve,
				settings,
				cutTime,
				startMs: start,
				endMs: end
			};
		}
	);
}

/**
 * Transmet les courbes en temps local, sans rééchantillonnage à chaque déplacement du curseur.
 * @param {AssetClip} clip Occurrence à composer.
 * @param {boolean} video Piste visuelle.
 * @param {boolean} image Image fixe.
 * @param {object} [layer] Profondeur de la piste par rapport au filtre.
 * @returns {object} Paramètres modifiables sans rouvrir le média.
 */
function appearance(
	clip: AssetClip,
	video: boolean,
	image: boolean,
	layer?: { z: number; trackId: number }
) {
	const p = clip.adjustments;
	/** @param {ClipParameter} id Réglage demandé. @returns {number | ClipKey[]} Courbe ou constante. */
	function curve(id: ClipParameter): number | ClipKey[] {
		return clip.curves[id] ?? clipValue(clip, id, 0);
	}
	return {
		...clipFades(p),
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
					blur: curve('blur'),
					exposure: curve('exposure'),
					contrast: curve('contrast'),
					shadows: curve('shadows'),
					highlights: curve('highlights'),
					saturation: curve('saturation'),
					temperature: curve('temperature'),
					tint: curve('tint'),
					hue: curve('hue'),
					left: curve('left'),
					right: curve('right'),
					top: curve('top'),
					bottom: curve('bottom'),
					fill: !!p.fill,
					naturalSize: image && p.naturalSize,
					...layer,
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
 * @param {PreviewTransition} [preview] Temporary transition used for hover preview.
 * @param {ScreenEffect|ScreenEffect[]|string} [audition] Effet, preset ou identifiant du calque à animer sur place.
 * @param {ScreenEffect} [motionScreen] Ambiance temporaire du preset de sous-titres.
 * @param {number} [exportEndMs] Fin demandée pour les effets d’écran permanents.
 * @returns {object} Clips ordonnés et durées en secondes.
 */
export function nativeMedia(
	project: Project,
	fps = 30,
	preview?: PreviewTransition,
	audition?: ScreenEffect | ScreenEffect[] | string,
	motionScreen?: ScreenEffect,
	exportEndMs = 0
) {
	const content = project.content;
	const rate = frameRate(fps);
	const duration = Math.max(
		toSeconds(frameTime(1, rate)),
		toSeconds(durationMs(content.timeline.getLongestTrackDuration().ms))
	);
	const schedule = videoSchedule(project);
	const order = getOverlayLayerOrder(content);
	const depths = content.timeline.tracks
		.filter((t) => t.type === TrackType.Video && !t.hidden)
		.reverse()
		.map((t) => ({ z: getOverlayLayerZIndex('track:' + t.id, order), trackId: t.id }));
	const videoCuts = content.timeline.tracks
		.filter((lane) => lane.type === TrackType.Video && !lane.hidden)
		.flatMap((lane) => projectedTransitions(project, lane, preview));
	const videoStarts = new Map(videoCuts.map(({ incomingId, cutTime }) => [incomingId, cutTime]));
	const videoEnds = new Map(videoCuts.map(({ outgoingId, cutTime }) => [outgoingId, cutTime]));
	const transitions = videoCuts.map(
		({ cutTime: _cutTime, settings: { color, ...settings }, ...transition }) => ({
			...transition,
			settings: {
				...settings,
				...(color && {
					color: [1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16) / 255)
				})
			}
		})
	);
	/** Extrait les bornes, le flux et les paramètres de chaque occurrence.
	 * @param {AssetClip} clip Occurrence à décoder.
	 * @param {number} track Profondeur ou indice audio.
	 * @param {number} start Début visuel en millisecondes.
	 * @param {boolean} video Flux vidéo ou audio.
	 * @param {boolean} single Plan fixe unique de sa piste.
	 * @param {AssetClip} [next] Occurrence suivante de la même piste.
	 * @param {number} [cutTime] Normalized outgoing transition boundary in milliseconds.
	 * @returns {object} Source native.
	 */
	function source(
		clip: AssetClip,
		track: number,
		start: number,
		video: boolean,
		single: boolean,
		next?: AssetClip,
		cutTime?: number
	) {
		const asset = content.getAssetById(clip.assetId);
		const image = asset.type === AssetType.Image;
		const end = cutTime ?? clip.endTime + (next?.startTime === clip.endTime + 1 ? 1 : 0);
		const full = video && image && single && clip.endTime === 0;
		const stop = full ? duration : timelineMsToSeconds(end);
		return {
			id: clip.id,
			track,
			path: asset.filePath,
			start: timelineMsToSeconds(start),
			end: stop,
			offset: toSeconds(sourceMs(clip.sourceStartTime ?? 0)),
			image,
			repeat: clip.loopToClipEnd ?? false,
			reload: asset.mediaReloadToken,
			appearance: appearance(clip, video, image, video ? depths[track] : undefined)
		};
	}
	const videos = schedule.map(({ clip, track, start }, index) => {
		const next = schedule[index + 1]?.track === track ? schedule[index + 1].clip : undefined;
		const video = source(
			clip,
			track,
			start,
			true,
			!next && schedule[index - 1]?.track !== track,
			next,
			videoEnds.get(clip.id)
		);
		const head = videoStarts.get(clip.id);
		if (head === undefined || head >= start) return video;
		return {
			...video,
			start: timelineMsToSeconds(head),
			offset: toSeconds(sourceMs(clip.sourceStartTime + (head - start))),
			editStart: video.start,
			editEnd: timelineMsToSeconds(clip.endTime)
		};
	});
	const audios = content.timeline.tracks
		.filter((t) => t.type === TrackType.Audio && !t.hidden)
		.flatMap((lane, track) => {
			const clips = lane.clips.filter((clip): clip is AssetClip => clip instanceof AssetClip);
			const crossfades = projectedTransitions(project, lane, preview);
			const audioEnds = new Map(crossfades.map(({ outgoingId, cutTime }) => [outgoingId, cutTime]));
			const byClip = new Map<number, typeof crossfades>();
			for (const item of crossfades) {
				for (const id of [item.outgoingId, item.incomingId]) {
					const group = byClip.get(id) ?? [];
					group.push(item);
					byClip.set(id, group);
				}
			}
			return clips.map((clip, i) => {
				const audio = source(
					clip,
					track,
					clip.startTime,
					false,
					false,
					clips[i + 1],
					audioEnds.get(clip.id)
				);
				const audioTransitions = (byClip.get(clip.id) ?? []).map(
					({ incomingId, effect, curve, startMs, endMs }) => ({
						startMs,
						endMs,
						effect,
						curve,
						incoming: clip.id === incomingId
					})
				);
				if (!audioTransitions.length) return audio;
				const start = Math.min(
					audio.start,
					...audioTransitions.map(({ startMs }) => startMs / 1000)
				);
				const end = Math.max(audio.end, ...audioTransitions.map(({ endMs }) => endMs / 1000));
				return {
					...audio,
					start,
					end,
					offset: Math.max(0, audio.offset + start - audio.start),
					editStart: audio.start,
					editEnd: timelineMsToSeconds(clip.endTime),
					audioTransitions
				};
			});
		});
	let previewZ = order.length;
	let stack: (string | ScreenEffect)[] = order;
	if (motionScreen) {
		stack = order.includes(recitationScreenId)
			? order.map((id) => (id === recitationScreenId ? motionScreen : id))
			: [...order, motionScreen];
	} else if (Array.isArray(audition)) {
		stack = [
			...order.filter((id) => content.screenEffects[id] && content.layerFlags[id]?.locked),
			...audition
		];
	} else if (audition && typeof audition !== 'string') stack = [...order, audition];
	const clips = audios.filter((c) => c.end > c.start).sort((a, b) => a.start - b.start);
	const wave = content.videoStyle?.getStylesOfTarget('global').findStyle('audio-visualizer-enable');
	return {
		visualizer:
			(wave?.value || wave?.keyframes.length) && !content.layerFlags['audio-visualizer']?.hidden
				? { clips, peaks: {} as Record<string, string> }
				: undefined,
		screen: stack.flatMap((entry) => {
			const preview = typeof entry !== 'string';
			const fx = preview ? entry : content.screenEffects[entry];
			if (!fx || (!preview && entry !== audition && content.layerFlags[entry]?.hidden)) return [];
			const def = screenCatalogue[fx.kind];
			const knobs = Array<ReturnType<typeof nativeParameter>>(8).fill(0);
			Object.keys(def.controls).forEach(
				(key, i) => (knobs[i] = nativeParameter(fx, key, fx.controls[key as ScreenControl]!, 100))
			);
			const auditioning = preview || entry === audition;
			const limit = Math.max(duration * 1000, exportEndMs);
			const ranges = auditioning
				? [{ startTime: 0, endTime: limit }]
				: screenRanges(fx, limit, true).filter((range) => range.startTime < limit);
			const z =
				entry === motionScreen && order.includes(recitationScreenId)
					? getOverlayLayerZIndex(recitationScreenId, order)
					: preview
						? previewZ++
						: getOverlayLayerZIndex(entry, order);
			return ranges.map(({ startTime, endTime }) => ({
				z,
				code: def.code,
				start: startTime,
				end: Math.min(limit, endTime),
				...clipFades(fx, Math.min(limit, endTime) - startTime),
				speed: nativeParameter(fx, 'speed', fx.speed, 100),
				seed: fx.seed,
				opacity: nativeParameter(fx, 'opacity', fx.opacity, 100),
				intensity: nativeParameter(fx, 'intensity', fx.intensity, 100),
				tint: [1, 3, 5].map((i) => parseInt((fx.tint || '#ffffff').slice(i, i + 2), 16) / 255),
				protection: fx.protect ? nativeParameter(fx, 'strength', fx.strength, 100) : 0,
				margin: nativeParameter(fx, 'margin', fx.margin),
				blend: fx.blend,
				knobs,
				preview: auditioning
			}));
		}),
		...rate,
		duration,
		playbackDuration: timelineMsToSeconds(content.timeline.getPlaybackDuration().ms),
		videos: videos.filter((c) => c.end > c.start),
		audios: clips,
		transitions
	};
}

/** Transmet les pics de la timeline une seule fois par source, uniquement au chargement.
 * @param {ReturnType<typeof nativeMedia>} media Scène destinée au lecteur ou à l’export.
 * @returns {Promise<void>} Pics sur un octet à 100 Hz, indépendants du volume du lecteur. */
export async function resolveVisualizer(media: ReturnType<typeof nativeMedia>): Promise<void> {
	const wave = media.visualizer;
	if (!wave) return;
	for (const { path } of wave.clips) {
		if (Object.hasOwn(wave.peaks, path)) continue;
		const peaks = await WaveformService.getPeaks(path).catch(() => []);
		const levels = Uint8ClampedArray.from(peaks, (value) => value * 255);
		let bytes = '';
		for (let i = 0; i < levels.length; i += 8192)
			bytes += String.fromCharCode(...levels.subarray(i, i + 8192));
		wave.peaks[path] = btoa(bytes);
	}
}
