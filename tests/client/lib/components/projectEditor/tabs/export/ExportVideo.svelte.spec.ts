import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { userEvent } from '@vitest/browser/context';
import { get } from 'svelte/store';
import ExportVideo from '$lib/components/projectEditor/tabs/export/ExportVideo.svelte';
import { AssetClip, SubtitleClip } from '$lib/classes/Clip.svelte';
import { VerseRange } from '$lib/classes/VerseRange.svelte';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
import Settings from '$lib/classes/Settings.svelte';
import { ExportState, ProjectEditorState } from '$lib/classes/ProjectEditorState.svelte';
import { Timeline } from '$lib/classes/Timeline.svelte';
import { AssetTrack, SubtitleTrack } from '$lib/classes/Track.svelte';
import { TrackType } from '$lib/classes/enums';
import { Style } from '$lib/classes/VideoStyle.svelte';
import { globalState } from '$lib/runes/main.svelte';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { appDataDir, join } from '@tauri-apps/api/path';
import { exists, readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { VersionService } from '$lib/services/VersionService.svelte';

vi.mock('@tauri-apps/plugin-fs', async () => ({
	...(await vi.importActual<typeof import('@tauri-apps/plugin-fs')>('@tauri-apps/plugin-fs')),
	exists: vi.fn().mockResolvedValue(true),
	readTextFile: vi.fn(),
	writeTextFile: vi.fn().mockResolvedValue(undefined)
}));
vi.mock('@tauri-apps/api/path', async () => ({
	...(await vi.importActual<typeof import('@tauri-apps/api/path')>('@tauri-apps/api/path')),
	appDataDir: vi.fn().mockResolvedValue('/test-settings'),
	join: vi.fn().mockImplementation(async (...parts: string[]) => parts.join('/'))
}));
vi.mock('$lib/components/projectEditor/tabs/export/TimeInput.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));
vi.mock('$lib/components/projectEditor/tabs/export/ExportFolderPicker.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));
vi.mock('$lib/components/projectEditor/tabs/styleEditor/Style.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));

/**
 * Installe un projet distinct pour vérifier que les options promotionnelles restent globales.
 * @returns {void}
 */
function openProject(): void {
	globalState.currentProject = {
		projectEditorState: new ProjectEditorState(),
		detail: { generateExportFileName: () => 'video' },
		content: {
			timeline: new Timeline([
				new SubtitleTrack(),
				new AssetTrack(TrackType.Audio),
				new AssetTrack(TrackType.Video)
			]),
			projectTranslation: { addedTranslationEditions: [] }
		}
	} as never;
}

beforeEach(() => {
	vi.mocked(exists).mockResolvedValue(true);
	vi.mocked(appDataDir).mockResolvedValue('/test-settings');
	vi.mocked(join).mockImplementation(async (...parts: string[]) => parts.join('/'));
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	globalState.settings.appVersion = '1.1.72';
	vi.spyOn(VersionService, 'getAppVersion').mockResolvedValue('1.1.72');
	vi.spyOn(globalState, 'getStyle').mockReturnValue(new Style({ id: 'font-size', value: 42 }));
	openProject();
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
	globalState.currentProject = null;
	globalState.settings = undefined;
});

test('edits both verse boundaries across surahs and rejects invalid or reversed ranges', async () => {
	const track = vi
		.spyOn(ProjectHistoryManager, 'track')
		.mockImplementation((_label, mutate) => mutate());
	vi.spyOn(VerseRange.prototype, 'toString').mockReturnValue('8:75 – 9:2');
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(1000, 2000, 8, 75, 0, 1, 'Verse', [], true, true),
		new SubtitleClip(2001, 3000, 9, 1, 0, 1, 'Verse', [], true, true),
		new SubtitleClip(3001, 4000, 9, 2, 0, 1, 'Verse', [], true, true)
	];
	Object.assign(globalState.getExportState, {
		exportRangeMode: 'verse',
		videoStartTime: 1000,
		videoEndTime: 4000
	});
	const component = render(ExportVideo);
	const { fromAyah, toAyah } = get(LL).aiVideo;
	const button = (label: string, verse: string) =>
		component.getByRole('button', { name: `${label} ${verse}`, exact: true });

	await button(fromAyah(), '8:75').click();
	const start = component.getByRole('textbox', { name: fromAyah(), exact: true });
	await expect.element(start).toHaveFocus();
	await expect.element(start).toHaveValue('8:75');
	await start.fill('9:1');
	await userEvent.keyboard('{Enter}');
	await expect.element(button(fromAyah(), '9:1')).toHaveFocus();
	expect(globalState.getExportState.videoStartTime).toBe(2001);

	await button(toAyah(), '9:2').click();
	const end = component.getByRole('textbox', { name: toAyah(), exact: true });
	for (const invalid of ['9:999', '8:75']) {
		await end.fill(invalid);
		await userEvent.keyboard('{Enter}');
		await expect.element(end).toHaveAttribute('aria-invalid', 'true');
		expect(globalState.getExportState.videoEndTime).toBe(4000);
	}
	await userEvent.keyboard('{Escape}');
	await expect.element(button(toAyah(), '9:2')).toHaveFocus();
	await button(toAyah(), '9:2').click();
	await end.fill('9:1');
	await userEvent.keyboard('{Enter}');
	await expect
		.element(component.getByRole('slider', { name: get(LL).export.endTime() }))
		.toHaveAttribute('aria-valuetext', '9:1');
	expect(globalState.getExportState.videoEndTime).toBe(3000);
	expect(track.mock.calls.map(([label]) => label)).toEqual([
		'set export verse range start',
		'set export verse range end'
	]);
});

test('persists promotion activation and position across projects and application restarts', async () => {
	const copy = get(LL).export;
	let component = render(ExportVideo);
	await component
		.getByRole('button', { name: get(LL).export.additionalOptions(), exact: false })
		.click();
	const enabled = component.getByRole('checkbox', {
		name: copy.addQuranCaptionPromotion(),
		exact: false
	});
	await expect.element(enabled).not.toBeChecked();
	expect(globalState.settings!.exportSettings.quranCaptionPromotionPosition).toBe('end');

	await enabled.click();
	const position = component.getByRole('combobox', { name: copy.quranCaptionPromotionPosition() });
	await position.selectOptions('start');
	await vi.waitFor(() => expect(writeTextFile).toHaveBeenCalledTimes(2));
	const [path, saved] = vi.mocked(writeTextFile).mock.calls.at(-1)!;
	expect(path).toBe('/test-settings/settings.json');
	expect(JSON.parse(saved).exportSettings).toMatchObject({
		includeQuranCaptionPromotion: true,
		quranCaptionPromotionPosition: 'start'
	});
	expect(globalState.getExportState.toJSON()).not.toHaveProperty('includeQuranCaptionPromotion');
	expect(globalState.getExportState.toJSON()).not.toHaveProperty('quranCaptionPromotionPosition');

	cleanup();
	openProject();
	component = render(ExportVideo);
	await component
		.getByRole('button', { name: get(LL).export.additionalOptions(), exact: false })
		.click();
	await expect
		.element(
			component.getByRole('checkbox', { name: copy.addQuranCaptionPromotion(), exact: false })
		)
		.toBeChecked();
	await expect
		.element(component.getByRole('combobox', { name: copy.quranCaptionPromotionPosition() }))
		.toHaveValue('start');

	vi.mocked(readTextFile).mockResolvedValue(saved);
	globalState.settings = undefined;
	await Settings.load();
	expect(globalState.settings!.exportSettings).toMatchObject({
		includeQuranCaptionPromotion: true,
		quranCaptionPromotionPosition: 'start'
	});
	await component
		.getByRole('checkbox', { name: copy.addQuranCaptionPromotion(), exact: false })
		.click();
	await vi.waitFor(() => expect(writeTextFile).toHaveBeenCalledTimes(3));
	expect(JSON.parse(vi.mocked(writeTextFile).mock.calls.at(-1)![1]).exportSettings).toMatchObject({
		includeQuranCaptionPromotion: false,
		quranCaptionPromotionPosition: 'start'
	});
});

test('defaults legacy settings to disabled and ignores old project-specific promotion choices', async () => {
	const saved = globalState.settings!.toJSON();
	const exportSettings = saved.exportSettings as Record<string, unknown>;
	delete exportSettings.includeQuranCaptionPromotion;
	delete exportSettings.quranCaptionPromotionPosition;
	vi.mocked(readTextFile).mockResolvedValue(JSON.stringify(saved));
	globalState.settings = undefined;
	await Settings.load();
	expect(globalState.settings!.exportSettings).toMatchObject({
		includeQuranCaptionPromotion: false,
		quranCaptionPromotionPosition: 'end'
	});
	globalState.currentProject!.projectEditorState.export = ExportState.fromJSON({
		includeQuranCaptionPromotion: true,
		quranCaptionPromotionPosition: 'start'
	}) as ExportState;
	const component = render(ExportVideo);
	await component
		.getByRole('button', { name: get(LL).export.additionalOptions(), exact: false })
		.click();
	await expect
		.element(
			component.getByRole('checkbox', {
				name: get(LL).export.addQuranCaptionPromotion(),
				exact: false
			})
		)
		.not.toBeChecked();
	expect(globalState.getExportState.toJSON()).not.toHaveProperty('includeQuranCaptionPromotion');
	expect(globalState.getExportState.toJSON()).not.toHaveProperty('quranCaptionPromotionPosition');
	expect(JSON.parse(vi.mocked(writeTextFile).mock.calls.at(-1)![1]).exportSettings).toMatchObject({
		includeQuranCaptionPromotion: false,
		quranCaptionPromotionPosition: 'end'
	});
});

test('uses subtitle duration when the audio track is empty', () => {
	vi.spyOn(ProjectHistoryManager, 'track').mockImplementation((_label, mutate) => mutate());
	vi.spyOn(VerseRange.prototype, 'toString').mockReturnValue('1:1');
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(1000, 4500, 1, 1, 0, 1, 'Verse', [], true, true)
	];

	render(ExportVideo);
	expect(globalState.getExportState.videoEndTime).toBe(4500);

	cleanup();
	globalState.getExportState.videoEndTime = 0;
	globalState.getAudioTrack.clips = [new AssetClip(500, 2500, 1)];

	render(ExportVideo);
	expect(globalState.getExportState.videoEndTime).toBe(2500);
});
