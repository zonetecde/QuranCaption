import { saveStyles } from './styleDocument';
import type { VideoStyle } from './VideoStyle.svelte';
import { exportImageClips } from '$lib/services/styles/imageClips';
import type { ProjectContent } from '../project/ProjectContent.svelte.js';
import { exportCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService.js';
import type { VideoStyleFileData } from './types.js';
import { getOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';

/** Sérialise les presets de styles sans leurs overrides propres aux clips. */
export class VideoStylePresetSerializer {
	/**
	 * Construit les données historiques d'un preset.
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
		return {
			videoStyle: saveStyles(videoStyle.styles, true),
			imageClips: projectContent ? exportImageClips(projectContent, includedExportClips) : [],
			overlayLayerOrder: projectContent
				? getOverlayLayerOrder(projectContent).filter(
						(id) =>
							!/^(custom|media):/.test(id) || includedExportClips.has(Number(id.split(':')[1]))
					)
				: undefined,
			customClips: projectContent ? exportCustomStyleClips(projectContent, includedExportClips) : []
		};
	}
}
