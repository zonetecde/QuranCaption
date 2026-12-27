import { applyNativeCss } from '$lib/render/nativeCss';
import { globals, pruneLocal, validatePreset } from '$lib/services/styles/presetFiles';
import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { exists, readTextFile, writeTextFile, rename } from '@tauri-apps/plugin-fs';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	mergeSettings,
	migrateSettings,
	presetRepairs
} from '$lib/services/project/migration/settings';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));
vi.mock('@tauri-apps/api/path', () => ({
	appDataDir: vi.fn(async () => '/qc'),
	dataDir: vi.fn(async () => '/data'),
	join: vi.fn(async (...parts: string[]) => parts.join('/'))
}));
vi.mock('@tauri-apps/plugin-fs', () => ({
	exists: vi.fn(async (path: string) => !path.startsWith('/data/')),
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
	vi.mocked(exists).mockReset();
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

it('keeps embedded V3 decorations through local selection without accepting external URLs', async () => {
	const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1H5"/></svg>';
	const vector = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
	const png = 'data:image/png;base64,iVBORw0KGgo=';
	const images = [vector, 'url("' + png + '"), ' + vector, 'url(https://example.com/image.png)'];
	const settings = new Settings();
	const savedVideoStylePresets = images.map((image, id) => ({
		id: id + 1,
		name: 'overlay',
		data: {
			videoStyle: {
				styles: [
					{
						target: 'global',
						categories: [
							{
								styles: [
									{ id: 'overlay-custom-css', value: 'opacity:1; background-image:' + image }
								]
							}
						]
					},
					{ target: 'arabic', categories: [] }
				]
			}
		}
	}));
	expect(mergeSettings(settings, { savedVideoStylePresets })).toBe(0);
	const rows = settings.savedVideoStylePresets.map(({ data }) => {
		const styles = globals(pruneLocal(JSON.parse(JSON.stringify(data))));
		applyNativeCss({ id: 'global', styles, z: 0, runs: [] }, [1920, 1080]);
		return styles['overlay-svg'];
	});
	expect(rows).toEqual([svg, png + '\n' + svg, undefined]);
	expect(() => validatePreset(settings.savedVideoStylePresets[0].data)).toThrow();

	settings.legacySettingsImported = true;
	expect(await presetRepairs(settings)).toBeUndefined();
	expect(readTextFile).not.toHaveBeenCalled();
	settings.legacyPresetRepairPending = true;
	vi.mocked(readTextFile).mockResolvedValue(JSON.stringify({ savedVideoStylePresets }));
	expect(await presetRepairs(settings)).toBeUndefined();
	const [first, edited] = settings.savedVideoStylePresets;
	first.name = 'Renamed';
	first.thumbnail = 'kept.jpg';
	const key = 'overlay-custom-css';
	const css = globals(first.data)[key];
	globals(first.data)[key] = 'opacity:1';
	globals(edited.data)[key] = 'opacity:0.5';
	settings.savedVideoStylePresets.pop();
	const repair = (await presetRepairs(settings))!;
	expect(repair.previous).toBe(settings.savedVideoStylePresets);
	expect(globals(first.data)[key]).toBe('opacity:1');
	expect(repair.next).toHaveLength(2);
	expect(repair.next[0]).toMatchObject({ name: 'Renamed', thumbnail: 'kept.jpg' });
	expect(globals(repair.next[0].data)[key]).toBe(css);
	expect(repair.next[1]).toBe(edited);
	settings.savedVideoStylePresets = repair.next;
	expect(await presetRepairs(settings)).toBeUndefined();
});

it.each(['com.minbarcaption', 'com.minbarstudio'])(
	'migrates only local speech presets from %s without Quran Caption installed',
	async (folder) => {
		const settings = (globalState.settings = new Settings());
		const path = '/data/' + folder + '/settings.json';
		vi.mocked(exists).mockImplementation(async (file) => file === path);
		const styles = ['global', 'arabic', 'arabic-quran', 'arabic-citation', 'language-french'].map(
			(target, index) => ({
				target,
				categories: [{ styles: [{ id: 'font-size', value: 70 + index }] }]
			})
		);
		const local = { id: 8, name: 'Local', data: { videoStyle: { styles } } };
		vi.mocked(readTextFile).mockResolvedValue(
			JSON.stringify({
				aiTranslationSettings: { openAiApiKey: 'ignored' },
				savedVideoStylePresets: [local, { ...local, id: 9, communityPresetId: 'offline' }]
			})
		);
		await migrateSettings(settings);
		expect(readTextFile).toHaveBeenCalledWith(path);
		expect(invoke).not.toHaveBeenCalled();
		const snapshot = vi.mocked(writeTextFile).mock.calls[0][1] as string;
		expect(snapshot).not.toContain('ignored');
		const restored = Settings.fromJSON(JSON.parse(snapshot)) as Settings;
		expect(restored.legacySettingsImported).toBe(true);
		const [first, second] = restored.savedVideoStylePresets;
		expect(first.data.product).toBe('minbar-caption-v4');
		expect(second.communityPresetId).toBe('offline');
		expect(first.data.translations.map((t) => t.name)).toEqual(['language-french']);
		expect(first.data.videoStyle.styles).toContainEqual(
			expect.objectContaining({
				target: 'arabic-citation',
				values: expect.objectContaining({ 'font-size': 73 })
			})
		);
		await migrateSettings(restored);
		expect(readTextFile).toHaveBeenCalledTimes(1);
		expect(restored.savedVideoStylePresets).toHaveLength(2);
	}
);

it('keeps both products on an ID collision and deduplicates renamed Minbar libraries', async () => {
	const settings = (globalState.settings = new Settings());
	const styles = ['global', 'arabic'].map((target) => ({ target, categories: [] }));
	const videoStyle = { styles };
	const local = { id: 8, name: 'Local', data: { videoStyle } };
	const image = {
		type: 'Custom Image',
		id: 12,
		startTime: 0,
		endTime: 10000,
		category: {
			styles: [
				{ id: 'filepath', value: 'C:\\Images\\logo.png' },
				{ id: 'scale', value: 0.45 },
				{ id: 'always-show', value: true }
			]
		}
	};
	vi.mocked(exists).mockResolvedValue(true);
	vi.mocked(invoke).mockResolvedValue(true);
	vi.mocked(readTextFile).mockImplementation(async (file) =>
		JSON.stringify({
			savedVideoStylePresets: [
				file === '/qc/settings.json'
					? local
					: {
							...local,
							data: { videoStyle, customClips: [image] }
						}
			]
		})
	);
	await migrateSettings(settings);
	expect(settings.savedVideoStylePresets).toHaveLength(2);
	const [quran, speech] = settings.savedVideoStylePresets;
	expect(quran.id).not.toBe(speech.id);
	expect(quran.data.product).toBe('quran-caption-v4');
	expect(speech.data.product).toBe('minbar-caption-v4');
	expect(speech.data.imageClips).toMatchObject([
		{
			filePath: 'C:\\Images\\logo.png',
			timing: 'entire',
			adjustments: { zoomX: 45, zoomY: 45 }
		}
	]);
});

it('splits the two sides of a V3 preset without changing a keyframed mask', () => {
	const settings = new Settings();
	const old = {
		savedVideoStylePresets: [false, true].map((animated, i) => ({
			id: i + 1,
			name: 'Sides',
			data: {
				videoStyle: {
					styles: [
						{
							target: 'global',
							categories: [
								{
									styles: [
										{ id: 'overlay-enable', value: true },
										{ id: 'background-overlay-mode', value: 'fade-left-right' },
										{
											id: 'background-overlay-fade-coverage',
											value: 0.8,
											keyframes: animated
												? [
														{ time: 0, value: 0.8 },
														{ time: 500, value: 0.4 }
													]
												: []
										}
									]
								}
							]
						},
						{ target: 'arabic', categories: [] }
					]
				}
			}
		}))
	};
	expect(mergeSettings(settings, old)).toBe(0);
	const [still, animated] = settings.savedVideoStylePresets.map((s) => globals(s.data));
	expect(still['background-overlay-mode']).toBe('fade-left');
	expect(still['background-overlay-fade-coverage']).toBe(0.4);
	expect(JSON.parse(String(still['overlay-zones']))[1]['background-overlay-mode']).toBe(
		'fade-right'
	);
	expect(animated['background-overlay-mode']).toBe('fade-left-right');
	expect(animated['overlay-zones']).toBe('');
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
