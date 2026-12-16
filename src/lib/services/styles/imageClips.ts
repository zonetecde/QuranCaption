import { AssetType, TrackType } from '$lib/classes/enums';
import { Asset } from '$lib/classes/media/Asset.svelte';
import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { SerializableBase } from '$lib/classes/serialization/SerializableBase';
import { legacyCurve } from '$lib/classes/styles/styleRuntime';
import type { DimensionValue } from '$lib/classes/styles/types';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetTrack } from '$lib/classes/timeline/tracks/AssetTrack.svelte';
import { clipParameters, validClipParameters, type ClipKey } from '$lib/core/clipParameters';
import { previewSize } from '$lib/render/previewSize';
import { getTimedOverlayRangesFromStyles } from './TimedOverlayRanges';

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
		.map((clip) => ({
			...SerializableBase.data(clip, new Set(['assetId', 'linkId', 'audioClipId'])),
			filePath: content.getAssetById(clip.assetId).filePath,
			trackId: content.timeline.tracks.find((track) => track.clips.includes(clip))?.id
		}));
}

/**
 * Convertit les positions logiques et les clés absolues en valeurs locales des pistes vidéo.
 * @param {ImageData} raw Image historique.
 * @param {[number, number]} size Dimensions logiques du projet.
 * @param {number} fade Durée de transition des anciennes clés en millisecondes.
 * @returns {ImageData[]} Une occurrence par intervalle visible.
 */
function legacyImages(
	raw: ImageData,
	[width, height]: [number, number],
	fade: number
): ImageData[] {
	const styles = (
		raw.category as { styles?: { id: string; value: unknown; keyframes?: ClipKey[] }[] }
	)?.styles;
	if (!Array.isArray(styles)) return [];
	const fields = new Map(styles.map((s) => [s.id, s]));
	const permanent = fields.get('always-show')?.value === true;
	const ranges = permanent
		? [{ startTime: 0, endTime: Infinity }]
		: getTimedOverlayRangesFromStyles(styles);
	if (!ranges.length && Number(raw.endTime) > Number(raw.startTime)) {
		ranges.push({ startTime: Number(raw.startTime), endTime: Number(raw.endTime) });
	}
	const above = fields.get('above-overlay');
	const keys = above?.keyframes ?? [];
	const clips: ImageData[] = [];
	let end = 0;
	for (const range of ranges) {
		let startTime = Math.max(end, range.startTime);
		end = Math.max(end, range.endTime);
		if (startTime >= end) continue;
		// Un changement de côté de l'overlay coupe le plan sans rompre ses courbes.
		const cuts = keys
			.filter((key) => key.time > startTime && key.time < end)
			.map((key) => key.time);
		for (const stop of [...cuts, end]) {
			const adjustments: AssetClip['adjustments'] = {
				naturalSize: true,
				aboveOverlay: Boolean(keys.findLast((key) => key.time <= startTime)?.value ?? above?.value)
			};
			const curves: AssetClip['curves'] = {};
			for (const [param, id, factor, fallback] of [
				['x', 'horizontal-position', 100 / width, 0],
				['y', 'vertical-position', 100 / height, 0],
				['zoomX', 'scale', 100, 1],
				['zoomY', 'scale', 100, 1],
				['opacity', 'opacity', 100, 1]
			] as const) {
				const style = fields.get(id);
				const value = Number(style?.value ?? fallback);
				const [, min, max] = clipParameters[param];
				/** @param {number} n Valeur d'origine. @returns {number} Pourcentage du média. */
				const convert = (n: number) => Math.min(max, Math.max(min, n * factor));
				adjustments[param] = convert(value);
				if (style?.keyframes?.length)
					curves[param] = legacyCurve(id, style.keyframes, value, fade).map((key) => ({
						time: key.time - startTime,
						value: convert(key.value)
					}));
			}
			clips.push({
				filePath: fields.get('filepath')?.value,
				startTime,
				endTime: stop === Infinity ? startTime : stop,
				loopUntilAudioEnd: stop === Infinity,
				adjustments,
				curves
			});
			startTime = stop;
		}
	}
	return clips;
}

/**
 * Importe les images historiques et celles des presets sur des pistes indépendantes.
 * @param {ProjectContent} content Projet cible.
 * @param {ImageData[]} images Images à importer.
 * @param {number} fade Ancienne durée du fondu entre clés en millisecondes.
 * @returns {Map<string,string[]>} Correspondance des identifiants de calques.
 */
export function importImageClips(
	content: ProjectContent,
	images: ImageData[],
	fade: number
): Map<string, string[]> {
	const ids = new Map<string, string[]>();
	if (!images.length) return ids;
	const dim = content.videoStyle.getStylesOfTarget('global').findStyle('video-dimension')
		?.value as DimensionValue;
	const size = previewSize(dim ?? { width: 1920, height: 1080 });
	const tracks = new Map<string, AssetTrack>();
	for (const raw of images) {
		const legacy = raw.type === 'Custom Image';
		const id = legacy ? `custom:${raw.id}` : `media:${raw.id}`;
		const trackId = legacy || raw.trackId == null ? id : `track:${raw.trackId}`;
		const layers: string[] = [];
		ids.set(id, layers);
		for (const item of legacy ? legacyImages(raw, size, fade) : [raw]) {
			const { filePath, startTime, endTime, adjustments, curves } = item;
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
			if (image.type === AssetType.Unknown && legacy) image.type = AssetType.Image;
			if (image.type !== AssetType.Image) continue;
			const asset =
				content.assets.find((a) => a.filePath === image.filePath && a.type === AssetType.Image) ??
				content.addAssetHeadless(image)!;
			const clip = new AssetClip(startTime, endTime, asset.id);
			clip.adjustments = JSON.parse(JSON.stringify(adjustments ?? {}));
			clip.curves = JSON.parse(JSON.stringify(curves ?? {}));
			clip.loopUntilAudioEnd = item.loopUntilAudioEnd === true;
			clip.animateImageZoom = item.animateImageZoom === true;
			if (typeof item.imageZoomEnd === 'number' && Number.isFinite(item.imageZoomEnd))
				clip.imageZoomEnd = item.imageZoomEnd;
			let track = tracks.get(trackId);
			if (!track) {
				track = new AssetTrack(TrackType.Video);
				track.hidden = raw.hidden === true;
				track.locked = raw.locked === true;
				content.timeline.addTrack(track);
				tracks.set(trackId, track);
			}
			track.clips.push(clip);
			layers.push(`media:${clip.id}`);
		}
	}
	return ids;
}
