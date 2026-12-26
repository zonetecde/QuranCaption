import { cameraPreset } from '$lib/core/cameraMotion';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import type { Edition } from '../translations/Edition';
import type { ProjectKind } from '../project/Project';
import { saveStyles } from './styleDocument';
import type { VideoStyle } from './VideoStyle.svelte';
import { exportImageClips } from '$lib/services/styles/imageClips';
import type { ProjectContent } from '../project/ProjectContent.svelte.js';
import { exportCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService.js';
import { presetGroups, type VideoStyleFileData } from './types.js';
import { getOverlayLayerOrder, layerFlags } from '$lib/services/styles/OverlayLayerService';

/** @param {ProjectKind} kind Nature du document. @returns {VideoStyleFileData['product']} Catalogue exclusif. */
export function presetProduct(kind: ProjectKind) {
	return kind === 'speech' ? ('minbar-caption-v4' as const) : ('quran-caption-v4' as const);
}

/** @param {Edition} edition Piste du projet. @returns {VideoStyleFileData['translations'][number]} Métadonnées de correspondance sans contenu. */
export function editionInfo(edition: Edition) {
	return {
		name: edition.name,
		language: edition.languageCode || edition.language || '',
		label: edition.author || edition.title || edition.name,
		rtl: edition.direction === 'rtl'
	};
}

/** Sérialise les presets de styles sans leurs overrides propres aux clips. */
export class VideoStylePresetSerializer {
	/**
	 * Construit les données portables d'un preset.
	 * @param {VideoStyle} videoStyle Instance de styles à sérialiser.
	 * @param {Set<number>} includedExportClips Clips personnalisés à inclure.
	 * @param {ProjectContent | undefined} projectContent Contenu associé au preset.
	 * @returns {VideoStyleFileData} Données prêtes à être écrites en JSON.
	 */
	static serialize(
		videoStyle: VideoStyle,
		includedExportClips: Set<number>,
		projectContent?: ProjectContent
	): VideoStyleFileData {
		const imageClips = projectContent ? exportImageClips(projectContent, includedExportClips) : [];
		const customClips = projectContent
			? exportCustomStyleClips(projectContent, includedExportClips)
			: [];
		const duration = projectContent?.timeline.getLongestTrackDuration().ms ?? 0;
		for (const clip of [...customClips, ...imageClips]) {
			if (clip.endTime === 0 && clip.startTime === 0) clip.endTime = duration || 1000;
			clip.timing =
				clip.startTime === 0 &&
				(clip.endTime === 0 || Number(clip.endTime) >= duration || clip.loopUntilAudioEnd)
					? 'entire'
					: 'original';
		}
		const speech =
			projectContent?.timeline.tracks.some((t) => t instanceof SpeechTrack) ??
			videoStyle.styles.some((s) => s.target === 'arabic-quran');
		const tracks = new Set(imageClips.map((c) => 'track:' + c.trackId));
		return {
			key: crypto.randomUUID(),
			product: presetProduct(speech ? 'speech' : 'recitation'),
			duration,
			groups: presetGroups.filter(
				(g) =>
					g !== 'screen' || (projectContent && Object.keys(projectContent.screenEffects).length)
			),
			...(projectContent &&
			(projectContent.cameraMotion.length ||
				projectContent.environment.kind !== 'staticScene' ||
				projectContent.environment.mode === 2)
				? { camera: cameraPreset(projectContent) }
				: {}),
			screenEffects: projectContent
				? JSON.parse(JSON.stringify(projectContent.screenEffects))
				: undefined,
			resources: [],
			textVisibility: projectContent
				? Object.fromEntries(
						[
							'arabic',
							...projectContent.projectTranslation.addedTranslationEditions.map((e) => e.name)
						].map((id) => [id, !layerFlags(projectContent, id).hidden])
					)
				: undefined,
			translations:
				projectContent?.projectTranslation.addedTranslationEditions.map(editionInfo) ??
				videoStyle.styles.flatMap(({ target }) =>
					target === 'arabic' || target === 'global' || /-(quran|citation)$/.test(target)
						? []
						: [{ name: target, label: target, language: '', rtl: false }]
				),
			videoStyle: saveStyles(videoStyle.styles, true),
			imageClips,
			overlayLayerOrder: projectContent
				? getOverlayLayerOrder(projectContent).filter((id) =>
						id.startsWith('track:')
							? tracks.has(id)
							: !id.startsWith('custom:') || includedExportClips.has(Number(id.split(':')[1]))
					)
				: [],
			customClips
		};
	}
}
