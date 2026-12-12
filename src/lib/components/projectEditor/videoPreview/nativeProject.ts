import { AssetClip, AssetType } from '$lib/classes';
import { globalState } from '$lib/runes/main.svelte';

/** Résout le réglage de la couche importée dans le projet sans muter les anciens fichiers.
 * @returns {object} Couleur de découpe et paramètres de composition.
 */
export function nativeSettings() {
	const front = globalState.currentProject!.content.foreground;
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
 * @returns {object} Clips ordonnés et durées en secondes.
 */
export function nativeMedia() {
	const content = globalState.currentProject!.content;
	const duration = Math.max(
		1 / 30,
		content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms / 1000
	);
	const styles = globalState.getVideoStyle.getStylesOfTarget('global');
	/** Extrait les bornes et le volume des clips V3.
	 * @param {readonly unknown[]} clips Éléments de piste. @param {boolean} video Utiliser les bornes visuelles des transitions.
	 * @returns {object[]} Descriptions de décodage.
	 */
	function sources(clips: readonly unknown[], video = false) {
		return clips
			.filter((clip): clip is AssetClip => clip instanceof AssetClip)
			.map((clip, index) => {
				const asset = content.getAssetById(clip.assetId);
				const image = asset.type === AssetType.Image;
				const start = video
					? globalState.getVideoTrack.getVisualClipStartTime(index)
					: clip.startTime;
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
					start: start / 1000,
					end: full ? duration : end / 1000,
					offset: (clip.sourceStartTime ?? 0) / 1000,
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
		duration,
		videos: sources(globalState.getVideoTrack.clips, true),
		audios: sources(globalState.getAudioTrack.clips),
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
