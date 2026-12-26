import 'material-icons/iconfont/material-icons.css';
import { render, cleanup } from 'vitest-browser-svelte';
import { page } from '@vitest/browser/context';
import { tick } from 'svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import PresetLibrary from '$lib/components/projectEditor/tabs/styleEditor/presets/components/PresetLibrary.svelte';
import PublishForm from '$lib/components/projectEditor/tabs/styleEditor/presets/components/PublishForm.svelte';
import { presetScene, coverImage, presetCoverTimes } from '$lib/services/styles/presetScene';
import { getProjectSession } from '$lib/editor/session/projectSession';
import '../../../../../../../src/app.css';
import { afterEach, expect, test, vi } from 'vitest';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { invoke } from '@tauri-apps/api/core';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	closePublishForm,
	openPublishForm
} from '$lib/components/projectEditor/tabs/styleEditor/presets/actions/publishActions';
import {
	listCommunityPresets,
	publishCommunityPreset
} from '$lib/services/styles/StylePresetLibraryService';
import { prepareRenderResources } from '$lib/services/export/prepareRender';

vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn(),
	convertFileSrc: () => 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='
}));
vi.mock('$lib/platform/appData', () => ({ v4Path: async (...parts: string[]) => parts.join('/') }));
vi.mock('@tauri-apps/plugin-fs', async (original) => ({
	...(await original<typeof import('@tauri-apps/plugin-fs')>()),
	mkdir: vi.fn(),
	writeFile: vi.fn()
}));
vi.mock('$lib/services/app/AnalyticsService', () => ({
	AnalyticsService: { trackStylePresetSaved: vi.fn() }
}));
vi.mock('$lib/services/export/prepareRender', () => ({ prepareRenderResources: vi.fn() }));
vi.mock('$lib/services/styles/StylePresetLibraryService', async (original) => ({
	...(await original<typeof import('$lib/services/styles/StylePresetLibraryService')>()),
	publishCommunityPreset: vi.fn(),
	listCommunityPresets: vi.fn(async () => ({ items: [], nextCursor: null })),
	getPopularTags: vi.fn(async () => [])
}));
vi.mock('svelte-5-french-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));
let state: typeof globalState.presetLibrary;

afterEach(() => {
	cleanup();
	closePublishForm();
	globalState.currentProject = null;
	vi.restoreAllMocks();
	vi.resetAllMocks();
});

/** @param {'recitation'|'speech'} kind Type de projet. @returns {Promise<Project>} Projet ouvert en lecture. */
async function setup(kind: 'recitation' | 'speech' = 'recitation'): Promise<Project> {
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	globalState.settings = new Settings();
	const content = await ProjectContent.getDefaultProjectContent(kind);
	const detail = new ProjectDetail('Preset', '', undefined, undefined, null, null, kind);
	const project = new Project(detail, content);
	content.timeline.getSubtitleTrack().clips =
		kind === 'speech'
			? [new SpeechClip(200, 1001, 'Hello')]
			: [new PredefinedSubtitleClip(200, 1001, 'Other', 'سلام')];
	content.videoStyle
		.getStylesOfTarget('global')
		.setStyle('video-dimension', { width: 720, height: 1280 });
	for (const label of ['First', 'Second']) {
		const category = VideoStyleFactory.createCustomCategory();
		category.getStyle('text')!.value = label;
		content.timeline.getCustomClipTrack()!.addCustomClip(category, 0, 1001);
	}
	globalState.currentProject = project;
	state = globalState.presetLibrary;
	project.projectEditorState.timeline.cursorPosition = 77;
	project.projectEditorState.videoPreview.isPlaying = true;
	vi.mocked(invoke)
		.mockReset()
		.mockResolvedValue(new Uint8Array([5]).buffer);
	return project;
}

test.each(['recitation', 'speech'] as const)(
	'renders %s and only selected layers without seeking or pausing',
	async (kind) => {
		const project = await setup(kind);
		const seek = project.projectEditorState.timeline.movePreviewTo;
		const [first, second] = project.content.timeline.getCustomClipTrack()!.clips;
		openPublishForm();
		const data = state.publication!;
		data.customClips = data.customClips.filter((c) => c.id === second.id);
		const signal = new AbortController().signal;
		const { project: scene } = await presetScene(project, data, {}, signal, true);
		const image = await coverImage(scene, 600.5, signal);
		expect(prepareRenderResources).toHaveBeenCalled();
		expect(vi.mocked(prepareRenderResources).mock.calls[0][0]).not.toBe(project);
		const [action, request] = vi.mocked(invoke).mock.calls[0];
		expect(action).toBe('render_preset_preview');
		expect(request).toMatchObject({
			timeMs: 600.5,
			media: { audios: [] },
			caption: { output: [720, 1280] }
		});
		expect(JSON.stringify(request)).not.toContain('First');
		expect(JSON.stringify(request)).toContain('Second');
		expect(first.id).not.toBe(second.id);
		expect(image.type).toBe('image/jpeg');
		expect(project.projectEditorState.videoPreview.isPlaying).toBe(true);
		expect(project.projectEditorState.timeline.cursorPosition).toBe(77);
		expect(project.projectEditorState.timeline.movePreviewTo).toBe(seek);
	}
);

test('closing a publication invalidates its cover and never publishes on its own', async () => {
	const project = await setup();
	openPublishForm();
	const data = state.publication!;
	data.customClips = [];
	const controller = new AbortController();
	const { project: scene } = await presetScene(project, data, {}, controller.signal, true);
	let resolve!: (v: ArrayBuffer) => void;
	vi.mocked(invoke).mockImplementationOnce(() => new Promise((r) => (resolve = r)));
	const pending = coverImage(scene, 600, controller.signal);
	await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
	controller.abort();
	closePublishForm();
	resolve(new ArrayBuffer(4));
	await expect(pending).rejects.toThrow();
	expect(state.preview).toBeUndefined();
	expect(publishCommunityPreset).not.toHaveBeenCalled();
});

test.each(['en', 'fr', 'id', 'ar'] as const)(
	'configures a private preset and restores the %s library',
	async (locale) => {
		const project = await setup();
		loadLocale(locale);
		setLocale(locale);
		const mobile = locale === 'id' || locale === 'ar';
		await page.viewport(mobile ? 390 : 1440, 840);
		globalState.settings!.savedVideoStylePresets = [
			{
				id: 1,
				name: 'Dawn',
				createdAt: '',
				updatedAt: '',
				resolution: { width: 720, height: 1280 },
				data: project.content.videoStyle.exportStylesData(new Set())
			}
		];
		state.mine = true;
		vi.mocked(invoke).mockResolvedValue([]);
		const { container } = render(PresetLibrary, { onBack: () => {} });
		container.style.cssText = 'height:650px;width:365px;background:#171d26;color:white';
		container.dir = locale === 'ar' ? 'rtl' : 'ltr';
		const button = container.querySelector<HTMLButtonElement>('.cover')!;
		const history = getProjectSession(project).history;
		const before = history.canUndo;
		expect(state.preview).toBeUndefined();
		button.dispatchEvent(
			new PointerEvent('pointerdown', { pointerType: 'touch', isPrimary: true, bubbles: true })
		);
		await vi.waitFor(() => expect(state.preview).toBeDefined(), { timeout: 3000 });
		expect(state.previewMode).toBe('hover');
		button.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', bubbles: true }));
		await tick();
		expect(state.preview).toBeUndefined();
		expect(state.previewMode).toBeUndefined();
		container.querySelector<HTMLButtonElement>('.title')!.click();
		await vi.waitFor(() => expect(state.preview).toBeDefined(), { timeout: 3000 });
		expect(state.publishMode).toBe(false);
		expect(state.previewMode).toBe('apply');
		expect(state.preview).not.toBe(project);
		expect(history.canUndo).toBe(before);
		expect(container.querySelector('.draft')).toBeTruthy();
		container.querySelector<HTMLButtonElement>('.draft header button')!.click();
		await tick();
		expect(state.preview).toBeUndefined();
		expect(container.querySelector('.cover')).toBe(button);
	}
);

test.each([true, false])(
	'reuses a community download when activating a hovered card (pending %s)',
	async (pending) => {
		const project = await setup();
		const data = project.content.videoStyle.exportStylesData(new Set());
		vi.mocked(listCommunityPresets).mockResolvedValueOnce({
			nextCursor: null,
			items: [
				{
					id: 'dawn',
					name: 'Dawn',
					product: data.product,
					authorName: 'Author',
					description: '',
					tags: [],
					orientation: 'portrait',
					resolution: { width: 720, height: 1280 },
					previewUrl: '',
					downloadCount: 0,
					likeCount: 0,
					createdAt: '',
					updatedAt: ''
				}
			]
		});
		const response = Promise.withResolvers<Response>();
		const requests = vi.spyOn(window, 'fetch').mockImplementation(() => response.promise);
		state.mine = false;
		const { container } = render(PresetLibrary, { onBack: () => {} });
		await expect.poll(() => !!container.querySelector('.cover')).toBe(true);
		const button = container.querySelector<HTMLButtonElement>('.cover')!;
		button.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
		await expect.poll(() => requests.mock.calls.length).toBe(1);
		if (!pending) {
			response.resolve(Response.json(data));
			await expect.poll(() => state.previewMode).toBe('hover');
		}
		for (const type of ['pointerdown', 'pointerup'])
			button.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse', isPrimary: true }));
		button.click();
		if (pending) {
			expect(requests.mock.calls[0][1]?.signal?.aborted).toBe(false);
			response.resolve(Response.json(data));
		}
		await expect.poll(() => state.previewMode).toBe('apply');
		expect(requests).toHaveBeenCalledTimes(1);
	}
);

test('ranks merged speech as a single cover and skips empty segments', async () => {
	const project = await setup('speech');
	const track = project.content.timeline.getSubtitleTrack();
	const first = new SpeechClip(300, 500, 'Hello');
	const last = new SpeechClip(501, 700, 'world');
	for (const clip of [first, last]) clip.setVisualMerge('phrase', 'arabic');
	track.clips = [first, last, new SpeechClip(800, 900, '  ')];
	expect(presetCoverTimes(project)).toEqual([501]);
	track.clips = [];
	expect(presetCoverTimes(project)).toEqual([]);
});

test('publishes the middle of a representative subtitle even when the cursor is in a gap', async () => {
	const project = await setup();
	project.content.timeline.getSubtitleTrack().clips = [
		new PredefinedSubtitleClip(0, 1000, 'Other', 'كتاب'),
		new PredefinedSubtitleClip(1800, 2600, 'Other', 'من'),
		new PredefinedSubtitleClip(3800, 4800, 'Other', 'سَلَامٌ'),
		new PredefinedSubtitleClip(4900, 5100, 'Other', 'هذا نص طويل جدا بالنسبة إلى بقية النصوص'),
		new PredefinedSubtitleClip(9000, 10000, 'Other', 'نهار')
	];
	project.projectEditorState.timeline.cursorPosition = 1200;
	vi.mocked(invoke).mockImplementation(async (action) =>
		action === 'get_system_fonts' ? [] : new Uint8Array([5]).buffer
	);
	openPublishForm();
	const { container } = render(PublishForm);
	await vi.waitFor(() => expect(container.querySelector('img.cover')).toBeTruthy(), {
		timeout: 3000
	});
	expect(invoke).toHaveBeenCalledWith(
		'render_preset_preview',
		expect.objectContaining({ timeMs: 4300 })
	);
	expect(JSON.stringify(vi.mocked(invoke).mock.calls)).not.toContain('First');
	container.querySelector<HTMLButtonElement>('.line .link')!.click();
	await vi.waitFor(() =>
		expect(invoke).toHaveBeenCalledWith(
			'render_preset_preview',
			expect.objectContaining({ timeMs: 500 })
		)
	);
	expect(project.projectEditorState.timeline.cursorPosition).toBe(1200);
	expect(publishCommunityPreset).not.toHaveBeenCalled();
});

test('aligns the locked format and only warns about CSS omitted from selected content', async () => {
	const project = await setup();
	project.content.videoStyle
		.getStylesOfTarget('arabic')
		.setStyle('custom-css', 'color: red; display: grid');
	vi.mocked(invoke).mockImplementation(async (action) =>
		action === 'get_system_fonts' ? [] : new Uint8Array([5]).buffer
	);
	const { container } = render(PresetLibrary, { onBack: () => {} });
	container.querySelector<HTMLButtonElement>('header .pill')!.click();
	await vi.waitFor(() => expect(container.querySelector('.draft img.cover')).toBeTruthy(), {
		timeout: 3000
	});
	const format = container.querySelector<HTMLElement>('.draft .row .material-icons-outlined')!;
	const label = format.nextElementSibling!;
	const first = format.parentElement!.nextElementSibling!.querySelector('input')!;
	expect(label.getBoundingClientRect().left - first.getBoundingClientRect().right).toBeCloseTo(
		8,
		0
	);
	expect(container.textContent).not.toContain('System fonts stay');
	expect(container.textContent).not.toContain('recitation.');
	expect(container.textContent).toContain('CSS properties omitted from this preset');
	expect(container.textContent).toContain('display');
	const effects = Array.from(
		container.querySelectorAll<HTMLInputElement>('.draft input[type=checkbox]')
	).find((input) => input.value === 'effects')!;
	effects.click();
	await tick();
	expect(container.textContent).not.toContain('CSS properties omitted from this preset');
});

test('saves privately without a network request and publishes from the restored snapshot', async () => {
	const project = await setup();
	project.projectEditorState.timeline.cursorPosition = 900;
	vi.spyOn(Settings, 'save').mockResolvedValue();
	vi.mocked(invoke).mockImplementation(async (action) =>
		action === 'get_system_fonts' ? [] : new Uint8Array([5]).buffer
	);
	const { container } = render(PresetLibrary, { onBack: () => {} });
	container.querySelector<HTMLButtonElement>('header .pill')!.click();
	await vi.waitFor(() => expect(container.querySelector('.draft img.cover')).toBeTruthy(), {
		timeout: 3000
	});
	expect(invoke).toHaveBeenCalledWith(
		'render_preset_preview',
		expect.objectContaining({ timeMs: 600.5 })
	);
	expect(project.projectEditorState.timeline.cursorPosition).toBe(900);
	expect(container.querySelectorAll('.draft input[type=checkbox]:checked').length).toBe(8);
	container.querySelector<HTMLButtonElement>('footer .primary')!.click();
	await vi.waitFor(() => expect(globalState.settings!.savedVideoStylePresets.length).toBe(1));
	const settings = Settings.fromJSON(
		JSON.parse(JSON.stringify(globalState.settings!.toJSON()))
	) as Settings;
	const saved = settings.savedVideoStylePresets[0];
	expect(saved.data.customClips).toEqual([]);
	expect(saved.thumbnail).toContain('preset-thumbnails');
	expect(state.mine).toBe(true);
	expect(publishCommunityPreset).not.toHaveBeenCalled();
	project.content.videoStyle
		.getStylesOfTarget('global')
		.setStyle('video-dimension', { width: 800, height: 800 });
	await tick();
	container.querySelector<HTMLButtonElement>('.info button:last-child')!.click();
	await tick();
	document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]')[1].click();
	await tick();
	expect(state.publication).toEqual(saved.data);
	expect(JSON.stringify(state.publication)).toContain('"width":720');
	expect(
		project.content.videoStyle.getStylesOfTarget('global').findStyle('video-dimension')?.value
	).toEqual({ width: 800, height: 800 });
});

test.each(['recitation', 'speech'] as const)(
	'previews %s source elements once on a detached timeline',
	async (kind) => {
		const project = await setup(kind);
		const [first] = project.content.timeline.getCustomClipTrack()!.clips;
		const data = project.content.videoStyle.exportStylesData(new Set([first.id]), project.content);
		data.sourceProjectId = project.detail.id;
		data.customClips[0].timing = 'original';
		data.customClips[0].endTime = 700;
		const scene = await presetScene(project, data, {}, new AbortController().signal);
		const clips = scene.project.content.timeline.tracks.flatMap((t) => t.clips);
		expect(clips.filter((c) => c.presetOrigin)).toHaveLength(0);
		expect(clips.find((c) => c.id === first.id)?.endTime).toBe(700);
		expect(first.endTime).toBe(1001);
	}
);
