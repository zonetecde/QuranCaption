import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import { tick } from 'svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Quran } from '$lib/classes/quran/Quran';
import Settings from '$lib/classes/settings/Settings.svelte';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { globalState } from '$lib/runes/globalState.svelte';
import { enterManualWordByWordEdit } from '$lib/services/translations/WbwHelper';
import ModalManager from '$lib/components/modals/ModalManager';
import SubtitlesList from '$lib/components/projectEditor/tabs/subtitlesEditor/SubtitlesList.svelte';
import { handleRefetchWbwTimestamps } from '$lib/components/projectEditor/timeline/timelineActions';
import SubtitleClipMenu from '$lib/components/projectEditor/timeline/track/SubtitleClipMenu.svelte';
import WordTimingActions from '$lib/components/projectEditor/tabs/subtitlesEditor/WordTimingActions.svelte';
import { saveBeforeLeave } from '$lib/editor/session/saveBeforeLeave';
import Navigator from '$lib/components/projectEditor/Navigator.svelte';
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
	vi.restoreAllMocks();
	globalState.currentProject = null;
	globalState.settings = undefined;
});

it.each([false, true])(
	'restores the word gap and pending changes after an interrupted waveform drag (dirty: %s)',
	async (dirty) => {
		loadLocale('en');
		setLocale('en');
		const clip = new SpeechClip(0, 2000, 'one two', {}, false, null, {
			source: 'manual',
			timeFrom: 0,
			timeTo: 2,
			words: [
				{ word: 'one', start: 0, end: 1 },
				{ word: 'two', start: 1.2, end: 2 }
			]
		});
		const content = await ProjectContent.getDefaultProjectContent('speech');
		content.timeline.getSubtitleTrack().clips = [clip];
		const project = new Project(
			new ProjectDetail('Waveform', '', undefined, undefined, null, null, 'speech'),
			content
		);
		globalState.settings = new Settings();
		globalState.currentProject = project;
		const initial = clip.alignmentMetadata;
		expect(await enterManualWordByWordEdit(clip)).toBe(true);
		const { container } = render(WordTimings);
		container.style.height = '100vh';
		const cuts = container.querySelectorAll<HTMLButtonElement>('.cut');
		if (dirty) {
			cuts[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
			await tick();
		}
		const segments = container.querySelectorAll<HTMLElement>('.segment');
		const bounds = container.querySelector('.strip')!.getBoundingClientRect();
		expect(parseFloat(segments[1].style.left)).toBeCloseTo(60);
		const touch = { pointerType: 'touch', pointerId: 7, isPrimary: true, bubbles: true };
		cuts[1].dispatchEvent(
			new PointerEvent('pointerdown', { ...touch, clientX: bounds.left + bounds.width * 0.5 })
		);
		document.dispatchEvent(
			new PointerEvent('pointermove', { ...touch, clientX: bounds.left + bounds.width * 0.7 })
		);
		await tick();
		expect(parseFloat(segments[1].style.left)).toBeCloseTo(70);
		document.dispatchEvent(new PointerEvent('pointercancel', touch));
		await tick();

		expect.soft(parseFloat(segments[1].style.left)).toBeCloseTo(60);
		expect(parseFloat(cuts[1].style.left)).toBeCloseTo(50);
		expect(parseFloat(segments[0].style.left)).toBeCloseTo(dirty ? 2.5 : 0);
		expect(clip.alignmentMetadata).toEqual(initial);
		const confirm = vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(false);
		expect(await globalState.shared.wbwEdit.requestClose!()).toBe(!dirty);
		expect(confirm).toHaveBeenCalledTimes(dirty ? 1 : 0);
	}
);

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
		if (touch) {
			project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
			const menu = render(SubtitleClipMenu, {
				track,
				clip,
				layer: 'arabic',
				joined: false,
				editStyle: vi.fn(),
				editSubtitle: vi.fn()
			});
			await menu.getByText('Set word timings manually').click();
			await vi.waitFor(() => expect(globalState.shared.wbwEdit.clipId).toBe(clip.id));
			expect(project.projectEditorState.currentTab).toBe(ProjectEditorTabs.SubtitlesEditor);
			await menu.unmount();
		} else expect(await enterManualWordByWordEdit(clip)).toBe(true);
		const view = render(WordTimings);
		view.container.style.height = '100vh';
		await expect.element(view.getByRole('button', { name: /Mark word end/ })).toBeDisabled();
		const save = view.getByRole('button', { name: 'Save timings', exact: true });
		if (touch) await expect.element(save).toBeDisabled();
		for (let i = 1; i < length - 1; i++) {
			project.projectEditorState.timeline.cursorPosition = Math.round(
				clip.startTime + (duration * i) / length
			);
			await expect.element(view.getByRole('button', { name: /Mark word end/ })).toBeEnabled();
			if (touch) await view.getByRole('button', { name: /Mark word end/ }).click();
			else await userEvent.keyboard('{Enter}');
		}
		expect(clip.alignmentMetadata).toBeNull();
		const prompt = vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(false);
		const list = render(SubtitlesList, { compact: touch });
		const other = list.container.querySelector<HTMLButtonElement>(
			'[data-subtitle-id]:not([data-subtitle-id="' + clip.id + '"])'
		)!;
		other.click();
		await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
		expect(globalState.shared.wbwEdit.active).toBe(true);
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBe(clip);
		expect(await saveBeforeLeave(project)).toBe(false);
		expect(prompt).toHaveBeenCalledTimes(2);
		await userEvent.keyboard('{Escape}');
		await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(3));
		const navigation = render(Navigator);
		navigation.container.querySelector<HTMLButtonElement>('nav button')!.click();
		await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(4));
		expect(project.projectEditorState.currentTab).toBe(ProjectEditorTabs.SubtitlesEditor);
		expect(globalState.shared.wbwEdit.active).toBe(true);
		await view.getByRole('button', { name: 'Undo mark' }).click();
		await expect.element(view.getByRole('button', { name: /Mark word end/ })).toBeVisible();
		view.container.querySelector<HTMLButtonElement>('.play')!.click();
		for (let i = length - 2; i < length; i++) {
			project.projectEditorState.timeline.cursorPosition = Math.round(
				clip.startTime + (duration * i) / length
			);
			if (touch) await view.getByRole('button', { name: /Mark word end/ }).click();
			else await userEvent.keyboard('{Enter}');
		}
		expect(globalState.shared.wbwEdit.active).toBe(true);
		expect(clip.alignmentMetadata).toBeNull();
		if (touch) {
			await expect.element(save).toBeEnabled();
			await save.click();
		} else project.projectEditorState.timeline.cursorPosition = clip.endTime;
		await vi.waitFor(() => expect(clip.wbwTimestampsManuallyEdited).toBe(true));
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
		const saved = clip.alignmentMetadata as SubtitleClip['alignmentMetadata'];
		expect(saved?.words).toHaveLength(length);
		expect(saved?.words.at(-1)?.end).toBe(duration / 1000);
		if (touch) return;
		await view.unmount();
		expect(await enterManualWordByWordEdit(clip)).toBe(true);
		const reopened = render(WordTimings);
		const ruler = reopened.container.querySelector('.ruler')!.getBoundingClientRect();
		const slider = reopened.container.querySelector<HTMLInputElement>('.tempo input')!;
		const pause = vi.spyOn(project.projectEditorState.videoPreview, 'pauseAt');
		await userEvent.click(slider, { position: { x: ruler.width / 2, y: ruler.height / 2 } });
		expect(Math.abs(pause.mock.calls.at(-1)![0] - clip.startTime - duration / 2)).toBeLessThan(10);
		const cuts = reopened.container.querySelectorAll<HTMLButtonElement>('.cut');
		expect(cuts).toHaveLength(length + 1);
		for (const [index, fraction] of [
			[0, 0.05],
			[length, 0.95]
		]) {
			const clientX = ruler.left + ruler.width * fraction;
			cuts[index].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
			document.dispatchEvent(new PointerEvent('pointermove', { clientX }));
			document.dispatchEvent(new PointerEvent('pointerup', { clientX }));
			await vi.waitFor(() =>
				expect(parseFloat(cuts[index].style.left)).toBeCloseTo(fraction * 100)
			);
		}
		await expect
			.element(reopened.getByRole('button', { name: 'Save timings', exact: true }))
			.toBeVisible();
		cuts[0].click();
		const silence = Math.round(duration / (length + 1) / 2);
		project.projectEditorState.timeline.cursorPosition = clip.startTime + silence;
		await userEvent.keyboard('s');
		for (let i = 1; i < length; i++) {
			const offset = Math.round((duration * i) / (length + 1));
			project.projectEditorState.timeline.cursorPosition = clip.startTime + offset;
			await userEvent.keyboard('{Enter}');
			if (i < length - 1) {
				project.projectEditorState.timeline.cursorPosition += 1;
				await userEvent.keyboard('s');
				expect(globalState.shared.wbwEdit.active).toBe(true);
				expect(clip.alignmentMetadata).toBe(saved);
				expect(reopened.container.querySelectorAll('.word')[i].getAttribute('aria-pressed')).toBe(
					'true'
				);
			}
		}
		expect(globalState.shared.wbwEdit.active).toBe(true);
		const lastEnd = Math.round((duration * length) / (length + 1));
		project.projectEditorState.timeline.cursorPosition = clip.startTime + lastEnd;
		await userEvent.keyboard('s');
		expect(globalState.shared.wbwEdit.active).toBe(true);
		await userEvent.keyboard('{Enter}');
		expect(globalState.shared.wbwEdit.active).toBe(false);
		const timed = (clip.alignmentMetadata as SubtitleClip['alignmentMetadata'])!.words;
		const ends = Array.from(
			{ length: length - 1 },
			(_, i) => Math.round((duration * (i + 1)) / (length + 1)) / 1000
		);
		expect(timed.map((word) => word.start)).toEqual([silence / 1000, ...ends]);
		expect(timed.map((word) => word.end)).toEqual([...ends, lastEnd / 1000]);
		await reopened.unmount();
		expect(await enterManualWordByWordEdit(clip)).toBe(true);
		const retimed = render(WordTimings);
		const first = retimed.container.querySelector<HTMLElement>('.segment')!;
		expect(parseFloat(first.style.left)).toBeGreaterThan(0);
		project.projectEditorState.timeline.cursorPosition = clip.startTime + Math.floor(silence / 2);
		await userEvent.keyboard('{Enter}');
		expect(first.style.left).toBe('0%');
		await retimed.unmount();
		expect(history.undo()).toBe(true);
		expect(clip.alignmentMetadata).toEqual(saved);
	}
);

it.each(['shortcut', 'menu', 'inspector'])(
	'offers installation from %s for a stale Cloud mix',
	async (entry) => {
		initializeClassRegistry();
		loadLocale('en');
		setLocale('en');
		const project = decodeProject(JSON.parse(tutorial));
		globalState.settings = new Settings();
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
		const track = project.content.timeline.getRecitationTrack();
		const clip = track.clips.find((item): item is SubtitleClip => item instanceof SubtitleClip)!;
		clip.alignmentMetadata = null;
		clip.wbwTimestampsManuallyEdited = false;
		project.projectEditorState.timeline.cursorPosition = clip.startTime + 1;
		Object.assign(project.content.segmentationContext, {
			source: 'api',
			audioId: 'old',
			mix: { digest: 'different' }
		});
		const setup = vi.spyOn(ModalManager, 'localWordTimingSetup').mockResolvedValue(false);
		if (entry === 'shortcut') await handleRefetchWbwTimestamps();
		else if (entry === 'inspector') {
			const view = render(WordTimingActions, { clip });
			view.container.querySelector('button')!.click();
		} else {
			const view = render(SubtitleClipMenu, {
				track,
				clip,
				layer: 'arabic',
				joined: false,
				editStyle: vi.fn(),
				editSubtitle: vi.fn()
			});
			const action = Array.from(view.container.querySelectorAll('button')).find((el) =>
				el.textContent?.includes('auto_awesome')
			);
			expect(action).toBeDefined();
			action!.click();
		}
		await vi.waitFor(() => expect(setup).toHaveBeenCalledWith(project, true));
		expect(clip.alignmentMetadata).toBeNull();
	}
);
