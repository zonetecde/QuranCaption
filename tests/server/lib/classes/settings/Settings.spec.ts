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

describe('loading partial editor layout settings', () => {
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
				'/test-settings/v4/settings.json',
				expect.stringMatching(/^\/test-settings\/v4\/settings\.json\.corrupt-\d+$/)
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

	it('moves personal timed word styles to animation combinations once', async () => {
		const effectPresets = [
			{
				id: 'word',
				name: 'Glow',
				category: 'word-by-word-highlight',
				values: { 'enable-wbw-glow': true, 'wbw-glow-color': '#fedabc' }
			},
			{ id: 'other', name: 'Frame', category: 'border', values: {} }
		];
		vi.mocked(readTextFile).mockResolvedValue(
			JSON.stringify({ ...new Settings().toJSON(), effectPresets })
		);
		await Settings.load();
		const stored = globalState.settings!;
		expect(stored.effectPresets).toEqual([effectPresets[1]]);
		expect(stored.animationPresets[0].animations[11]).toMatchObject({
			variant: 7,
			sync: 'word',
			appearance: { color: '#fedabc' }
		});
		vi.mocked(readTextFile).mockResolvedValue(JSON.stringify(stored.toJSON()));
		await Settings.load();
		expect(globalState.settings!.animationPresets).toHaveLength(1);
	});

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

		expect(exists).toHaveBeenCalledExactlyOnceWith('/test-settings/v4/settings.json');
		expect(readTextFile).not.toHaveBeenCalled();
		expect(writeTextFile).toHaveBeenCalledWith(
			'/test-settings/v4/settings.json',
			expect.any(String)
		);
		expect(mkdir).toHaveBeenCalledWith('/test-settings/v4', { recursive: true });
		expect(vi.mocked(mkdir).mock.invocationCallOrder[0]).toBeLessThan(
			vi.mocked(writeTextFile).mock.invocationCallOrder[0]
		);
		expect(globalState.settings!.appVersion).toBe('3.7.80');
		expect(copyFile).not.toHaveBeenCalled();
	});

	it.each([
		['partial', 'advanced'],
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

	it('publishes a repaired layout before reading other partial settings', async () => {
		const partial = Settings.fromJSON({ persistentUiState: { language: 'fr' } }) as Settings;
		partial.appVersion = '3.7.80';
		let shortcuts = partial.shortcuts;
		Object.defineProperty(partial, 'shortcuts', {
			enumerable: true,
			/**
			 * Vérifie la mise en page visible lors des contrôles des raccourcis.
			 * @returns {Settings['shortcuts']} Raccourcis existants.
			 */
			get() {
				expect(globalState.settings!.persistentUiState.projectEditorLayout).toEqual(
					DEFAULT_PROJECT_EDITOR_LAYOUT
				);
				return shortcuts;
			},
			/**
			 * Conserve les raccourcis mis à jour par la validation.
			 * @param {Settings['shortcuts']} value Nouveaux raccourcis.
			 * @returns {void}
			 */
			set(value: Settings['shortcuts']) {
				shortcuts = value;
			}
		});
		vi.mocked(readTextFile).mockResolvedValue('{}');
		vi.spyOn(Settings, 'fromJSON').mockReturnValueOnce(partial);

		await Settings.load();
	});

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

	it.each(['missing', 'partial'])(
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
								SET_END_TO_PREVIOUS: expected.SUBTITLES_EDITOR.SET_END_TO_PREVIOUS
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

	it.each([[31, 12, 31, 12]])(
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
