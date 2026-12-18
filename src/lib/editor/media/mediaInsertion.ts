import { overlaps } from '$lib/core/tracks';
import type { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetType, TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
import { Utilities } from '$lib/core/Utilities';
import {
	AssetTrack,
	DEFAULT_IMAGE_CLIP_DURATION_MS,
	timelineStreams
} from '$lib/classes/timeline/tracks/AssetTrack.svelte';
import { getProjectSession, projectChanged } from '../session/projectSession';

export type MediaItem = { asset: Asset; asVideo: boolean; asAudio: boolean };
type Size = { width: number; height: number };

/**
 * Résout les pistes du document et vérifie chaque intervalle avant la transaction.
 * @param {Project} project Document cible.
 * @param {MediaItem[]} input Flux choisis.
 * @param {number} [time] Position au curseur, sinon ajout à la fin.
 * @returns {object} Cibles préparées ou cause du refus.
 */
export function planMediaInsertion(project: Project, input: MediaItem[], time?: number) {
	const items = input
		.map((item) => ({ ...item, asAudio: item.asAudio && item.asset.hasTimelineAudio() }))
		.filter((item) => item.asVideo || item.asAudio);
	if (items.some(({ asset }) => !project.content.assets.includes(asset)))
		return { error: 'detached' } as const;
	const { timeline } = project.content;
	const firstVideo = items.find((item) => item.asVideo)?.asset;
	const video = firstVideo ? timeline.getMediaTrack(TrackType.Video) : undefined;
	const audio = items.some((item) => item.asAudio)
		? timeline.getMediaTrack(TrackType.Audio)
		: undefined;
	if (!items.length) return { error: 'empty' } as const;
	if (time !== undefined && (!Number.isFinite(time) || time < 0 || items.length !== 1))
		return { error: 'occupied' } as const;
	let newVideo = false;
	let newAudio = false;
	for (const track of [video, audio]) {
		if (!track) continue;
		const reason = track === video ? 'errorVideoTrack' : 'errorAudioTrack';
		if (track.locked) return { error: 'locked', reason } as const;
		const looped = track.clips.some((clip) => clip instanceof AssetClip && clip.loopUntilAudioEnd);
		if (looped && time === undefined) return { error: 'looped', reason } as const;
		if (time !== undefined) {
			const { asset } = items[0];
			const stream = timelineStreams(asset).find(
				(s) => s.type === (track === video ? 'video' : 'audio')
			);
			const start = time + (stream?.startMs ?? 0);
			const duration =
				stream?.durationMs ??
				(asset.type === AssetType.Image ? DEFAULT_IMAGE_CLIP_DURATION_MS : asset.duration.ms);
			const span = { startTime: start, endTime: start + duration };
			if (
				looped ||
				track.clips.some((clip) => (track === video && clip.endTime === 0) || overlaps(span, clip))
			) {
				if (track === video) newVideo = true;
				else newAudio = true;
			}
		}
	}
	return { items, video, audio, firstVideo, newVideo, newAudio } as const;
}

/**
 * Applique la sélection en une commande, y compris les dimensions acceptées.
 * @param {Project} project Document propriétaire de l'historique.
 * @param {MediaItem[]} input Flux choisis.
 * @param {object} options Décisions déjà prises par l'appelant.
 * @returns {object[] | null} Flux réellement ajoutés ou refus après revalidation.
 */
export function insertMedia(
	project: Project,
	input: MediaItem[],
	options: { time?: number; background?: boolean; dimensions?: Size } = {}
) {
	const { time, background = true, dimensions } = options;
	const plan = planMediaInsertion(project, input, time);
	if ('error' in plan) return null;
	const video = plan.newVideo ? new AssetTrack(TrackType.Video) : plan.video;
	const audio = plan.newAudio ? new AssetTrack(TrackType.Audio) : plan.audio;
	const inserted: { track: AssetTrack; clip: AssetClip }[] = [];
	getProjectSession(project).history.track(
		time === undefined ? 'append media' : 'add asset at cursor',
		() => {
			// La piste et ses clips appartiennent à la même commande annulable.
			const tracks = project.content.timeline.tracks;
			if (video && !tracks.includes(video))
				tracks.splice(
					tracks.findIndex((t) => t.type === TrackType.Video),
					0,
					video
				);
			if (audio && !tracks.includes(audio)) tracks.push(audio);
			for (const item of plan.items) {
				if (item.asset.type === AssetType.Image && item.asVideo && time === undefined) {
					if (video!.addAsset(item.asset, background))
						inserted.push({ track: video!, clip: video!.clips.at(-1) as AssetClip });
					continue;
				}
				inserted.push(
					...insertStreams(
						item.asset,
						item.asVideo ? video : undefined,
						item.asAudio ? audio : undefined,
						time,
						background
					)
				);
			}
			if (dimensions && dimensions.width > 0 && dimensions.height > 0) {
				const style = project.content.videoStyle
					.getStylesOfTarget('global')
					.findStyle('video-dimension');
				if (style) style.value = { width: dimensions.width, height: dimensions.height };
			}
		}
	);

	projectChanged(project, 'clips');
	return inserted;
}

/** Ajoute les flux du menu et des lots dans la transaction de l'appelant.
 * @param {Asset} asset Média à placer.
 * @param {AssetTrack} [video] Destination vidéo.
 * @param {AssetTrack} [audio] Destination audio.
 * @param {number} [time] Position commune ou fin de la séquence.
 * @param {boolean} [background] Étendre l'image au projet.
 * @returns {object[]} Pistes et clips créés pour ce média. */
function insertStreams(
	asset: Asset,
	video?: AssetTrack,
	audio?: AssetTrack,
	time?: number,
	background = true
) {
	const tracks = [video, audio].filter((track): track is AssetTrack => !!track);
	const streams = timelineStreams(asset);
	const link = video && audio ? Utilities.randomId() : null;
	const added = tracks.map((track) => {
		if (track.locked || track.addAssetHeadless(asset, background) !== 'added') {
			const key = track.type === TrackType.Video ? 'errorVideoTrack' : 'errorAudioTrack';
			throw new Error(key);
		}
		return { track, clip: track.clips.at(-1) as AssetClip };
	});
	const origin = time ?? Math.max(0, ...added.map(({ clip }) => clip.startTime));
	for (const { track, clip } of added) {
		const stream = streams.find((s) => s.type === (track === video ? 'video' : 'audio'));
		clip.startTime = origin + (stream?.startMs ?? 0);
		clip.sourceStartTime = stream?.sourceStartMs ?? stream?.startMs ?? 0;
		if (time !== undefined || asset.type !== AssetType.Image)
			clip.duration = stream?.durationMs ?? asset.duration.ms;
		clip.endTime = clip.startTime + clip.duration;
		clip.linkId = link;
		clip.streamPair = link !== null;
		if (time !== undefined) track.clips.sort((a, b) => a.startTime - b.startTime);
	}
	return added;
}
