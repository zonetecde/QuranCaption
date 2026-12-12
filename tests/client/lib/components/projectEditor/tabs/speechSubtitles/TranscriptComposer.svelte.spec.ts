import '../../../../../../../src/app.css';
import { page } from '@vitest/browser/context';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { tick } from 'svelte';
import { Project, ProjectContent, ProjectDetail, Timeline, TrackType } from '$lib/classes';
import { AssetTrack } from '$lib/classes/Track.svelte';
import { SpeechTrack } from '$lib/classes/tracks/SpeechTrack.svelte';
import Settings from '$lib/classes/Settings.svelte';
import { globalState } from '$lib/runes/main.svelte';
import {
	seedSubtitlesEditorQuranFixture,
	resetSubtitlesEditorProjectFixture
} from '../../../../../fixtures/subtitlesEditor/projectFixture';
import SubtitlesEditor from '$lib/components/projectEditor/tabs/speechSubtitles/SubtitlesEditor.svelte';
import { getProjectSession } from '$lib/editor/projectSession';
import { get } from 'svelte/store';

vi.mock('$lib/components/projectEditor/timeline/Timeline.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));
vi.mock('$lib/components/projectEditor/videoPreview/VideoPreview.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));

describe('speech transcript composer', () => {
	afterEach(() => {
		cleanup();
		resetSubtitlesEditorProjectFixture();
		vi.restoreAllMocks();
	});
	test.each([390, 1280])('creates and edits one mixed segment at width %i', async (width) => {
		await page.viewport(width, 800);
		loadLocale('en');
		setLocale('en');
		seedSubtitlesEditorQuranFixture();
		globalState.settings = new Settings();
		globalState.currentProject = new Project(
			new ProjectDetail('Lesson', 'Speaker', undefined, undefined, undefined, null, null, 'speech'),
			new ProjectContent(new Timeline([new SpeechTrack(), new AssetTrack(TrackType.Audio)]))
		);
		vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => undefined);
		globalState.getTimelineState.cursorPosition = 3000;
		const { history } = getProjectSession(globalState.currentProject);
		const unchanged = history.checkpoint();
		const editor = render(SubtitlesEditor);
		const root = editor.container.querySelector<HTMLElement>('.panels')!.parentElement!;
		root.style.height = '760px';
		await tick();
		expect(unchanged()).toBe(true);
		const ll = get(LL);
		await page.getByRole('textbox').fill('Opening ');
		if (width < 1024) {
			await page.getByRole('button', { name: ll.settings.settings(), exact: true }).click();
			await expect
				.element(page.getByRole('button', { name: /Automatic transcription/ }))
				.toBeVisible();
			await page.getByRole('button', { name: /arrow_back/ }).click();
			await page.viewport(844, 390);
			await page.viewport(390, 800);
			await expect.element(page.getByRole('textbox')).toHaveValue('Opening ');
		}

		await page.getByRole('button', { name: /Insert quotation/ }).click();
		await page.getByRole('textbox').nth(1).fill('Quote');
		await page.getByRole('button', { name: /Insert verse/ }).click();
		await page.getByRole('button', { name: 'W1V1-2', exact: true }).click();
		await page.getByRole('button', { name: 'Apply', exact: true }).first().click();
		await tick();
		const last = document.querySelector<HTMLTextAreaElement>('#transcript-text')!;
		if (width < 1024) await page.getByRole('button', { name: 'Apply', exact: true }).click();
		else last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await tick();
		expect(globalState.getSpeechClips).toHaveLength(1);
		const clip = globalState.getSpeechClips[0];
		expect(clip.text).toContain('{{Quote}}');
		expect(clip.text).toContain('{{1:1:2-2}}');
		expect(clip.endTime).toBe(3000);
		const beforeUndo = history.checkpoint();
		expect(history.undo()).toBe(true);
		expect(beforeUndo()).toBe(false);
		const beforeRedo = history.checkpoint();
		await tick();
		expect(beforeRedo()).toBe(true);
		expect(history.redo()).toBe(true);
		expect(beforeRedo()).toBe(false);
		const afterRedo = history.checkpoint();
		await tick();
		expect(afterRedo()).toBe(true);
		if (width < 1024) {
			await page
				.getByRole('button', { name: ll.editor.videoPreview() + ' · ' + ll.editor.subtitles() })
				.click();
		}
		vi.spyOn(globalState, 'getStyle').mockReturnValue({ value: 0 } as ReturnType<
			typeof globalState.getStyle
		>);
		root.querySelector<HTMLButtonElement>('[data-transcript-id]')!.click();
		await tick();
		await page.getByRole('textbox').first().fill('New start ');
		expect(clip.text).toContain('New start');
		expect(clip.text).toContain('{{1:1:2-2}}');
	});
});
