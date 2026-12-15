import { describe, expect, it } from 'vitest';
import type { AutoSegmentationSettings } from '$lib/classes/settings/Settings.svelte';
import {
	buildBatchSegmentationRunConfiguration,
	validateBatchSegmentationRuntime
} from '$lib/services/batch/BatchSegmentationSettings';

/**
 * Construit des réglages persistés complets pour les tests.
 * @returns {AutoSegmentationSettings} Réglages locaux Quran Word Timing.
 */
function createSettings(): AutoSegmentationSettings {
	return {
		mode: 'local',
		localAsrMode: 'quran_word_timing',
		minSilenceMs: 200,
		minSpeechMs: 1000,
		padMs: 100,
		padLeftMs: 30,
		padRightMs: 200,
		riwayah: 'warsh',
		legacyWhisperModel: 'base',
		multiAlignerModel: 'Base',
		cloudModel: 'Base',
		device: 'GPU',
		hfToken: 'hf_secret',
		includeWbwTimestamps: true
	};
}

describe('Batch segmentation settings', () => {
	it('freezes one secret-free snapshot for the offline aligner', () => {
		const settings = createSettings();
		const configuration = buildBatchSegmentationRunConfiguration(settings);
		settings.minSilenceMs = 999;

		expect(configuration.snapshot.minSilenceMs).toBe(200);
		expect(configuration.snapshot.mode).toBe('quran_word_timing');
		expect(configuration.options.localAsrMode).toBe('quran_word_timing');
		expect(configuration.snapshot.padLeftMs).toBe(30);
		expect(configuration.snapshot.padRightMs).toBe(200);
		expect(configuration.snapshot.riwayah).toBe('warsh');
		expect(JSON.stringify(configuration.snapshot)).not.toContain('hf_secret');
		expect(JSON.stringify(configuration.snapshot)).not.toContain('Token');
		expect(configuration.options.hfToken).toBe('hf_secret');
	});

	it('rejects HF JSON and unavailable local engines', async () => {
		const settings = createSettings();
		expect(await validateBatchSegmentationRuntime(settings, 'hf_json')).toBe('HF_JSON_UNSUPPORTED');
		expect(
			await validateBatchSegmentationRuntime(settings, 'local', {
				ready: false,
				pythonInstalled: true,
				packagesInstalled: false,
				message: 'Unavailable',
				engines: {
					legacy: {
						ready: false,
						venvExists: false,
						packagesInstalled: false,
						usable: false,
						message: ''
					},
					multi: {
						ready: false,
						venvExists: false,
						packagesInstalled: false,
						usable: false,
						message: ''
					},
					quranwordtiming: {
						ready: false,
						venvExists: false,
						packagesInstalled: false,
						usable: false,
						message: ''
					}
				}
			})
		).toBe('LOCAL_ENGINE_UNAVAILABLE');
	});
});
