import type { BatchSegmentationSettingsSnapshot } from '$lib/classes/project/Batch';
import type { AutoSegmentationSettings } from '$lib/classes/settings/Settings.svelte';
import { checkLocalSegmentationStatus } from '$lib/services/segmentation/audio';
import {
	type AutoSegmentationOptions,
	type LocalSegmentationStatus,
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
	const model = settings.mode === 'api' ? settings.cloudModel : 'QuranReciteToText';
	const includeWbwTimestamps = true;
	const snapshot = Object.freeze({
		mode: settings.mode,
		model,
		device: settings.mode === 'api' ? settings.device : ('CPU' as const),
		includeWbwTimestamps,
		padLeftMs: settings.padLeftMs ?? 100,
		padRightMs: settings.padRightMs ?? 200,
		riwayah: settings.riwayah ?? 'hafs'
	});
	const options = Object.freeze({
		padLeftMs: settings.padLeftMs ?? 100,
		padRightMs: settings.padRightMs ?? 200,
		cloudModel: settings.cloudModel,
		device: settings.mode === 'api' ? settings.device : ('CPU' as const),
		riwayah: settings.riwayah ?? 'hafs',
		includeWbwTimestamps
	});
	return Object.freeze({ snapshot, mode: settings.mode, options });
}

/**
 * Vérifie la lecture et la disponibilité des ressources locales.
 * @param {AutoSegmentationSettings} settings Réglages sauvegardés actuels.
 * @param {LocalSegmentationStatus | undefined} localStatus Statut injecté pour les tests.
 * @returns {Promise<string | null>} Code d'erreur stable ou `null`.
 */
export async function validateBatchSegmentationRuntime(
	settings: AutoSegmentationSettings,
	localStatus?: LocalSegmentationStatus
): Promise<string | null> {
	if (settings.mode !== 'local') return null;
	if (settings.riwayah && settings.riwayah !== 'hafs') return 'LOCAL_ENGINE_UNAVAILABLE';
	const status = localStatus ?? (await checkLocalSegmentationStatus());
	if (!status.ready) return 'LOCAL_ENGINE_UNAVAILABLE';
	return null;
}
