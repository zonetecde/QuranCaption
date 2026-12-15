import { textPart, citationPart, quranPart } from '$lib/core/speechParts';
import '../../../../../src/app.css';
import { Edition } from '$lib/classes/translations/Edition';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
import Exporter from '$lib/services/export/Exporter';
import { generateSubtitlesJson } from '$lib/services/export/subtitleContent';
import CreateProjectModal from '$lib/components/home/modals/CreateProjectModal.svelte';
import { page } from '@vitest/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { get } from 'svelte/store';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Quran } from '$lib/classes/quran/Quran';
import Settings from '$lib/classes/settings/Settings.svelte';
import ProjectEditor from '$lib/components/projectEditor/ProjectEditor.svelte';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/globalState.svelte';
import ExportFileService from '$lib/services/export/ExportFileService';
import ExportService from '$lib/services/export/ExportService';
import { ProjectService } from '$lib/services/project/ProjectService';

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
vi.mock('$lib/services/app/DiscordService', () => ({
	discordService: { setEditingState: vi.fn(), setIdleState: vi.fn() }
}));
vi.mock('$lib/services/app/AnalyticsService', () => ({
	AnalyticsService: {
		trackProjectOpened: vi.fn(),
		trackProjectCreated: vi.fn(),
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

/** Configure les ressources locales et bloque tout trafic externe. @returns {Promise<ReturnType<typeof vi.spyOn>>} Espion de sortie des sous-titres. */
async function prepareEditor() {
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
	return output;
}
it('edits one V4 project across five tabs, reopens it and exports Arabic and translated SRT', async () => {
	await page.viewport(1440, 900);
	const output = await prepareEditor();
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
	const track = globalState.getRecitationTrack;
	const clip = track.getCurrentClip(1410) as SubtitleClip;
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
			expect(await track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition)).toBe(
				true
			);
			expect(track.clips).toHaveLength(count + 1);
			window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'z' }));
			expect(track.clips).toHaveLength(count);
			window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'y' }));
		}
		if (index > 0) expect(track.clips).toHaveLength(count + 1);
	}
	const right = track.clips[1] as SubtitleClip;
	await ProjectService.saveAndIndex(project);
	expect(session.history.dirty).toBe(false);
	await editor.unmount();
	globalState.currentProject = null;
	const reopened = await ProjectService.load(project.detail.id);
	globalState.currentProject = reopened;
	expect(getProjectSession(reopened)).not.toBe(session);
	expect(reopened.projectEditorState.currentTab).toBe(ProjectEditorTabs.Export);
	expect(globalState.getSubtitleTrack.getClipById(right.id)).toMatchObject({
		id: right.id,
		text: right.text,
		startTime: right.startTime
	});
	const restored = render(ProjectEditor);
	const edition = reopened.content.projectTranslation.addedTranslationEditions[0].name;
	const include = restored.container.querySelector<HTMLInputElement>('#include-' + edition)!;
	if (!include.checked) include.click();
	await tick();
	expect(globalState.settings!.subtitleExportSettings.includedTarget[edition]).toBe(true);
	expect(
		(globalState.getSubtitleTrack.getClipById(clip.id) as SubtitleClip).getTranslation(edition).text
	).toContain('In the Name');
	await restored
		.getByRole('button', { name: get(LL).export.exportSubtitlesHeading(), exact: true })
		.click();
	await expect.poll(() => output.mock.calls.length).toBe(1);
	const [name, srt] = output.mock.calls[0];
	expect(name).toMatch(/\.srt$/);
	expect(srt).toMatch(/[\u0600-\u06ff]/);
	expect(srt).toContain('In the Name');
	expect(srt).toMatch(/00:00:01,410/);
}, 20000);

it.each([
	[390, 844],
	[1440, 900]
])(
	'keeps speech passages editable at %i × %i, reopens and exports without leaking them into a recitation',
	async (width, height) => {
		await page.viewport(width, height);
		const output = await prepareEditor();
		const close = vi.fn();
		const modal = render(CreateProjectModal, { close });
		const ll = get(LL);
		await modal.getByRole('button', { name: new RegExp(ll.home.speech()) }).click();
		await modal.getByPlaceholder(ll.home.speechExample()).fill('Friday');
		await modal.getByPlaceholder(ll.home.searchSpeakers()).fill('Guest');
		await modal.getByRole('button', { name: new RegExp(ll.home.createProject()) }).click();
		await expect.poll(() => close.mock.calls.length).toBe(1);
		await modal.unmount();
		const project = globalState.currentProject!;
		expect(project.kind).toBe('speech');
		expect(() => project.content.timeline.getRecitationTrack()).toThrow(
			'Expected recitation track'
		);
		expect(project.detail.speaker).toBe('Guest');
		const initial = encodeProject(project);
		expect(initial.detail).not.toHaveProperty('reciter');
		expect(initial.detail).toHaveProperty('speaker', 'Guest');
		project.projectEditorState.export.selectedChoice = 'subtitles';
		const editor = render(ProjectEditor);
		const buttons = editor.container.querySelectorAll<HTMLButtonElement>('.tab-button');
		buttons[1].click();
		await tick();
		expect(editor.container.querySelector('textarea')).toBeTruthy();
		const catalog = project.content.projectTranslation;
		const { history } = getProjectSession(project);
		globalState.getTimelineState.cursorPosition = 3000;
		const quote = citationPart('10:30');
		const verse = quranPart({ surah: 1, verse: 1, startWord: 1, endWord: 2 });
		const source = [textPart('Intro '), quote, textPart(' then '), verse, textPart(' end')];
		expect(
			globalState.getSpeechTrack.addTranscript(source, globalState.getTimelineState.cursorPosition)
		).toBe(true);
		expect(history.undo()).toBe(true);
		expect(globalState.getSpeechClips).toHaveLength(0);
		expect(history.redo()).toBe(true);
		buttons[2].click();
		await tick();
		const clip = globalState.getSpeechClips[0];
		const edition = new Edition('en-test', 'en-test', 'Test', 'English', 'ltr', 'test', '', '', '');
		vi.spyOn(catalog, 'downloadVerseTranslation').mockResolvedValue('In the name of Allah');
		const lang = (await catalog.addLanguage(project, 'English', edition))!;
		expect(lang?.quranEdition?.name).toBe('en-test');
		expect(clip.translations[lang.name]).toBeInstanceOf(SpeechTranslation);
		await tick();
		const fields = editor.container.querySelectorAll<HTMLTextAreaElement>(
			'[data-translation-clip-id] textarea'
		);
		expect(fields.length).toBeGreaterThanOrEqual(4);
		fields[0].value = 'Opening ';
		fields[0].dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		fields[1].value = 'a quotation';
		fields[1].dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		const translation = clip.translations[lang.name];
		expect(translation.parts[quote.id]).toEqual({ type: 'citation', text: 'a quotation' });
		expect(clip.parts[3]).toEqual(verse);
		history.track('partial translation', () => {
			translation.getOrCreateQuranSegment(verse.id, 4).endUnitIndex = 2;
		});
		expect(catalog.resolveStructuredTranslationText(lang, clip, translation)).toContain(
			'In the name'
		);
		const savedVerse = catalog.versesTranslations[lang.name]['1:1'];
		delete catalog.versesTranslations[lang.name]['1:1'];
		await tick();
		const manual = editor.container.querySelector<HTMLInputElement>(
			'[data-translation-clip-id] label input[type="checkbox"]'
		)!;
		manual.click();
		await tick();
		const override = editor.container.querySelector<HTMLTextAreaElement>(
			`[data-translation-clip-id] textarea[aria-label="${ll.translations.manualTranslation()}"]`
		)!;
		override.value = 'Offline';
		override.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(catalog.resolveStructuredTranslationText(lang, clip, translation)).toContain(
			'Opening a quotation Offline'
		);
		manual.click();
		catalog.versesTranslations[lang.name]['1:1'] = savedVerse;
		await tick();
		buttons[3].click();
		await tick();
		expect(project.content.videoStyle.styles.map((item) => item.target)).toEqual(
			expect.arrayContaining(['arabic', 'arabic-quran', 'arabic-citation', lang.name])
		);
		buttons[4].click();
		await tick();
		expect(globalState.currentProject?.projectEditorState.currentTab).toBe(
			ProjectEditorTabs.Export
		);
		expect(globalState.getExportState.selectedChoice).toBe('subtitles');
		const include = editor.container.querySelector<HTMLInputElement>('#include-' + lang.name);
		expect(include).toBeTruthy();
		if (!include!.checked) include!.click();
		await tick();
		expect(globalState.settings!.subtitleExportSettings.includedTarget[lang.name]).toBe(true);

		await editor.unmount();
		await ProjectService.saveAndIndex(project);
		const file = encodeProject(project);
		expect(() => decodeProject({ ...file, kind: 'recitation' })).toThrow();
		const incomplete = structuredClone(file);
		const segment = incomplete.content.timeline.tracks.find((track) => track.type === 'Subtitle')!
			.clips[0];
		expect(segment).not.toHaveProperty('text');
		expect(segment.translations![lang.name]).not.toHaveProperty('text');
		expect(segment.parts).toEqual(source);
		const stored = segment.translations![lang.name];
		const translatedParts = stored.parts as Record<string, unknown>;
		translatedParts.orphan = { type: 'text', text: 'bad' };
		expect(() => decodeProject(incomplete)).toThrow('Invalid speech translation');
		delete translatedParts.orphan;
		translatedParts[quote.id] = { type: 'quran' };
		expect(() => decodeProject(incomplete)).toThrow('Invalid translated part');
		translatedParts[quote.id] = { type: 'citation', text: 'a quotation' };
		segment.parts = [...source, quote];
		expect(() => decodeProject(incomplete)).toThrow('Invalid speech part');
		segment.parts = source;
		delete segment.translations![lang.name];
		expect(() => decodeProject(incomplete)).toThrow('Invalid speech translation');
		const saved = await ProjectService.load(project.detail.id);
		const summary = await ProjectService.load(saved.detail.id, true);
		expect(summary.kind).toBe('speech');
		expect(summary.detail.speaker).toBe('Guest');
		await ProjectService.importProject(file);
		const imported = globalState.userProjectsDetails.find(
			(item) => item.id !== saved.detail.id && item.name === 'Friday'
		)!;
		expect(imported.kind).toBe('speech');
		const importedProject = await ProjectService.load(imported.id);
		expect(importedProject.content.timeline.getSubtitleTrack().clips[0]).toBeInstanceOf(SpeechClip);
		expect(
			importedProject.content.projectTranslation.addedTranslationEditions[0].quranEdition?.name
		).toBe('en-test');
		const copy = await ProjectService.duplicate(saved.detail.id);
		expect(copy.kind).toBe('speech');
		expect(copy.detail.projectType).toBe(project.detail.projectType);
		expect(copy.detail.id).not.toBe(project.detail.id);
		globalState.currentProject = copy;
		const restored = globalState.getSpeechClips[0];
		expect(restored).toBeInstanceOf(SpeechClip);
		expect(restored.parts).toEqual(source);
		expect(restored.translations[lang.name]).toBeInstanceOf(SpeechTranslation);
		expect(restored.translations[lang.name].parts).toEqual(translation.parts);
		expect(JSON.parse(generateSubtitlesJson(copy).content).project.speaker).toBe('Guest');
		expect(copy.content.projectTranslation.addedTranslationEditions[0].name).toBe(lang.name);
		const snap = copy.clone();
		expect(snap.content.projectTranslation.addedTranslationEditions[0].name).toBe(lang.name);
		expect(
			(snap.content.timeline.getSubtitleTrack().clips[0] as SpeechClip).getTranslation(lang.name)
		).toBeInstanceOf(SpeechTranslation);
		await Exporter.exportSubtitles(
			globalState.currentProject!,
			globalState.settings!.subtitleExportSettings
		);
		const srt = output.mock.calls[0][1];
		expect(srt).toContain('Intro 10:30');
		expect(srt).toContain('Opening a quotation');
		expect(srt).toContain('In the name');
		expect(srt).not.toContain('{{');
		globalState.currentProject = decodeProject(
			await (await fetch('/tutorial/1774428451900961.json')).json()
		);
		expect(globalState.currentProject.kind).toBe('recitation');
		expect(globalState.getSubtitleClips[0]).toBeInstanceOf(SubtitleClip);
		expect(
			globalState.getProjectTranslation.addedTranslationEditions.some(
				(entry) => entry.name === lang.name
			)
		).toBe(false);
		expect(() => globalState.getSpeechTrack).toThrow();
	},
	20000
);
