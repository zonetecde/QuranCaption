import { page } from '@vitest/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { get } from 'svelte/store';
import { ProjectEditorTabs, SubtitleClip } from '$lib/classes';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';
import { Quran } from '$lib/classes/Quran';
import Settings from '$lib/classes/Settings.svelte';
import ProjectEditor from '$lib/components/projectEditor/ProjectEditor.svelte';
import { decodeProject } from '$lib/editor/projectFile';
import { getProjectSession } from '$lib/editor/projectSession';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/main.svelte';
import ExportFileService from '$lib/services/ExportFileService';
import ExportService from '$lib/services/ExportService';
import { ProjectService } from '$lib/services/ProjectService';

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('@tauri-apps/plugin-fs', async (load) => ({
	...(await load<typeof import('@tauri-apps/plugin-fs')>()),
	exists: async (path: string) => disk.has(path),
	mkdir: async (path: string) => {
		disk.set(path, '');
	},
	readTextFile: async (path: string) => disk.get(path),
	writeTextFile: async (path: string, value: string) => {
		disk.set(path, value);
	},
	rename: async (from: string, to: string) => {
		disk.set(to, disk.get(from)!);
		disk.delete(from);
	},
	remove: async (path: string) => {
		disk.delete(path);
	}
}));
vi.mock('@tauri-apps/api/path', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/path')>()),
	appDataDir: async () => '/test',
	join: async (...parts: string[]) => parts.join('/').replaceAll('//', '/')
}));
vi.mock('@tauri-apps/api/core', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn(async (command: string) =>
		command === 'get_audio_waveform' ? [0, 0.5, 0] : undefined
	),
	convertFileSrc: () => 'about:blank'
}));
vi.mock('@tauri-apps/api/event', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/event')>()),
	listen: async () => vi.fn()
}));
vi.mock('@tauri-apps/api/webview', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/webview')>()),
	getCurrentWebview: () => ({ onDragDropEvent: async () => vi.fn() })
}));
vi.mock('$lib/services/AnalyticsService', () => ({
	AnalyticsService: {
		trackProjectOpened: vi.fn(),
		trackEditorSectionViewed: vi.fn(),
		trackProjectEditingSessionCompleted: vi.fn(),
		trackSubtitlesExport: vi.fn()
	}
}));
vi.mock('$lib/components/projectEditor/videoPreview/VideoPreview.svelte', async () => ({
	default: (await import('../../../stubs/EmptyComponent.svelte')).default
}));

afterEach(() => {
	cleanup();
	globalState.currentProject = null;
	globalState.settings = undefined;
	globalState.userProjectsDetails = [];
	disk.clear();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it('edits one V4 project across five tabs, reopens it and exports Arabic and translated SRT', async () => {
	await page.viewport(1440, 900);
	const localFetch = window.fetch.bind(window);
	vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(input instanceof Request ? input.url : String(input), location.href);
		if (url.origin !== location.origin) throw new Error('External requests disabled');
		return localFetch(input, init);
	});
	initializeClassRegistry();
	loadLocale('en');
	setLocale('en');
	await Quran.load();
	await Quran.getSurah(1);
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue();
	vi.spyOn(ExportService, 'getExportFolder').mockResolvedValue('/test');
	const output = vi.spyOn(ExportFileService, 'saveTextFile').mockResolvedValue('/test/output.srt');
	const tutorial = await fetch('/tutorial/1774428451900961.json');
	const project = decodeProject(await tutorial.json());
	globalState.currentProject = project;
	project.projectEditorState.onboardingGuideDismissed = true;
	project.projectEditorState.export.selectedChoice = 'subtitles';
	const session = getProjectSession(project);
	const created = await ProjectService.createEmptyProject({ name: 'New project', reciter: 'Test' });
	const empty = await ProjectService.load(created.detail.id);
	expect(empty.content.videoStyle.styles.map((styles) => styles.target)).toEqual([
		'global',
		'arabic'
	]);
	expect(empty.content.timeline.tracks).toHaveLength(4);
	expect(globalState.currentProject).toBe(project);
	expect(session.history.canUndo).toBe(false);
	const editor = render(ProjectEditor);
	const buttons = editor.container.querySelectorAll<HTMLButtonElement>('.tab-button');
	expect(buttons.length).toBe(5);
	const tabs = [
		[ProjectEditorTabs.VideoEditor, 'video'],
		[ProjectEditorTabs.SubtitlesEditor, 'subtitles-left'],
		[ProjectEditorTabs.Translations, 'translations-left'],
		[ProjectEditorTabs.Style, 'style'],
		[ProjectEditorTabs.Export, 'export']
	] as const;
	const track = globalState.getSubtitleTrack;
	const clip = track.clips[1] as SubtitleClip;
	const count = track.clips.length;
	for (const [index, [tab, panel]] of tabs.entries()) {
		buttons[index].click();
		await tick();
		expect(buttons[index].classList.contains('active')).toBe(true);
		expect(editor.getByTestId(panel + '-panel-resizer').element()).toBeInTheDocument();
		expect(globalState.currentProject?.projectEditorState.currentTab).toBe(tab);
		expect(getProjectSession(globalState.currentProject!)).toBe(session);
		if (tab === ProjectEditorTabs.SubtitlesEditor) {
			globalState.getTimelineState.cursorPosition = 1410;
			vi.spyOn(project.content.projectTranslation, 'downloadVerseTranslation').mockResolvedValue(
				'In the name of Allah'
			);
			expect(await track.splitSubtitle(clip.id)).toBe(true);
			expect(track.clips).toHaveLength(count + 1);
			window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'z' }));
			expect(track.clips).toHaveLength(count);
			window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'y' }));
		}
		if (index > 0) expect(track.clips).toHaveLength(count + 1);
	}
	const right = track.clips[2] as SubtitleClip;
	await ProjectService.saveAndIndex(project);
	expect(session.history.dirty).toBe(false);
	await editor.unmount();
	globalState.currentProject = null;
	const reopened = await ProjectService.load(project.detail.id);
	globalState.currentProject = reopened;
	expect(getProjectSession(reopened)).not.toBe(session);
	expect(reopened.projectEditorState.currentTab).toBe(ProjectEditorTabs.Export);
	expect(globalState.getSubtitleTrack.clips[2]).toMatchObject({
		id: right.id,
		text: right.text,
		startTime: right.startTime
	});
	const restored = render(ProjectEditor);
	const edition = reopened.content.projectTranslation.addedTranslationEditions[0].name;
	const include = restored.container.querySelector<HTMLInputElement>('#include-' + edition)!;
	if (!include.checked) include.click();
	await tick();
	expect(globalState.settings.subtitleExportSettings.includedTarget[edition]).toBe(true);
	expect(
		(globalState.getSubtitleTrack.clips[1] as SubtitleClip).getTranslation(edition).text
	).toContain('In the Name');
	await restored
		.getByRole('button', { name: get(LL).export.exportSubtitlesButton(), exact: true })
		.click();
	await expect.poll(() => output.mock.calls.length).toBe(1);
	const [name, srt] = output.mock.calls[0];
	expect(name).toMatch(/\.srt$/);
	expect(srt).toMatch(/[\u0600-\u06ff]/);
	expect(srt).toContain('In the Name');
	expect(srt).toMatch(/00:00:01,410/);
}, 20000);
