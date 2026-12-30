import { describe, expect, it } from 'vitest';
import type { AutoSegmentationSettings } from '$lib/classes/settings/Settings.svelte';
import { buildBatchSegmentationRunConfiguration } from '$lib/services/batch/BatchSegmentationSettings';

/**
 * Construit des réglages persistés complets pour les tests.
 * @returns {AutoSegmentationSettings} Réglages locaux QuranReciteToText.
 */
function createSettings(): AutoSegmentationSettings {
	return {
		mode: 'local',
		padLeftMs: 30,
		padRightMs: 200,
		riwayah: 'hafs',
		cloudModel: 'Base',
		device: 'GPU',
		includeWbwTimestamps: true
	};
}

describe('Batch segmentation settings', () => {
	it('freezes one secret-free snapshot for the offline aligner', () => {
		const settings = createSettings();
		const configuration = buildBatchSegmentationRunConfiguration(settings);
		settings.padLeftMs = 999;
		expect(configuration.snapshot.model).toBe('QuranReciteToText');
		expect(configuration.snapshot.mode).toBe('local');
		expect(configuration.options.device).toBe('CPU');
		expect(configuration.snapshot.padLeftMs).toBe(30);
		expect(configuration.snapshot.padRightMs).toBe(200);
		expect(configuration.snapshot.riwayah).toBe('hafs');
		expect(JSON.stringify(configuration.snapshot)).not.toContain('hf_secret');
		expect(JSON.stringify(configuration.snapshot)).not.toContain('Token');
		expect(configuration.options).not.toHaveProperty('hfToken');
	});

	it('keeps the selected local model separate from word timing and cloud settings', () => {
		const settings = createSettings();
		settings.localModel = 'Tilawa';
		settings.wordTimingModel = 'QuranReciteToText';
		const { snapshot, options } = buildBatchSegmentationRunConfiguration(settings);
		expect(snapshot.model).toBe('Tilawa');
		expect(options.localModel).toBe('Tilawa');
		settings.mode = 'api';
		expect(buildBatchSegmentationRunConfiguration(settings).snapshot.model).toBe('Base');
	});

	it('uses Hafs for local batches independently of the last cloud selection', () => {
		const settings = createSettings();
		settings.riwayah = 'warsh';
		const config = buildBatchSegmentationRunConfiguration(settings);
		expect(config.snapshot.riwayah).toBe('hafs');
		expect(config.options.riwayah).toBe('hafs');
	});
});
