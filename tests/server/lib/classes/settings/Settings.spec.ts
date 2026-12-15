import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyFile, exists, mkdir, readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import Settings from '$lib/classes/settings/Settings.svelte';
import { DEFAULT_PROJECT_EDITOR_LAYOUT } from '$lib/constants/projectEditor';
import { globalState } from '$lib/runes/globalState.svelte';
import { VersionService } from '$lib/services/app/VersionService.svelte';

vi.mock('@tauri-apps/plugin-fs', () => ({
	copyFile: vi.fn(async () => undefined),
	exists: vi.fn(async () => true),
	mkdir: vi.fn(async () => undefined),
	readTextFile: vi.fn(),
	writeTextFile: vi.fn(async () => undefined)
}));
vi.mock('@tauri-apps/api/path', () => ({
	appDataDir: vi.fn(async () => '/test-settings'),
	join: vi.fn(async (...parts: string[]) => parts.join('/'))
}));

describe('loading legacy editor layout settings', () => {
	const originalSettings = globalState.settings;

	beforeEach(() => {
		globalState.settings = undefined;
		vi.spyOn(VersionService, 'getAppVersion').mockResolvedValue('3.7.80');
	});

	afterEach(() => {
		globalState.settings = originalSettings;
		vi.restoreAllMocks();
		vi.clearAllMocks();
	});

	it.each(['\0\0\0', '{"persistentUiState":'])(
		'backs up malformed settings (%j) before saving defaults',
		async (fileContent) => {
			vi.mocked(readTextFile).mockResolvedValue(fileContent);

			await Settings.load();

			expect(copyFile).toHaveBeenCalledWith(
				'/test-settings/settings.json',
				expect.stringMatching(/^\/test-settings\/settings\.json\.corrupt-\d+$/)
			);
			expect(vi.mocked(copyFile).mock.invocationCallOrder[0]).toBeLessThan(
				vi.mocked(writeTextFile).mock.invocationCallOrder[0]
			);
			expect(globalState.settings!.appVersion).toBe('3.7.80');
			expect(JSON.parse(vi.mocked(writeTextFile).mock.calls[0][1]).persistentUiState).toEqual(
				new Settings().persistentUiState
			);
		}
	);

	it('keeps the malformed file if the backup fails', async () => {
		vi.mocked(readTextFile).mockResolvedValue('');
		const backupError = new Error('Backup failed');
		vi.mocked(copyFile).mockRejectedValueOnce(backupError);

		await expect(Settings.load()).rejects.toThrow(backupError);

		expect(writeTextFile).not.toHaveBeenCalled();
	});

	it('creates the app data directory before saving settings on first launch', async () => {
		vi.mocked(exists).mockResolvedValueOnce(false);

		await Settings.load();

		expect(mkdir).toHaveBeenCalledWith('/test-settings', { recursive: true });
		expect(vi.mocked(mkdir).mock.invocationCallOrder[0]).toBeLessThan(
			vi.mocked(writeTextFile).mock.invocationCallOrder[0]
		);
		expect(globalState.settings!.appVersion).toBe('3.7.80');
		expect(copyFile).not.toHaveBeenCalled();
	});

	it.each([
		['legacy', 'advanced'],
		['advanced', 'advanced'],
		['manual', 'manual']
	])('loads AI translation tab %s as %s', async (savedTab, expectedTab) => {
		const defaults = new Settings();
		vi.mocked(readTextFile).mockResolvedValue(
			JSON.stringify({
				...defaults.toJSON(),
				appVersion: '3.7.80',
				aiTranslationSettings: { ...defaults.aiTranslationSettings, activeModalTab: savedTab }
			})
		);
		await Settings.load();
		expect(globalState.settings!.aiTranslationSettings.activeModalTab).toBe(expectedTab);
	});

	it.each(['de', 'es', 'tr', 'zh'])(
		'replaces retired UI language %s with English on disk',
		async (language) => {
			const defaults = new Settings();
			vi.mocked(readTextFile).mockResolvedValue(
				JSON.stringify({
					...defaults.toJSON(),
					appVersion: '3.7.80',
					persistentUiState: { ...defaults.persistentUiState, language, hasSelectedLanguage: true }
				})
			);

			await Settings.load();

			expect(globalState.settings!.persistentUiState.language).toBe('en');
			expect(
				JSON.parse(vi.mocked(writeTextFile).mock.calls.at(-1)![1]).persistentUiState
			).toMatchObject({
				language: 'en',
				hasSelectedLanguage: true
			});
		}
	);

	it.each([undefined, null, false, [], 'invalid'])(
		'restores missing UI defaults when the saved UI state is %j',
		async (persistentUiState) => {
			const saved = { ...new Settings().toJSON(), appVersion: '3.7.80', persistentUiState };
			vi.mocked(readTextFile).mockResolvedValue(JSON.stringify(saved));

			await Settings.load();

			expect(globalState.settings!.persistentUiState.projectEditorLayout).toEqual(
				DEFAULT_PROJECT_EDITOR_LAYOUT
			);
			if (persistentUiState !== undefined) {
				expect(
					JSON.parse(vi.mocked(writeTextFile).mock.calls.at(-1)![1]).persistentUiState
				).toMatchObject({ projectEditorLayout: DEFAULT_PROJECT_EDITOR_LAYOUT });
			}
		}
	);

	it.each([undefined, null, [], 'invalid'])(
		'restores a missing or invalid layout (%j) while keeping UI preferences',
		async (projectEditorLayout) => {
			const saved = {
				...new Settings().toJSON(),
				appVersion: '3.7.80',
				persistentUiState: { language: 'fr', theme: 'oled-stealth', projectEditorLayout }
			};
			vi.mocked(readTextFile).mockResolvedValue(JSON.stringify(saved));

			await Settings.load();

			expect(globalState.settings!.persistentUiState).toMatchObject({
				language: 'fr',
				theme: 'oled-stealth',
				projectEditorLayout: DEFAULT_PROJECT_EDITOR_LAYOUT
			});
		}
	);

	it('publishes a repaired layout before reading other legacy settings', async () => {
		const legacy = Settings.fromJSON({ persistentUiState: { language: 'fr' } }) as Settings;
		legacy.appVersion = '3.7.80';
		let shortcuts = legacy.shortcuts;
		Object.defineProperty(legacy, 'shortcuts', {
			enumerable: true,
			/**
			 * Vérifie la mise en page visible lors des migrations de raccourcis.
			 * @returns {Settings['shortcuts']} Raccourcis existants.
			 */
			get() {
				expect(globalState.settings!.persistentUiState.projectEditorLayout).toEqual(
					DEFAULT_PROJECT_EDITOR_LAYOUT
				);
				return shortcuts;
			},
			/**
			 * Conserve les raccourcis mis à jour par les migrations.
			 * @param {Settings['shortcuts']} value Nouveaux raccourcis.
			 * @returns {void}
			 */
			set(value: Settings['shortcuts']) {
				shortcuts = value;
			}
		});
		vi.mocked(readTextFile).mockResolvedValue('{}');
		vi.spyOn(Settings, 'fromJSON').mockReturnValueOnce(legacy);

		await Settings.load();
	});

	it.each(['surah_splitter', 'quran_word_timing_old'])(
		'repairs removed engine %s once on load',
		async (localAsrMode) => {
			const settings = new Settings();
			settings.appVersion = '3.7.80';
			Object.assign(settings.autoSegmentationSettings, {
				mode: 'local',
				localAsrMode,
				multiAlignerModel: 'SurahSplitter-Base-Quran',
				surahSplitterSurah: 2
			});
			vi.mocked(readTextFile).mockResolvedValue(JSON.stringify(settings.toJSON()));
			await Settings.load();
			expect(globalState.settings!.autoSegmentationSettings).toMatchObject({
				mode: 'local',
				localAsrMode: 'quran_word_timing',
				multiAlignerModel: 'Base',
				includeWbwTimestamps: true
			});
			expect(globalState.settings!.autoSegmentationSettings).not.toHaveProperty(
				'surahSplitterSurah'
			);
			vi.mocked(readTextFile).mockResolvedValue(String(vi.mocked(writeTextFile).mock.calls[0][1]));
			await Settings.load();
			expect(globalState.settings!.autoSegmentationSettings.localAsrMode).toBe('quran_word_timing');
			expect(writeTextFile).toHaveBeenCalledOnce();
		}
	);

	it('keeps complete custom settings without rewriting the file', async () => {
		const settings = new Settings();
		settings.appVersion = '3.7.80';
		settings.persistentUiState.projectEditorLayout.videoEditorPanelWidth = 510;
		vi.mocked(readTextFile).mockResolvedValue(JSON.stringify(settings.toJSON()));

		await Settings.load();

		expect(globalState.settings!.persistentUiState.projectEditorLayout.videoEditorPanelWidth).toBe(
			510
		);
		expect(writeTextFile).not.toHaveBeenCalled();
	});

	it.each(['missing', 'partial', 'mixed legacy and current'])(
		'syncs %s shortcut settings once without an app version change',
		async (scenario) => {
			const settings = new Settings();
			settings.appVersion = '3.7.80';
			const expected = settings.shortcuts;
			if (scenario !== 'missing') {
				expected.EDITOR.SEARCH.keys = ['ctrl+g', 'f3'];
				expected.PREDEFINED_SUBTITLES.ADD_BASMALA.keys = [];
				expected.SUBTITLES_EDITOR.SET_END_TO_PREVIOUS.keys = ['j'];
			}
			const shortcuts =
				scenario === 'missing'
					? undefined
					: {
							EDITOR: { SEARCH: expected.EDITOR.SEARCH },
							PREDEFINED_SUBTITLES: { ADD_BASMALA: expected.PREDEFINED_SUBTITLES.ADD_BASMALA },
							SUBTITLES_EDITOR: {
								SET_END_TO_PREVIOUS: expected.SUBTITLES_EDITOR.SET_END_TO_PREVIOUS,
								...(scenario === 'mixed legacy and current' && {
									ADD_BASMALA: { keys: ['b'] },
									SET_START_TO_PREVIOUS: { keys: ['x'] }
								})
							}
						};
			vi.mocked(readTextFile).mockResolvedValue(
				JSON.stringify({ ...settings.toJSON(), shortcuts })
			);

			await Settings.load();

			expect(globalState.settings!.shortcuts).toEqual(expected);
			expect(writeTextFile).toHaveBeenCalledTimes(1);
			const saved = vi.mocked(writeTextFile).mock.calls[0][1];
			expect(JSON.parse(saved).shortcuts).toEqual(expected);

			globalState.settings = undefined;
			vi.mocked(readTextFile).mockResolvedValue(saved);
			await Settings.load();
			expect(globalState.settings!.shortcuts).toEqual(expected);
			expect(writeTextFile).toHaveBeenCalledTimes(1);
		}
	);

	it('keeps legacy shortcuts hidden while awaiting the app version, then migrates them', async () => {
		const settings = new Settings();
		settings.appVersion = '3.7.80';
		settings.shortcuts.SUBTITLES_EDITOR.EDIT_LAST_SUBTITLE.keys = ['q'];
		settings.shortcuts.SUBTITLES_EDITOR.SELECT_ALL_WORDS.keys = [];
		const legacyShortcuts: Partial<Settings['shortcuts']['SUBTITLES_EDITOR']> = {
			...settings.shortcuts.SUBTITLES_EDITOR
		};
		const actions = [
			'MARK_SUBTITLE_START',
			'EDIT_SUBTITLE_AT_CURSOR',
			'EDIT_TRANSLATION_AT_CURSOR',
			'EDIT_WBW_TIMESTAMP_AT_CURSOR',
			'EDIT_WBW_STYLE_AT_CURSOR'
		] as const;
		for (const action of actions) delete legacyShortcuts[action];
		vi.mocked(readTextFile).mockResolvedValue(
			JSON.stringify({
				...settings.toJSON(),
				shortcuts: {
					...settings.shortcuts,
					SUBTITLES_EDITOR: { ...legacyShortcuts, ADD_SILENCE: { keys: ['s'] } }
				}
			})
		);
		vi.mocked(VersionService.getAppVersion).mockImplementationOnce(async () => {
			expect(globalState.settings).toBeUndefined();
			return '3.7.80';
		});

		await Settings.load();

		for (const action of actions) {
			expect(globalState.settings!.shortcuts.SUBTITLES_EDITOR[action]).toEqual(
				settings.shortcuts.SUBTITLES_EDITOR[action]
			);
		}
		expect(globalState.settings!.shortcuts.SUBTITLES_EDITOR).toEqual(
			settings.shortcuts.SUBTITLES_EDITOR
		);
	});

	it.each([undefined, {}])(
		'loads legacy settings with timeline shortcuts %j and persists their migration',
		async (timeline) => {
			const settings = new Settings();
			settings.appVersion = '3.7.80';
			settings.persistentUiState.language = 'ar';
			settings.shortcuts.SUBTITLES_EDITOR.EDIT_LAST_SUBTITLE.keys = ['q'];
			vi.mocked(readTextFile).mockResolvedValue(
				JSON.stringify({
					...settings.toJSON(),
					shortcutCategories: {},
					shortcuts: { ...settings.shortcuts, TIMELINE: timeline }
				})
			);

			await Settings.load();

			expect(globalState.settings!.shortcuts.TIMELINE).toEqual(settings.shortcuts.TIMELINE);
			expect(globalState.settings!.toJSON()).not.toHaveProperty('shortcutCategories');
			expect(globalState.settings!.persistentUiState.language).toBe('ar');
			expect(globalState.settings!.shortcuts.SUBTITLES_EDITOR.EDIT_LAST_SUBTITLE.keys).toEqual([
				'q'
			]);
			await vi.waitFor(() => expect(writeTextFile).toHaveBeenCalled());
			expect(JSON.parse(vi.mocked(writeTextFile).mock.calls.at(-1)![1]).shortcuts.TIMELINE).toEqual(
				settings.shortcuts.TIMELINE
			);
		}
	);

	it('adds missing marked-segment shortcuts without changing custom timeline bindings', async () => {
		const settings = new Settings();
		settings.appVersion = '3.7.80';
		settings.shortcuts.TIMELINE.ZOOM.keys = ['shift+wheel'];
		const timeline: Partial<Settings['shortcuts']['TIMELINE']> = { ...settings.shortcuts.TIMELINE };
		timeline.ZOOM = { keys: ['shift'] };
		delete timeline.NEXT_MARKED_SEGMENT;
		delete timeline.PREVIOUS_MARKED_SEGMENT;
		vi.mocked(readTextFile).mockResolvedValue(
			JSON.stringify({
				...settings.toJSON(),
				shortcuts: { ...settings.shortcuts, TIMELINE: timeline }
			})
		);

		await Settings.load();

		expect(globalState.settings!.shortcuts.TIMELINE).toEqual(settings.shortcuts.TIMELINE);
		await vi.waitFor(() => expect(writeTextFile).toHaveBeenCalled());
		expect(JSON.parse(vi.mocked(writeTextFile).mock.calls.at(-1)![1]).shortcuts.TIMELINE).toEqual(
			settings.shortcuts.TIMELINE
		);
	});

	it.each([
		[34, 18, 28, 10],
		[28, 11, 28, 10],
		[31, 12, 31, 12]
	])(
		'loads compact layout %i/%i without losing desktop settings',
		async (preview, timeline, expectedPreview, expectedTimeline) => {
			const saved = new Settings();
			saved.appVersion = '1.2.62';
			saved.persistentUiState.editorPanelScalePercent = -25;
			Object.assign(saved.persistentUiState.projectEditorLayout, {
				stylePanelWidth: 510,
				stylePreviewHeight: preview,
				styleTimelineHeight: timeline
			});
			vi.mocked(readTextFile).mockResolvedValue(JSON.stringify(saved));
			await Settings.load();
			expect(globalState.settings!.persistentUiState).toMatchObject({
				editorPanelScalePercent: -25,
				projectEditorLayout: {
					stylePanelWidth: 510,
					stylePreviewHeight: expectedPreview,
					styleTimelineHeight: expectedTimeline
				}
			});
		}
	);

	it('repairs individual dimensions while preserving custom widths and other settings', async () => {
		const saved = {
			...new Settings().toJSON(),
			appVersion: '3.7.80',
			persistentUiState: {
				language: 'fr',
				projectEditorLayout: { videoEditorPanelWidth: null, stylePanelWidth: 510 }
			}
		};
		vi.mocked(readTextFile).mockResolvedValue(JSON.stringify(saved));

		await Settings.load();

		expect(globalState.settings!.persistentUiState.projectEditorLayout).toEqual({
			...DEFAULT_PROJECT_EDITOR_LAYOUT,
			stylePanelWidth: 510
		});
		expect(globalState.settings!.persistentUiState.language).toBe('fr');
	});
});
