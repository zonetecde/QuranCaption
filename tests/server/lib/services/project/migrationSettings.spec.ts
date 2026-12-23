import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { exists, readTextFile, writeTextFile, rename } from '@tauri-apps/plugin-fs';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { mergeSettings, migrateSettings } from '$lib/services/project/migration/settings';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));
vi.mock('@tauri-apps/api/path', () => ({
	appDataDir: vi.fn(async () => '/qc'),
	join: vi.fn(async (...parts: string[]) => parts.join('/'))
}));
vi.mock('@tauri-apps/plugin-fs', () => ({
	exists: vi.fn(async () => true),
	readTextFile: vi.fn(),
	writeTextFile: vi.fn(),
	rename: vi.fn(),
	remove: vi.fn()
}));
initializeClassRegistry();
const original = globalState.settings;
afterEach(() => {
	globalState.settings = original;
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

it('imports the local V3 settings once, even without projects, and never saves the HF token in JSON', async () => {
	const settings = (globalState.settings = new Settings());
	const shortcuts = JSON.stringify(settings.shortcuts);
	vi.mocked(readTextFile).mockResolvedValue(
		JSON.stringify({
			shortcuts: { changed: true },
			shortcutCategories: {},
			appVersion: '3.0',
			persistentUiState: { language: 'fr', theme: 'desert-gold', showWaveforms: false },
			autoSegmentationSettings: { hfToken: 'hf_sample', padMs: 42 },
			aiTranslationSettings: {
				openAiApiKey: 'sample',
				textAiApiEndpoint: 'https://example.org/v1'
			},
			speechToTextSettings: { groqApiKey: 'example', elevenLabsApiKey: 'voice' },
			subtitleExportSettings: { includedTarget: { arabic: false, fr: true } },
			defaultValuesSettings: { youtubeVideoTitle: 'title', exportFileNameFormat: 'sample-{surah}' },
			exportSettings: { performanceProfile: 'low_cpu', videoCodec: 'h265' }
		})
	);
	vi.mocked(invoke).mockResolvedValue(true);
	await migrateSettings(settings);
	expect(readTextFile).toHaveBeenCalledWith('/qc/settings.json');
	expect(rename).toHaveBeenCalledWith(
		expect.stringContaining('/qc/v4/settings.json.'),
		'/qc/v4/settings.json'
	);
	expect(invoke).toHaveBeenCalledWith('migrate_v3_accounts', { hfToken: 'hf_sample' });
	const snapshot = vi.mocked(writeTextFile).mock.calls[0][1] as string;
	expect(snapshot).not.toContain('hf_sample');
	const restored = Settings.fromJSON(JSON.parse(snapshot)) as Settings;
	expect(restored.legacySettingsImported).toBe(true);
	expect(restored.persistentUiState).toMatchObject({
		language: 'fr',
		hasSelectedLanguage: true,
		theme: 'desert-gold',
		showWaveforms: false
	});
	expect(restored.autoSegmentationSettings).toMatchObject({ padLeftMs: 42, padRightMs: 42 });
	expect(restored.aiTranslationSettings).toMatchObject({
		openAiApiKey: 'sample',
		textAiApiEndpoint: 'https://example.org/v1'
	});
	expect(restored.speechToTextSettings).toMatchObject({
		groqApiKey: 'example',
		elevenLabsApiKey: 'voice'
	});
	expect(restored.subtitleExportSettings.includedTarget).toEqual({ arabic: false, fr: true });
	expect(restored.defaultValuesSettings.youtubeVideoTitle).toBe('title');
	expect(restored.exportSettings).toMatchObject({
		videoCodec: 'h265',
		performanceProfile: 'max_quality'
	});
	expect(JSON.stringify(restored.shortcuts)).toBe(shortcuts);
	restored.aiTranslationSettings.openAiApiKey = '';
	await migrateSettings(restored);
	expect(restored.aiTranslationSettings.openAiApiKey).toBe('');
	expect(invoke).toHaveBeenCalledTimes(1);
	expect(readTextFile).toHaveBeenCalledTimes(1);
});

it('keeps V4 choices and never combines a key and an unrelated endpoint', () => {
	const s = new Settings();
	s.persistentUiState.language = 'ar';
	s.aiTranslationSettings.textAiApiEndpoint = 'https://current.example/v1';
	s.defaultValuesSettings.youtubeVideoTitle = 'current';
	mergeSettings(s, {
		persistentUiState: { language: 'fr', theme: 'obsolete', themeIntensity: 999 },
		aiTranslationSettings: { openAiApiKey: 'different' },
		defaultValuesSettings: { youtubeVideoTitle: 'old' }
	});
	expect(s.persistentUiState).toMatchObject({
		language: 'ar',
		theme: 'default',
		themeIntensity: 100
	});
	expect(s.aiTranslationSettings.openAiApiKey).toBe('');
	expect(s.defaultValuesSettings.youtubeVideoTitle).toBe('current');
	const fresh = new Settings();
	mergeSettings(fresh, {
		persistentUiState: { language: 'de' },
		aiTranslationSettings: { openAiApiKey: 'different', textAiApiEndpoint: 'http://example.org' }
	});
	expect(fresh.persistentUiState.hasSelectedLanguage).toBe(false);
	expect(fresh.aiTranslationSettings.openAiApiKey).toBe('');
});

it('validates compatible effects, animations and transitions independently', () => {
	const s = new Settings();
	const jpeg = 'data:image/jpeg;base64,AA==';
	const old = {
		animationFavorites: ['mix-1'],
		effectPresets: [
			{
				id: 'one',
				name: 'Glow',
				category: 'text-glow',
				values: { 'text-glow-blur': 12 },
				thumbnail: { arabic: jpeg, latin: jpeg }
			}
		],
		animationPresets: [
			{ id: 'two', name: 'Fade', look: {}, animations: { 0: { variant: 0 } } },
			{ id: 'invalid', name: 'Unknown', look: {}, animations: { 99: { variant: 0 } } }
		],
		transitionSettings: {
			video: 'push',
			audio: 'push',
			presets: [
				{
					id: 'three',
					name: 'Slide',
					effect: 'slide',
					curve: [0, 1],
					alignment: 'center',
					duration: 100,
					settings: {}
				}
			]
		}
	};
	mergeSettings(s, old);
	mergeSettings(s, old);
	expect(s.effectPresets.map((p) => p.id)).toEqual(['one']);
	expect(s.animationPresets.map((p) => p.id)).toEqual(['two']);
	expect(s.animationFavorites).toEqual(['mix-1']);
	expect(s.transitionSettings.presets.map((p) => p.id)).toEqual(['three']);
	expect(s.transitionSettings.video).toBe('push');
	expect(s.transitionSettings.audio).toBe('cross-fade-0db');
});

it('isolates malformed presets and deduplicates valid ones', () => {
	const settings = new Settings();
	const old = {
		savedVideoStylePresets: [
			null,
			{
				id: 5,
				name: 'test',
				data: {
					videoStyle: {
						styles: [
							{ target: 'global', categories: [] },
							{ target: 'arabic', categories: [] }
						]
					}
				}
			}
		]
	};
	expect(mergeSettings(settings, old)).toBe(1);
	mergeSettings(settings, old);
	expect(settings.savedVideoStylePresets.map((p) => p.id)).toEqual([5]);
});

it('does not log confidential fragments or write when the source is missing or malformed', async () => {
	const settings = (globalState.settings = new Settings());
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.mocked(exists).mockResolvedValueOnce(false);
	await migrateSettings(settings);
	expect(readTextFile).not.toHaveBeenCalled();
	vi.mocked(readTextFile).mockResolvedValueOnce('{"openAiApiKey":sample-secret}');
	await migrateSettings(settings);
	expect(JSON.stringify(warn.mock.calls)).not.toContain('sample-secret');
	expect(settings.legacySettingsImported).toBe(false);
	expect(writeTextFile).not.toHaveBeenCalled();
	expect(invoke).not.toHaveBeenCalled();
});
