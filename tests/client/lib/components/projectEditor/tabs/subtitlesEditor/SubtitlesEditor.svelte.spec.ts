import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { registerTimelineShortcuts } from '$lib/components/projectEditor/timeline/timelineShortcuts';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { tick } from 'svelte';

import SubtitlesList from '$lib/components/projectEditor/tabs/subtitlesEditor/SubtitlesList.svelte';
import SubtitlesWorkspace from '$lib/components/projectEditor/tabs/subtitlesEditor/SubtitlesWorkspace.svelte';
import QuickTimelineEditorOverlay from '$lib/components/projectEditor/timeline/QuickTimelineEditorOverlay.svelte';

import { Quran } from '$lib/classes/quran/Quran';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import ShortcutService from '$lib/services/shortcuts/ShortcutService';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	resetSubtitlesEditorProjectFixture,
	setupSubtitlesEditorProjectFixture,
	seedSubtitlesEditorQuranFixture
} from '../../../../../fixtures/subtitlesEditor/projectFixture';

vi.mock('svelte-5-french-toast', () => ({
	default: {
		error: vi.fn(),
		info: vi.fn(),
		success: vi.fn(),
		warning: vi.fn()
	}
}));

function createRenderedFixture(
	initialSurah: number = 2,
	initialVerse: number = 1,
	showPlaybackControls: boolean = false
) {
	const fixture = setupSubtitlesEditorProjectFixture({ initialSurah, initialVerse });
	const workspace = render(SubtitlesWorkspace, { showPlaybackControls });
	const list = render(SubtitlesList);

	return { ...fixture, workspace, list };
}

type SubtitleEditorFixture = ReturnType<typeof createRenderedFixture>;

async function waitForEditorReady(workspace: SubtitleEditorFixture['workspace'], surahId: number) {
	const surahName = Quran.getSurahsNames().find((surah) => surah.id === surahId)?.transliteration;
	if (!surahName) {
		throw new Error(`Missing surah ${surahId} in the test Quran fixture.`);
	}

	await expect.element(workspace.getByRole('textbox')).toHaveValue(`${surahId}. ${surahName}`);
	await tick();
}

describe('Subtitles editor workflow', () => {
	beforeEach(() => {
		loadLocale('en');
		setLocale('en');
		seedSubtitlesEditorQuranFixture();
		ShortcutService.init();
	});

	afterEach(() => {
		cleanup();
		ShortcutService.cleanup();
		vi.restoreAllMocks();
		resetSubtitlesEditorProjectFixture();
	});

	test('keeps skipped passages yellow until an explicit review and supports resuming', async () => {
		const { clips, workspace } = createRenderedFixture();
		clips[0].needsReview = true;
		clips[1].needsCoverageReview = true;
		await tick();
		await workspace.getByRole('button', { name: /Review now/ }).click();
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(clips[0]);
		await workspace.getByRole('button', { name: 'Skip' }).click();
		expect(globalState.getTimelineState.cursorPosition).toBe(1000);
		expect(clips[0].hasBeenVerified).not.toBe(true);
		await workspace.getByRole('button', { name: 'Later' }).click();
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBeNull();
		await workspace.getByRole('button', { name: /Review now/ }).click();
		await workspace.getByRole('button', { name: 'Confirm and continue' }).click();
		expect(clips[0].hasBeenVerified).toBe(true);
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(clips[1]);
	});

	test('accepts confidence and coverage separately without requesting missing timings', async () => {
		const { clips, workspace } = createRenderedFixture();
		clips[0].needsReview = true;
		clips[0].needsWbwTimestampReview = true;
		clips[0].needsCoverageReview = true;
		await tick();
		await workspace.getByRole('button', { name: /Review now/ }).click();
		await workspace.getByRole('button', { name: /^Low confidence/ }).click();
		await workspace.getByRole('button', { name: /Accept .*Low confidence/ }).click();
		expect(clips[0].needsReview).toBe(false);
		expect(clips[0].needsWbwTimestampReview).toBe(true);
		expect(clips[0].hasBeenVerified).toBe(false);
		await workspace.getByRole('button', { name: 'Later' }).click();
		await workspace.getByRole('button', { name: /Review now/ }).click();
		await workspace.getByRole('button', { name: 'Confirm and continue' }).click();
		expect(clips[0].hasBeenVerified).toBe(true);
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBeNull();
	});

	test('routes Enter and Accept through the same guided queue', async () => {
		const { clips, workspace, spies } = createRenderedFixture();
		clips[0].needsReview = true;
		clips[0].needsWbwTimestampReview = true;
		clips[1].needsReview = true;
		clips[1].needsLongReview = true;
		clips[2].needsCoverageReview = true;
		await tick();
		await workspace.getByRole('button', { name: /Review now/ }).click();
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await tick();
		expect(clips[0].hasBeenVerified).toBe(true);
		expect(spies.editSubtitle).not.toHaveBeenCalled();
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(clips[1]);
		await workspace.getByRole('button', { name: /Accept .*Low confidence/ }).click();
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(clips[1]);
		await workspace.getByRole('button', { name: 'Confirm and continue' }).click();
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(clips[2]);
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		await tick();
		expect(globalState.shared.guidedReviewId).toBeNull();
		expect(clips[2].hasBeenVerified).toBe(false);
	});

	test('loops a guided passage and submits the edited word range before moving on', async () => {
		const { clips, spies } = setupSubtitlesEditorProjectFixture({ initialSurah: 1 });
		const workspace = render(SubtitlesWorkspace, { compact: true, showPlaybackControls: true });
		await waitForEditorReady(workspace, 1);
		const video = globalState.getVideoPreviewState;
		const play = vi.spyOn(video, 'playFrom').mockImplementation(() => {
			video.isPlaying = true;
		});
		vi.spyOn(video, 'togglePlayPause').mockImplementation(() => {
			video.isPlaying = !video.isPlaying;
		});
		clips[0].needsReview = true;
		clips[1].needsCoverageReview = true;
		await tick();
		await workspace.getByRole('button', { name: /Review now/ }).click();
		await workspace.getByRole('button', { name: /Loop passage/ }).click();
		expect(video.isPlaying).toBe(true);
		for (const playing of [true, false]) {
			video.isPlaying = playing;
			globalState.getTimelineState.cursorPosition = clips[0].endTime;
			await tick();
			expect(globalState.getTimelineState.cursorPosition).toBe(clips[0].startTime);
		}
		expect(play.mock.calls).toEqual([[0], [0], [0]]);
		await workspace.getByRole('button', { name: /Loop passage/ }).click();
		await workspace.getByRole('button', { name: 'Select Next Word' }).click();
		await workspace.getByRole('button', { name: 'Confirm and continue' }).click();
		await vi.waitFor(() =>
			expect(spies.editSubtitle).toHaveBeenCalledWith(clips[0], expect.anything(), 0, 2, 1)
		);
		expect(globalState.getSubtitlesEditorState.editSubtitle?.id).toBe(clips[1].id);
	});

	test('keeps the selection and advances a pending split across compact and desktop controls', async () => {
		const { clips, spies } = setupSubtitlesEditorProjectFixture({ initialSurah: 1 });
		const workspace = render(SubtitlesWorkspace, { compact: true, showPlaybackControls: true });
		await waitForEditorReady(workspace, 1);
		const editor = globalState.getSubtitlesEditorState;
		const timeline = globalState.getTimelineState;
		editor.editSubtitle = clips[0];
		editor.pendingSplitEditNextId = clips[1].id;
		timeline.cursorPosition = 517;
		timeline.zoom = 70;
		await tick();
		const content = workspace.container.querySelector('.words-content');
		await workspace.getByRole('button', { name: 'Select Next Word' }).click();
		expect(editor.endWordIndex).toBe(2);
		await workspace.rerender({ compact: false });
		expect(workspace.container.querySelector('.words-content')).toBe(content);
		expect([editor.startWordIndex, editor.endWordIndex]).toEqual([0, 2]);
		expect(editor.editSubtitle?.id).toBe(clips[0].id);
		expect(editor.pendingSplitEditNextId).toBe(clips[1].id);
		await workspace.rerender({ compact: true });
		await workspace.getByRole('button', { name: 'Apply', exact: true }).click();
		await vi.waitFor(() => expect(editor.editSubtitle?.id).toBe(clips[1].id));
		expect(spies.editSubtitle).toHaveBeenCalledWith(clips[0], expect.anything(), 0, 2, 1);
		expect(editor.pendingSplitEditNextId).toBeNull();
		expect([timeline.cursorPosition, timeline.zoom]).toEqual([517, 70]);
		await workspace.getByRole('button', { name: 'Apply', exact: true }).click();
		await vi.waitFor(() => expect(editor.editSubtitle).toBeNull());
		expect(spies.editSubtitle).toHaveBeenCalledTimes(2);
	});

	test('reaches verse navigation, selection, creation and custom text without a keyboard', async () => {
		const { spies } = setupSubtitlesEditorProjectFixture({
			initialSurah: 1,
			timelineCursorPosition: 4000
		});
		const workspace = render(SubtitlesWorkspace, { compact: true, showPlaybackControls: true });
		await waitForEditorReady(workspace, 1);
		const editor = globalState.getSubtitlesEditorState;
		await workspace.getByRole('button', { name: /Next · / }).click();
		expect(editor.selectedVerse).toBe(2);
		await workspace.getByRole('button', { name: 'Actions', exact: true }).click();
		await workspace.getByRole('button', { name: 'Select All Words' }).click();
		expect([editor.startWordIndex, editor.endWordIndex]).toEqual([0, 1]);
		await workspace.getByRole('button', { name: 'Start of next subtitle' }).click();
		expect(editor.markedSubtitleStart).toBe(4000);
		globalState.getTimelineState.cursorPosition = 4500;
		await workspace.getByRole('button', { name: 'Add Subtitle', exact: true }).click();
		await vi.waitFor(() =>
			expect(spies.addSubtitle).toHaveBeenCalledWith(expect.anything(), 0, 1, 1, 4500, 4000)
		);
		expect([editor.selectedSurah, editor.selectedVerse]).toEqual([2, 1]);
		await workspace.getByRole('button', { name: 'Actions', exact: true }).click();
		await workspace.getByRole('button', { name: 'Add Custom Text Clip' }).click();
		expect(spies.addCustomClip).not.toHaveBeenCalled();
		const text = workspace.getByRole('textbox', { name: 'Custom Text' });
		await text.fill('Line one\nLine two');
		await workspace.getByRole('button', { name: 'Confirm', exact: true }).click();
		await vi.waitFor(() =>
			expect(spies.addCustomClip).toHaveBeenCalledWith(2999, 4500, 'Line one\nLine two')
		);
	});

	test('uses the remapped preset to replace the edited subtitle instead of inserting one', async () => {
		const { workspace, clips, subtitleTrack, spies } = createRenderedFixture(1, 1);
		await waitForEditorReady(workspace, 1);
		globalState.settings!.shortcuts.PREDEFINED_SUBTITLES.ADD_BASMALA.keys = ['alt+b'];
		globalState.getSubtitlesEditorState.editSubtitle = clips[0];
		await tick();
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
		expect(globalState.getSubtitlesEditorState.editSubtitle?.id).toBe(clips[0].id);
		ProjectHistoryManager.ignore(() => {
			document.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'b', altKey: true, bubbles: true })
			);
		});
		expect(subtitleTrack.clips[0]).toMatchObject({ predefinedSubtitleType: 'Basmala' });
		expect(spies.addPredefinedSubtitle).not.toHaveBeenCalled();
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBeNull();
	});

	test('applies a preset to the edited half and continues with the next half', async () => {
		const { clips, subtitleTrack } = setupSubtitlesEditorProjectFixture({ initialSurah: 1 });
		const workspace = render(SubtitlesWorkspace, { compact: true, showPlaybackControls: true });
		const editor = globalState.getSubtitlesEditorState;
		await waitForEditorReady(workspace, 1);
		editor.editSubtitle = clips[0];
		editor.pendingSplitEditNextId = clips[1].id;
		await tick();
		await workspace.getByText('dashboard_customize', { exact: true }).click();
		const presets = workspace.container.querySelectorAll('.preset-button span:last-child');
		expect(presets.length).toBe(8);
		for (const preset of presets) expect(preset.textContent?.trim()).toBeTruthy();
		await workspace.getByText('Add Basmala', { exact: true }).click();
		ProjectHistoryManager.ignore(() => {
			workspace.container
				.querySelector<HTMLButtonElement>('.preset-action-button-primary')!
				.click();
		});
		await tick();
		expect(subtitleTrack.clips[0]).toMatchObject({
			predefinedSubtitleType: 'Basmala',
			startTime: 0,
			endTime: 999
		});
		expect(editor.editSubtitle?.id).toBe(clips[1].id);
		expect(editor.pendingSplitEditNextId).toBeNull();
		expect(workspace.container.querySelector('.preset-picker')).toBeNull();
	});

	test('centers a paused subtitle beyond the first list page only when the panel opens', async () => {
		const clips = Array.from(
			{ length: 94 },
			(_, i) => new SubtitleClip(i * 1000, i * 1000 + 999, 1, 1, 0, 1, `Clip ${i}`, [], true, false)
		);
		setupSubtitlesEditorProjectFixture({ clips, timelineCursorPosition: 87200 });
		const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
		const list = render(SubtitlesList, { compact: true, active: false });
		await tick();
		expect(scroll).not.toHaveBeenCalled();
		await list.rerender({ active: true });
		await vi.waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
		expect(scroll.mock.contexts[0]).toBe(
			list.container.querySelector(`[data-subtitle-id="${clips[87].id}"]`)
		);
	});

	test('Enter still applies a subtitle edit after closing the quick timeline editor', async () => {
		const { workspace, clips, spies } = createRenderedFixture(1, 1);
		globalState.currentProject!.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
		await waitForEditorReady(workspace, 1);

		globalState.openQuickTimelineEditor(clips[0].id, 'subtitle');
		const overlay = render(QuickTimelineEditorOverlay);
		await tick();
		globalState.closeQuickTimelineEditor();
		overlay.unmount();
		await tick();

		globalState.getSubtitlesEditorState.editSubtitle = clips[0];
		await tick();
		await workspace.getByText('W1V1-2', { exact: true }).first().click();
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

		await vi.waitFor(() => expect(spies.editSubtitle).toHaveBeenCalledOnce());
		expect(spies.editSubtitle.mock.calls[0].slice(2)).toEqual([1, 1, 1]);
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBeNull();
	});

	test('shows the saved surah on mount and updates the verse words after a new surah selection', async () => {
		const { workspace, list } = createRenderedFixture(2, 1);

		await waitForEditorReady(workspace, 2);

		await expect.element(workspace.getByPlaceholder('1')).toHaveValue(1);
		expect(list.container.querySelectorAll('[data-subtitle-id]')).toHaveLength(3);

		const surahInput = workspace.getByRole('textbox');
		await surahInput.fill('1');
		await expect.element(workspace.getByText('1. Al-Fatihah')).toBeVisible();
		await workspace.getByText('1. Al-Fatihah').click();

		await expect.element(surahInput).toHaveValue('1. Al-Fatihah');
		expect(document.activeElement).not.toBe(
			workspace.container.querySelector('input[type="text"]')
		);
		await expect.element(workspace.getByPlaceholder('1')).toHaveValue(1);
		await expect.element(workspace.getByText('W1V1-1', { exact: true }).first()).toBeVisible();

		const verseInput = workspace.getByPlaceholder('1');
		await verseInput.fill('2');
		await expect.element(verseInput).toHaveValue(2);
		await expect.element(workspace.getByText('W1V2-1', { exact: true }).first()).toBeVisible();
		await expect.element(workspace.getByText('W1V2-2', { exact: true }).first()).toBeVisible();
	});

	test('clicking an added subtitle syncs the selected verse and word range', async () => {
		const { workspace, list, clips } = createRenderedFixture(1, 1);

		await waitForEditorReady(workspace, 1);

		const targetClip = clips[2];
		const targetSubtitle = list.container.querySelector(
			`[data-subtitle-id="${targetClip.id}"]`
		) as HTMLElement | null;

		expect(targetSubtitle).not.toBeNull();
		targetSubtitle!.click();
		await tick();

		await expect.element(workspace.getByRole('textbox')).toHaveValue('2. Al-Baqarah');
		await expect.element(workspace.getByPlaceholder('1')).toHaveValue(2);

		const selectedWords = Array.from(workspace.container.querySelectorAll('.word-selected')).map(
			(node) => node.textContent?.replace(/\s+/g, ' ').trim()
		);

		expect(selectedWords).toHaveLength(2);
		expect(selectedWords.join(' ')).toContain('W2V2-2');
		expect(selectedWords.join(' ')).toContain('W2V2-3');
	});

	test('uses the same boundaries from the playback controls and the timeline keyboard', async () => {
		const { workspace, clips, spies } = createRenderedFixture(1, 1, true);
		await waitForEditorReady(workspace, 1);
		globalState.settings!.shortcuts.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_START.keys = ['J'];
		const unregister = registerTimelineShortcuts(() => null);
		try {
			// Le projet léger de cette vue ne sérialise pas les snapshots d'historique.
			ProjectHistoryManager.ignore(() => {
				globalState.getTimelineState.cursorPosition = 1200;
				workspace.container
					.querySelector<HTMLButtonElement>('.playback-control-button-set-start')!
					.click();
				expect([clips[0].endTime, clips[1].startTime]).toEqual([1199, 1200]);
				globalState.getTimelineState.cursorPosition = 1400;
				document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
				expect([clips[0].endTime, clips[1].startTime]).toEqual([1399, 1400]);
				globalState.getTimelineState.cursorPosition = 3400;
				workspace.container
					.querySelector<HTMLButtonElement>('.playback-control-button-set-end')!
					.click();
				expect(clips[2].endTime).toBe(3400);
				expect(spies.updateVideoDetailAttributes).toHaveBeenCalledTimes(3);
			});
		} finally {
			unregister?.();
		}
	});

	test('adds subtitles from the player controls and persists their collapsed state', async () => {
		const saveSettings = vi.spyOn(Settings, 'save').mockResolvedValue();
		const { workspace, spies } = createRenderedFixture(1, 1, true);
		globalState.getTimelineState.cursorPosition = 4000;

		await waitForEditorReady(workspace, 1);

		const addSubtitleButton = workspace.container.querySelector(
			'.playback-control-button-confirm'
		) as HTMLButtonElement;
		expect(workspace.container.querySelector('.words-content')!.classList).toContain(
			'playback-controls-expanded'
		);
		expect(addSubtitleButton.getAttribute('data-help')).toContain('Enter');
		addSubtitleButton.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
		await tick();
		const controlDescription = workspace.container.querySelector(
			'[data-tour-id="subtitles-control-description"]'
		)!;
		expect(controlDescription.classList).toContain('active');
		expect(controlDescription.textContent).toContain('Enter');
		const helpButton = workspace.container.querySelector('[data-tour-id="subtitles-help-button"]')!;
		helpButton.dispatchEvent(new MouseEvent('mouseenter'));
		await tick();
		expect(workspace.container.querySelector('.subtitles-workspace')!.classList).not.toContain(
			'control-help-active'
		);
		const commandHelpToggle = workspace.container.querySelector(
			'[data-tour-id="subtitles-command-help-toggle"]'
		) as HTMLButtonElement;
		commandHelpToggle.click();
		await tick();
		expect(workspace.container.querySelector('.subtitles-workspace')!.classList).toContain(
			'control-help-active'
		);
		commandHelpToggle.click();
		await tick();
		addSubtitleButton.click();
		await vi.waitFor(() => expect(spies.addSubtitle).toHaveBeenCalledOnce());

		(workspace.container.querySelector('.controls-notch-handle') as HTMLButtonElement).click();
		await tick();

		expect(globalState.settings!.persistentUiState.subtitlesPlaybackControlsCollapsed).toBe(true);
		expect(workspace.container.querySelector('.playback-controls')).toBeNull();
		expect(workspace.container.querySelector('.words-content')!.classList).not.toContain(
			'playback-controls-expanded'
		);
		expect(saveSettings).toHaveBeenCalledOnce();
	});
});
