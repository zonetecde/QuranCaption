import { AssetType, TrackType } from '$lib/classes/enums';
import { Asset } from '$lib/classes/media/Asset.svelte';
import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetTrack } from '$lib/classes/timeline/tracks/AssetTrack.svelte';
import { validClipParameters } from '$lib/core/clipParameters';

type ImageData = Record<string, unknown>;

/**
 * @param {ProjectContent} content Projet propriétaire.
 * @returns {AssetClip[]} Images des pistes vidéo, du fond au premier plan.
 */
export function getImageClips(content: ProjectContent): AssetClip[] {
	const ids = new Set(
		content.assets.filter((asset) => asset.type === AssetType.Image).map((asset) => asset.id)
	);
	return content.timeline.tracks
		.filter((track) => track.type === TrackType.Video)
		.reverse()
		.flatMap((track) =>
			track.clips.filter(
				(clip): clip is AssetClip => clip instanceof AssetClip && ids.has(clip.assetId)
			)
		);
}

/**
 * @param {ProjectContent} content Projet source.
 * @param {Set<number>} included Identifiants cochés pour le preset.
 * @returns {ImageData[]} Images indépendantes des références internes du projet.
 */
export function exportImageClips(content: ProjectContent, included: Set<number>): ImageData[] {
	return getImageClips(content)
		.filter((clip) => included.has(clip.id))
		.map((clip) => {
			const track = content.timeline.tracks.find((t) => t.clips.includes(clip))!;
			return {
				id: clip.id,
				startTime: clip.startTime,
				endTime: clip.endTime,
				adjustments: clip.adjustments,
				curves: clip.curves,
				animateImageZoom: clip.animateImageZoom,
				imageZoomEnd: clip.imageZoomEnd,
				loopUntilAudioEnd: clip.loopUntilAudioEnd,
				filePath: content.getAssetById(clip.assetId).filePath,
				trackId: track.id,
				hidden: track.hidden,
				locked: track.locked,
				name: track.name
			};
		});
}

/** @param {ProjectContent} content Projet cible. @param {ImageData[]} images Images du preset.
 * @returns {Map<string,string[]>} Correspondance des calques. */
export function importImageClips(
	content: ProjectContent,
	images: ImageData[]
): Map<string, string[]> {
	const ids = new Map<string, string[]>();
	if (!images.length) return ids;
	const tracks = new Map<string, AssetTrack[]>();
	for (const raw of images) {
		const trackId = 'track:' + raw.trackId;
		const { filePath, startTime, endTime, adjustments, curves } = raw;
		if (
			typeof filePath !== 'string' ||
			!filePath.trim() ||
			typeof startTime !== 'number' ||
			typeof endTime !== 'number' ||
			!Number.isFinite(startTime) ||
			!Number.isFinite(endTime) ||
			startTime < 0 ||
			endTime < startTime ||
			!validClipParameters(adjustments, curves)
		)
			continue;
		const image = new Asset(filePath);
		if (image.type !== AssetType.Image) continue;
		const asset =
			content.assets.find((a) => a.filePath === image.filePath && a.type === AssetType.Image) ??
			content.addAssetHeadless(image)!;
		const clip = new AssetClip(startTime, endTime, asset.id);
		if (typeof raw.presetOrigin === 'string') clip.presetOrigin = raw.presetOrigin;
		clip.adjustments = JSON.parse(JSON.stringify(adjustments ?? {}));
		clip.curves = JSON.parse(JSON.stringify(curves ?? {}));
		clip.loopUntilAudioEnd = raw.loopUntilAudioEnd === true;
		clip.animateImageZoom = raw.animateImageZoom === true;
		if (typeof raw.imageZoomEnd === 'number' && Number.isFinite(raw.imageZoomEnd))
			clip.imageZoomEnd = raw.imageZoomEnd;
		const lanes = tracks.get(trackId) ?? [];
		let track = lanes.find(
			(t) => !t.clips.some((c) => startTime < c.endTime && endTime > c.startTime)
		);
		if (!track) {
			track = new AssetTrack(TrackType.Video);
			if (typeof raw.name === 'string') track.name = raw.name;
			track.hidden = raw.hidden === true;
			track.locked = raw.locked === true;
			content.timeline.addTrack(track);
			lanes.push(track);
			tracks.set(trackId, lanes);
		}
		track.clips.push(clip);
		track.clips.sort((a, b) => a.startTime - b.startTime);
		ids.set(
			trackId,
			lanes.map((t) => 'track:' + t.id)
		);
	}
	return ids;
}
