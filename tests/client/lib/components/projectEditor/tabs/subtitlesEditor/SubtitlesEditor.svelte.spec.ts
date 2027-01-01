import { page, userEvent } from 'vitest/browser';
import { formatKey } from '$lib/i18n/shortcutKey';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { ProjectTranslation } from '$lib/classes/translations/ProjectTranslation.svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { registerTimelineShortcuts } from '$lib/components/projectEditor/timeline/timelineShortcuts';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { tick } from 'svelte';
import '../../../../../../../src/app.css';

import SubtitlesList from '$lib/components/projectEditor/tabs/subtitlesEditor/SubtitlesList.svelte';
import SubtitlesWorkspace from '$lib/components/projectEditor/tabs/subtitlesEditor/SubtitlesWorkspace.svelte';

import { Quran } from '$lib/classes/quran/Quran';
import { ProjectEditorTabs, TrackType } from '$lib/classes/enums';
import { AssetTrack } from '$lib/classes/timeline/tracks';
import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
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
	const { addSubtitle } = workspace.component as unknown as ReturnType<typeof SubtitlesWorkspace>;
	const list = render(SubtitlesList, { onAddWords: addSubtitle });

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

	test('keeps the translation checkbox beside the minimum word count in a standard panel', async () => {
		const { list } = createRenderedFixture();
		list.container.style.width = '364px';
		const search = list.getByRole('button', { name: /Search text or verse/ });
		await search.click();
		await expect.element(list.getByRole('searchbox')).toHaveFocus();
		await list.getByRole('button', { name: 'Min words' }).click();
		const minimum = list
			.getByRole('spinbutton', { name: 'Min words' })
			.element()
			.getBoundingClientRect();
		const toggle = list.getByRole('checkbox', { name: 'Show translations in list' });
		const check = toggle.element().getBoundingClientRect();
		expect(check.left).toBeGreaterThan(minimum.right);
		expect(check.top).toBeLessThan(minimum.bottom);
	});

	test('confirms the displayed phrase with Enter, then returns to the next verse', async () => {
		const { clips, subtitleTrack, workspace, list, spies } = createRenderedFixture(1);
		const amin = new PredefinedSubtitleClip(0, 999, 'Amin');
		amin.needsReview = clips[1].needsReview = true;
		subtitleTrack.clips = [amin, clips[1]];
		await tick();
		await list.getByRole('button', { name: /Review flagged subtitles/ }).click();
		expect(workspace.container.querySelector('.phrase [lang="ar"]')?.textContent).toBe(amin.text);
		expect(workspace.container.querySelector('.word-button')).toBeNull();
		expect(workspace.container.querySelector('.caption-label')?.textContent).not.toContain('1:1');
		await userEvent.keyboard('{Enter}');
		expect(amin.hasBeenVerified).toBe(true);
		expect(subtitleTrack.clips[0]).toBe(amin);
		expect(spies.editSubtitle).not.toHaveBeenCalled();
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(clips[1]);
		await waitForEditorReady(workspace, clips[1].surah);
	});

	test('discards a skipped phrase and only replaces it on touch confirmation', async () => {
		const { subtitleTrack } = setupSubtitlesEditorProjectFixture({ initialSurah: 1 });
		const amin = new PredefinedSubtitleClip(0, 999, 'Amin');
		const other = new PredefinedSubtitleClip(1000, 1800, 'Other', 'Custom phrase');
		amin.needsReview = other.needsReview = true;
		subtitleTrack.clips = [amin, other];
		const workspace = render(SubtitlesWorkspace, { compact: true });
		const list = render(SubtitlesList);
		await list.getByRole('button', { name: /Review flagged subtitles/ }).click();
		await workspace.getByRole('button', { name: /Special phrases Amin/ }).click();
		await page.getByRole('menuitem', { name: 'Basmala' }).click();
		expect(subtitleTrack.clips[0]).toBe(amin);
		await workspace.getByRole('button', { name: 'Skip' }).click();
		expect(workspace.container.querySelector('.phrase [lang="ar"]')?.textContent).toBe(other.text);
		await workspace.getByRole('button', { name: 'Skip' }).click();
		expect(workspace.container.querySelector('.phrase [lang="ar"]')?.textContent).toBe(amin.text);
		await workspace.getByRole('button', { name: /Special phrases Amin/ }).click();
		await page.getByRole('menuitem', { name: 'Basmala' }).click();
		ProjectHistoryManager.ignore(() => {
			workspace.container.querySelector<HTMLButtonElement>('.guided-review .btn-accent')!.click();
		});
		await tick();
		expect(subtitleTrack.clips[0]).toMatchObject({
			predefinedSubtitleType: 'Basmala',
			id: amin.id,
			startTime: 0,
			endTime: 999
		});
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(other);
	});

	test('only applies verse words to a phrase after choosing Quran and confirming', async () => {
		const { workspace, list, subtitleTrack, spies } = createRenderedFixture(1);
		const amin = new PredefinedSubtitleClip(0, 999, 'Amin');
		amin.needsReview = true;
		subtitleTrack.clips = [amin];
		await tick();
		await list.getByRole('button', { name: /Review flagged subtitles/ }).click();
		await workspace.getByRole('button', { name: 'Quran', exact: true }).click();
		await waitForEditorReady(workspace, 1);
		await workspace.getByRole('button', { name: /Full verse/ }).click();
		expect(spies.editSubtitle).not.toHaveBeenCalled();
		await workspace.getByRole('button', { name: 'Confirm and continue' }).click();
		expect(spies.editSubtitle).toHaveBeenCalledWith(
			amin,
			expect.anything(),
			0,
			2,
			1,
			'low-confidence'
		);
	});

	test('keeps skipped passages yellow until an explicit review and supports resuming', async () => {
		const { clips, workspace, list } = createRenderedFixture();
		const play = vi.spyOn(globalState.getVideoPreviewState, 'playFrom');
		const saveSettings = vi.spyOn(Settings, 'save').mockResolvedValue();
		clips[0].needsReview = true;
		clips[1].needsCoverageReview = true;
		await tick();
		await list.getByRole('button', { name: /Review flagged subtitles/ }).click();
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(clips[0]);
		await workspace.getByRole('button', { name: 'Skip' }).click();
		expect(globalState.getTimelineState.cursorPosition).toBe(1000);
		expect(play.mock.calls).toEqual([[clips[0].startTime], [clips[1].startTime]]);
		const loop = workspace.getByRole('button', { name: /Loop passage/ });
		await loop.click();
		expect(globalState.settings!.persistentUiState.guidedReviewLoop).toBe(false);
		expect(saveSettings).toHaveBeenCalledTimes(1);
		expect(clips[0].hasBeenVerified).not.toBe(true);
		await workspace.getByRole('button', { name: 'Later' }).click();
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBeNull();
		await list.getByRole('button', { name: /Review flagged subtitles/ }).click();
		await expect.element(loop).toHaveAttribute('aria-pressed', 'false');
		expect(play).toHaveBeenCalledTimes(2);
		await loop.click();
		expect(globalState.settings!.persistentUiState.guidedReviewLoop).toBe(true);
		expect(play).toHaveBeenLastCalledWith(clips[0].startTime);
		await workspace.getByRole('button', { name: 'Confirm and continue' }).click();
		expect(clips[0].hasBeenVerified).toBe(true);
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(clips[1]);
		await expect.element(loop).toHaveAttribute('aria-pressed', 'true');
		expect(play).toHaveBeenLastCalledWith(clips[1].startTime);
		expect(saveSettings).toHaveBeenCalledTimes(2);
	});

	test('accepts confidence and coverage separately without requesting missing timings', async () => {
		const { clips, workspace, list } = createRenderedFixture();
		clips[0].needsReview = true;
		clips[0].needsWbwTimestampReview = true;
		clips[0].needsCoverageReview = true;
		await tick();
		await list.getByRole('button', { name: /Review flagged subtitles/ }).click();
		await workspace.getByRole('button', { name: /^Low confidence/ }).click();
		await workspace.getByRole('button', { name: /Accept .*Low confidence/ }).click();
		expect(clips[0].needsReview).toBe(false);
		expect(clips[0].needsWbwTimestampReview).toBe(true);
		expect(clips[0].hasBeenVerified).toBe(false);
		await workspace.getByRole('button', { name: 'Later' }).click();
		await list.getByRole('button', { name: /Review flagged subtitles/ }).click();
		await workspace.getByRole('button', { name: 'Confirm and continue' }).click();
		expect(clips[0].hasBeenVerified).toBe(true);
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBeNull();
	});

	test('routes Enter and Accept through the same guided queue', async () => {
		const { clips, workspace, spies, list } = createRenderedFixture();
		clips[0].needsReview = true;
		clips[0].needsWbwTimestampReview = true;
		clips[1].needsReview = true;
		clips[1].needsLongReview = true;
		clips[2].needsCoverageReview = true;
		await tick();
		await list.getByRole('button', { name: /Review flagged subtitles/ }).click();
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

	test('starts guided review from the mobile action bar and restores the inspector', async () => {
		const { clips } = setupSubtitlesEditorProjectFixture({ initialSurah: 1 });
		clips[0].needsCoverageReview = true;
		globalState.settings!.persistentUiState.guidedReviewLoop = false;
		const workspace = render(SubtitlesWorkspace, { compact: true, reviewCount: 1 });
		await workspace.getByRole('button', { name: 'Review 1' }).click();
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(clips[0]);
		await workspace.getByRole('button', { name: 'Confirm and continue' }).click();
		expect(clips[0].hasBeenVerified).toBe(true);
		await workspace.rerender({ reviewCount: 0 });
		await expect.element(workspace.getByRole('button', { name: 'Inspector' })).toBeVisible();
	});

	test('plays and previews the recitation before choosing how to add subtitles on mobile', async () => {
		setupSubtitlesEditorProjectFixture({ clips: [] });
		globalState.currentProject!.content.timeline.tracks.push(new AssetTrack(TrackType.Audio));
		const video = globalState.getVideoPreviewState;
		vi.spyOn(video, 'togglePlayPause').mockImplementation(() => {
			video.isPlaying = !video.isPlaying;
		});
		const workspace = render(SubtitlesWorkspace, { compact: true, welcome: true });
		const preview = workspace.getByRole('button', { name: /Video preview/i });
		await workspace.getByRole('button', { name: 'Play', exact: true }).click();
		expect(video.isPlaying).toBe(true);
		await preview.click();
		expect(workspace.container.querySelector('.welcome')).toBeNull();
		await workspace.getByRole('button', { name: 'Pause', exact: true }).click();
		expect(video.isPlaying).toBe(false);
		workspace.container.querySelector<HTMLButtonElement>('header button')!.click();
		await tick();
		expect(workspace.container.querySelector('.welcome')?.textContent).toContain(
			'Detect Quran verses with AI'
		);
		expect(globalState.getSubtitlesEditorState.workflowChosen).toBe(false);
	});

	test('loops a guided passage and submits the edited word range before moving on', async () => {
		const { clips, spies } = setupSubtitlesEditorProjectFixture({ initialSurah: 1 });
		// Exercer la vraie commande de correction, y compris ses indicateurs de révision.
		spies.editSubtitle.mockRestore();
		globalState.currentProject!.content.projectTranslation = new ProjectTranslation();
		globalState.currentProject!.detail.updateVerseRange = vi.fn();
		getProjectSession(globalState.currentProject!);
		const workspace = render(SubtitlesWorkspace, { compact: true, showPlaybackControls: true });
		await waitForEditorReady(workspace, 1);
		const list = render(SubtitlesList);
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
		await list.getByRole('button', { name: /Review flagged subtitles/ }).click();
		const loop = workspace.getByRole('button', { name: /Loop passage/ });
		await expect.element(loop).toHaveAttribute('aria-pressed', 'true');
		expect(video.isPlaying).toBe(true);
		for (const playing of [true, false]) {
			video.isPlaying = playing;
			globalState.getTimelineState.cursorPosition = clips[0].endTime;
			await tick();
			expect(globalState.getTimelineState.cursorPosition).toBe(clips[0].startTime);
		}
		expect(play.mock.calls).toEqual([[0], [0], [0]]);
		video.isPlaying = false;
		await tick();
		await expect.element(loop).toHaveAttribute('aria-pressed', 'true');
		video.isPlaying = true;
		vi.spyOn(Settings, 'save').mockResolvedValue();
		await loop.click();
		expect(video.isPlaying).toBe(false);
		await workspace.getByRole('button', { name: 'Select Next Word' }).click();
		await workspace.getByRole('button', { name: 'Confirm and continue' }).click();
		await vi.waitFor(() => expect(clips[0].hasBeenVerified).toBe(true));
		expect(clips[0].needsReview).toBe(true);
		expect(clips[0].endWordIndex).toBe(2);
		expect(globalState.getSubtitlesEditorState.editSubtitle?.id).toBe(clips[1].id);
		await expect.element(loop).toHaveAttribute('aria-pressed', 'false');
		expect(play).toHaveBeenCalledTimes(3);
		await workspace.getByRole('button', { name: 'Select Next Word' }).click();
		await userEvent.keyboard('{Enter}');
		await vi.waitFor(() => expect(clips[1].hasBeenVerified).toBe(true));
		expect(clips[1].needsCoverageReview).toBe(true);
		expect(clips[1].endWordIndex).toBe(1);
		expect(globalState.shared.guidedReviewId).toBeNull();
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
		await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
		await vi.waitFor(() => expect(editor.editSubtitle?.id).toBe(clips[1].id));
		expect(spies.editSubtitle).toHaveBeenCalledWith(
			clips[0],
			expect.anything(),
			0,
			2,
			1,
			undefined
		);
		expect(editor.pendingSplitEditNextId).toBeNull();
		expect([timeline.cursorPosition, timeline.zoom]).toEqual([517, 70]);
		await workspace.getByRole('button', { name: 'Select Next Word' }).click();
		await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
		await vi.waitFor(() => expect(editor.editSubtitle).toBeNull());
		expect(spies.editSubtitle).toHaveBeenCalledTimes(2);
	});

	test('shows the live subtitle range and rejects an end at or before the marked start', async () => {
		const { workspace } = createRenderedFixture(1);
		await waitForEditorReady(workspace, 1);
		globalState.getSubtitlesEditorState.markedSubtitleStart = 4000;
		const timeline = globalState.getTimelineState;
		for (const time of [3900, 4000]) {
			timeline.cursorPosition = time;
			await expect
				.element(workspace.getByText('End time must be greater than start time.'))
				.toBeVisible();
		}
		timeline.cursorPosition = 4560;
		await tick();
		const hint = workspace.container.querySelector('.hint')!;
		const range = hint.querySelector('bdi')!;
		expect(range.textContent).toBe('00:04.00 – 00:04.56');
		timeline.cursorPosition = 4999;
		await tick();
		expect(range.textContent).toBe('00:04.00 – 00:04.99');
		timeline.cursorPosition = 5000;
		await tick();
		expect(range.textContent).toBe('00:04.00 – 00:05.00');
		expect(hint.textContent).toContain('Select words and press Enter to create a subtitle.');
	});

	test('adds selected words or a predefined subtitle only after choosing a menu item', async () => {
		const { list, workspace, spies } = createRenderedFixture(1, 2);
		await waitForEditorReady(workspace, 1);
		globalState.getTimelineState.cursorPosition = 4000;
		globalState.getSubtitlesEditorState.endWordIndex = 1;
		const plus = list.getByRole('button', { name: 'New subtitle' });
		await plus.click();
		expect(spies.addSubtitle).not.toHaveBeenCalled();
		expect(globalState.getTimelineState.cursorPosition).toBe(4000);
		await page.getByRole('menuitem', { name: 'Add subtitle with selected words' }).click();
		await vi.waitFor(() =>
			expect(spies.addSubtitle).toHaveBeenCalledWith(
				expect.anything(),
				0,
				1,
				1,
				4000,
				undefined,
				expect.any(Function)
			)
		);
		globalState.getTimelineState.cursorPosition = 6000;
		await plus.click();
		await page.getByRole('menuitem', { name: 'Add predefined subtitles' }).click();
		expect(spies.addPredefinedSubtitle).not.toHaveBeenCalled();
		await page.getByRole('menuitem', { name: 'Add Basmala' }).click();
		expect(spies.addPredefinedSubtitle).toHaveBeenCalledWith('Basmala', 6000, 4000);
		expect(spies.addSubtitle).toHaveBeenCalledOnce();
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
		await workspace.getByRole('button', { name: /Full verse/ }).click();
		expect([editor.startWordIndex, editor.endWordIndex]).toEqual([0, 1]);
		await workspace.getByRole('button', { name: 'Set start' }).click();
		expect(editor.markedSubtitleStart).toBe(4000);
		globalState.getTimelineState.cursorPosition = 4500;
		await workspace.getByRole('button', { name: 'Add subtitle', exact: true }).click();
		await vi.waitFor(() =>
			expect(spies.addSubtitle).toHaveBeenCalledWith(
				expect.anything(),
				0,
				1,
				1,
				4500,
				4000,
				expect.any(Function)
			)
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

	test('opens Basmala next to Full verse on desktop and waits for confirmation', async () => {
		const { workspace, spies } = createRenderedFixture(1, 1);
		await waitForEditorReady(workspace, 1);
		globalState.getTimelineState.cursorPosition = 4000;
		const button = workspace.container.querySelector<HTMLButtonElement>('.range .full + .phrases')!;
		expect(button.checkVisibility()).toBe(true);
		button.click();
		await tick();
		expect(workspace.container.querySelector('.preset-button.selected')?.textContent).toContain(
			'Add Basmala'
		);
		expect(spies.addPredefinedSubtitle).not.toHaveBeenCalled();
		await workspace.getByRole('button', { name: 'Apply', exact: true }).click();
		expect(spies.addPredefinedSubtitle).toHaveBeenCalledWith('Basmala', 4000, undefined);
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
		await workspace.getByRole('button', { name: 'Actions', exact: true }).click();
		await workspace.getByRole('button', { name: /Special phrases/ }).click();
		const presets = workspace.container.querySelectorAll('.preset-button span:last-child');
		expect(presets.length).toBe(8);
		expect(workspace.container.querySelectorAll('.preset-button [lang=ar]')).toHaveLength(7);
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

	test('Enter applies a subtitle edit in the workspace', async () => {
		const { workspace, clips, spies } = createRenderedFixture(1, 1);
		globalState.currentProject!.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
		await waitForEditorReady(workspace, 1);

		globalState.getSubtitlesEditorState.editSubtitle = clips[0];
		await tick();
		await workspace.getByText('W1V1-2', { exact: true }).first().click();
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

		await vi.waitFor(() => expect(spies.editSubtitle).toHaveBeenCalledOnce());
		expect(spies.editSubtitle.mock.calls[0].slice(2)).toEqual([1, 1, 1, undefined]);
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBeNull();
	});

	test('wraps long translations without moving the Arabic words on desktop or mobile', async () => {
		const { workspace } = createRenderedFixture();
		await waitForEditorReady(workspace, 2);
		for (const compact of [false, true]) {
			await workspace.rerender({ compact });
			const word = workspace.container.querySelector<HTMLElement>('.word-button')!;
			const translation = word.querySelectorAll('p')[1];
			const width = word.offsetWidth;
			const height = translation.offsetHeight;
			translation.textContent = 'A much longer translation of this word '.repeat(5);
			expect(word.offsetWidth).toBe(width);
			expect(translation.offsetHeight).toBeGreaterThan(height);
			expect(translation.scrollWidth).toBeLessThanOrEqual(translation.clientWidth + 1);
			translation.textContent = 'Short';
		}
	});

	test('shows the saved surah on mount and updates the verse words after a new surah selection', async () => {
		const { workspace, list } = createRenderedFixture(2, 1);

		await waitForEditorReady(workspace, 2);

		await expect.element(workspace.getByPlaceholder('1')).toHaveValue(1);
		expect(list.container.querySelectorAll('[data-subtitle-id]')).toHaveLength(3);

		const verse = workspace.getByPlaceholder('1').element() as HTMLInputElement;
		verse.focus();
		expect(getComputedStyle(verse).appearance).toBe('textfield');
		await vi.waitFor(() => expect(getComputedStyle(verse).outlineWidth).toBe('1px'));
		const surahInput = workspace.getByRole('textbox');
		await surahInput.click();
		await expect.element(workspace.getByText('1. Al-Fatihah')).toBeVisible();
		const menu = workspace.container.querySelector<HTMLElement>('.autocomplete-dropdown')!;
		for (const option of menu.querySelectorAll('button')) {
			expect(option.offsetWidth).toBeGreaterThanOrEqual(menu.clientWidth - 1);
			expect(option.scrollHeight).toBeLessThanOrEqual(option.clientHeight + 1);
		}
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
		globalState.settings!.shortcuts.SUBTITLES_EDITOR.SPLIT_SUBTITLE.keys = ['ctrl+j'];
		const unregister = registerTimelineShortcuts(() => null);
		try {
			// Le projet léger de cette vue ne sérialise pas les snapshots d'historique.
			const menu = workspace.getByRole('button', { name: 'Actions', exact: true });
			await menu.click();
			const start = workspace.container.querySelector<HTMLElement>(
				'.playback-control-button-set-start'
			)!;
			const info = start.parentElement!.querySelector<HTMLElement>('.style-info-trigger')!;
			expect(getComputedStyle(info).opacity).toBe('0');
			await userEvent.hover(start);
			expect(getComputedStyle(info).opacity).toBe('1');
			await userEvent.hover(info);
			expect(
				start.parentElement!.querySelector('[role=tooltip]:popover-open')?.textContent
			).toContain('Set start time');
			for (const [label, key] of [
				['Set Subtitle Start Time', 'J'],
				['Set Subtitle End Time', 'M'],
				['Split by words', formatKey('ctrl+j')]
			]) {
				const button = workspace.getByRole('button', { name: label, exact: true }).element();
				expect(button.querySelector('small')?.textContent).toBe(key);
			}
			ProjectHistoryManager.ignore(() => {
				globalState.getTimelineState.cursorPosition = 1200;
				workspace.container
					.querySelector<HTMLButtonElement>('.playback-control-button-set-start')!
					.click();
				expect([clips[0].endTime, clips[1].startTime]).toEqual([1199, 1200]);
				globalState.getTimelineState.cursorPosition = 1400;
				document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
				expect([clips[0].endTime, clips[1].startTime]).toEqual([1399, 1400]);
			});
			await menu.click();
			ProjectHistoryManager.ignore(() => {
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

		const add = workspace.getByRole('button', { name: 'Add subtitle', exact: true });
		expect(add.element().getAttribute('title')).toContain('Enter');
		await add.click();
		await vi.waitFor(() => expect(spies.addSubtitle).toHaveBeenCalledOnce());
		await workspace.getByRole('button', { name: /Display options/i }).click();
		await workspace.getByRole('checkbox', { name: /Playback controls/i }).click();
		await expect
			.element(workspace.getByRole('checkbox', { name: /Show command descriptions/i }))
			.not.toBeInTheDocument();
		expect(globalState.settings!.persistentUiState.subtitlesPlaybackControlsCollapsed).toBe(true);
		expect(workspace.container.querySelector('.transport')).toBeNull();
		expect(saveSettings).toHaveBeenCalledOnce();
		const words = workspace.container.querySelector<HTMLElement>('.words-content')!;
		const before = parseFloat(getComputedStyle(words).fontSize);
		const arabic = words.querySelector<HTMLElement>('.word-button p')!;
		const padding = parseFloat(getComputedStyle(arabic).paddingInlineStart);
		expect(padding + 1).toBeCloseTo(before / 4, 1);
		await workspace.getByRole('button', { name: 'Zoom in', exact: true }).click();
		expect(parseFloat(getComputedStyle(words).fontSize)).toBeGreaterThan(before);
		await vi.waitFor(() =>
			expect(parseFloat(getComputedStyle(arabic).paddingInlineStart)).toBeGreaterThan(padding)
		);
		await workspace.getByRole('button', { name: 'Zoom out', exact: true }).click();
		expect(globalState.settings!.persistentUiState.subtitleWordScale).toBe(100);
	});
});
