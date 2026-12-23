import { editorSignal, projectOf } from '$lib/editor/session/projectSession';
import ModalManager from '$lib/components/modals/ModalManager';
import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import type { Asset } from '$lib/classes/media/Asset.svelte';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';

/**
 * @param {ProjectContent} content Document visé par l'import interactif.
 * @param {Parameters<ProjectContent['addAsset']>} input Fichier et informations de provenance.
 * @returns {Asset | undefined} Ressource ajoutée ou format refusé.
 */
export function importAsset(
	content: ProjectContent,
	...input: Parameters<ProjectContent['addAsset']>
): Asset | undefined {
	const asset = content.addAsset(...input);
	if (asset) {
		AnalyticsService.trackMediaImported(asset.sourceType, asset.type);
		const owner = projectOf(content);
		const signal = owner && editorSignal(owner);
		if (signal && asset.metadata.suppressUiEffects !== true)
			void asset.ensureDurationLoaded().then(() => {
				if (signal.aborted || !content.assets.includes(asset)) return;
				if (asset.getProbeFailure() === 'settings') void ModalManager.mediaDependenciesSettings();
				else if (asset.getProbeFailure() === 'error')
					void ModalManager.errorModal(
						get(LL).editor.ffmpegRequired(),
						asset.durationLoadError ?? ''
					);
			});
	} else toast.error(get(LL).editor.fileFormatNotSupported());
	return asset;
}
