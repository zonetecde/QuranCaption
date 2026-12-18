import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from '@vitest/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Quran } from '$lib/classes/quran/Quran';
import Settings from '$lib/classes/settings/Settings.svelte';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { globalState } from '$lib/runes/globalState.svelte';
import { enterManualWordByWordEdit } from '$lib/services/translations/WbwHelper';
import WordTimings from '$lib/components/projectEditor/tabs/subtitlesEditor/WordTimings.svelte';
import tutorial from '../../../../../../fixtures/projects/1774428451900961.json?raw';
import '../../../../../../../src/app.css';

vi.mock('@tauri-apps/api/core', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/core')>()),
	invoke: async (command: string) =>
		command === 'get_audio_waveform'
			? Array.from({ length: 3000 }, (_, index) => (index % 10) / 10)
			: false,
	convertFileSrc: () => 'about:blank'
}));
vi.mock('@tauri-apps/api/event', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/event')>()),
	listen: async () => vi.fn()
}));

afterEach(() => {
	cleanup();
	globalState.currentProject = null;
	globalState.settings = undefined;
});

it.each([
	{ width: 1440, touch: false },
	{ width: 390, touch: true }
])(
	'marks and saves a phrase at width $width, with a single undo step',
	async ({ width, touch }) => {
		await page.viewport(width, 844);
		initializeClassRegistry();
		loadLocale('en');
		setLocale('en');
		await Quran.load();
		const project = decodeProject(JSON.parse(tutorial));
		globalState.settings = new Settings();
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
		const track = project.content.timeline.getRecitationTrack();
		const clip = track.clips.find(
			(item): item is SubtitleClip =>
				item instanceof SubtitleClip && item.endWordIndex - item.startWordIndex >= 2
		)!;
		clip.alignmentMetadata = null;
		const length = clip.endWordIndex - clip.startWordIndex + 1;
		const duration = clip.endTime - clip.startTime;
		const session = getProjectSession(project);
		const history = session.history;
		expect(await enterManualWordByWordEdit(clip)).toBe(true);
		const view = render(WordTimings);
		view.container.style.height = '100vh';
		await expect.element(view.getByRole('button', { name: /Mark word end/ })).toBeDisabled();
		for (let i = 1; i < length; i++) {
			project.projectEditorState.timeline.cursorPosition = Math.round(
				clip.startTime + (duration * i) / length
			);
			await expect.element(view.getByRole('button', { name: /Mark word end/ })).toBeEnabled();
			if (touch) await view.getByRole('button', { name: /Mark word end/ }).click();
			else await userEvent.keyboard('{Enter}');
		}
		expect(clip.alignmentMetadata).toBeNull();
		await view.getByRole('button', { name: 'Undo mark' }).click();
		await expect.element(view.getByRole('button', { name: /Mark word end/ })).toBeVisible();
		project.projectEditorState.timeline.cursorPosition = Math.round(
			clip.startTime + (duration * (length - 1)) / length
		);
		await view.getByRole('button', { name: /Mark word end/ }).click();
		await view.getByRole('button', { name: /Save timings/ }).click();
		expect(clip.wbwTimestampsManuallyEdited).toBe(true);
		expect((clip.alignmentMetadata as SubtitleClip['alignmentMetadata'])?.words).toHaveLength(
			length
		);
		expect(globalState.shared.wbwEdit.active).toBe(false);
		const reloaded = decodeProject(encodeProject(project));
		expect(
			reloaded.content.timeline.getRecitationTrack().clips.find((item) => item.id === clip.id)
		).toMatchObject({
			wbwTimestampsManuallyEdited: true
		});
		expect(history.undo()).toBe(true);
		expect(clip.alignmentMetadata).toBeNull();
		expect(history.redo()).toBe(true);
		expect((clip.alignmentMetadata as SubtitleClip['alignmentMetadata'])?.words).toHaveLength(
			length
		);
	}
);
