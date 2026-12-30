import type { BatchSegmentationSettingsSnapshot } from '$lib/classes/project/Batch';
import type { AutoSegmentationSettings } from '$lib/classes/settings/Settings.svelte';
import {
	type AutoSegmentationOptions,
	type SegmentationMode
} from '$lib/services/segmentation/types';

export interface BatchSegmentationRunConfiguration {
	snapshot: Readonly<BatchSegmentationSettingsSnapshot>;
	mode: SegmentationMode;
	options: Readonly<AutoSegmentationOptions>;
}

/**
 * Construit un snapshot de lancement depuis les réglages persistés de segmentation.
 * @param {AutoSegmentationSettings} settings Réglages sauvegardés actuels.
 * @returns {BatchSegmentationRunConfiguration} Configuration immuable sans secret persistant.
 */
export function buildBatchSegmentationRunConfiguration(
	settings: AutoSegmentationSettings
): BatchSegmentationRunConfiguration {
	const model =
		settings.mode === 'api' ? settings.cloudModel : (settings.localModel ?? 'QuranReciteToText');
	const common = {
		device: settings.mode === 'api' ? settings.device : ('CPU' as const),
		includeWbwTimestamps: true,
		padLeftMs: settings.padLeftMs ?? 100,
		padRightMs: settings.padRightMs ?? 200,
		riwayah: settings.mode === 'local' ? ('hafs' as const) : (settings.riwayah ?? 'hafs')
	};
	const snapshot = Object.freeze({ ...common, mode: settings.mode, model });
	const options = Object.freeze({
		...common,
		cloudModel: settings.cloudModel,
		...(settings.mode === 'local' && settings.localModel ? { localModel: settings.localModel } : {})
	});
	return Object.freeze({ snapshot, mode: settings.mode, options });
}
