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
	generatePublishPreview,
	openPublishForm,
	publishPreset
} from '$lib/components/projectEditor/tabs/styleEditor/presets/actions/publishActions';
import { publishCommunityPreset } from '$lib/services/styles/StylePresetLibraryService';
import { prepareRenderResources } from '$lib/services/export/prepareRender';

vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));
vi.mock('$lib/services/export/prepareRender', () => ({ prepareRenderResources: vi.fn() }));
vi.mock('$lib/services/styles/StylePresetLibraryService', async (original) => ({
	...(await original<typeof import('$lib/services/styles/StylePresetLibraryService')>()),
	publishCommunityPreset: vi.fn()
}));
vi.mock('svelte-5-french-toast', () => ({ default: { error: vi.fn() } }));
let state: typeof globalState.presetLibrary;

afterEach(() => {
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
	const content = await ProjectContent.getDefaultProjectContent(kind);
	const detail = new ProjectDetail('Preset', '', undefined, undefined, undefined, null, null, kind);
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
		state.includedCustomClipIds = new Set([second.id]);
		await generatePublishPreview(true);
		expect(state.publishError).toBeNull();
		expect(invoke).toHaveBeenCalledOnce();
		expect(prepareRenderResources).toHaveBeenCalledOnce();
		expect(vi.mocked(prepareRenderResources).mock.calls[0][0]).not.toBe(project);
		const [action, request] = vi.mocked(invoke).mock.calls[0];
		expect(action).toBe('render_preset_preview');
		expect(request).toMatchObject({
			timeMs: 600.5,
			media: { audios: [] },
			caption: { output: [720, 1280] }
		});
		const ids = (request as { caption: { rows: { id: string }[] } }).caption.rows.map((r) => r.id);
		expect(ids).toEqual(expect.arrayContaining(['global', 'arabic', 'custom:' + second.id]));
		expect(ids).not.toContain('custom:' + first.id);
		expect(state.publishPreviewBlob?.type).toBe('image/jpeg');
		expect(project.projectEditorState.videoPreview.isPlaying).toBe(true);
		expect(project.projectEditorState.videoPreview.isFullscreen).toBe(false);
		expect(project.projectEditorState.timeline.cursorPosition).toBe(77);
		expect(project.projectEditorState.timeline.movePreviewTo).toBe(seek);
	}
);

test('serializes native renders, discards late failures and publishes only matching selections', async () => {
	const project = await setup();
	let reject!: (e: Error) => void;
	vi.mocked(invoke).mockReturnValueOnce(
		new Promise((_, fail) => {
			reject = fail;
		})
	);
	openPublishForm();
	await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
	void generatePublishPreview();
	state.includedCustomClipIds = new Set([
		project.content.timeline.getCustomClipTrack()!.clips[0].id
	]);
	const latest = generatePublishPreview(true);
	expect(invoke).toHaveBeenCalledOnce();
	reject(new Error('stale'));
	await latest;
	expect(state.publishError).toBeNull();
	expect(invoke).toHaveBeenCalledTimes(2);
	expect(state.lastCapturedInclusion).toEqual(state.includedCustomClipIds);
	expect(state.publishPreviewUrl).toMatch(/^blob:/);
	state.includedCustomClipIds = new Set();
	await publishPreset();
	expect(publishCommunityPreset).not.toHaveBeenCalled();
	const revoke = vi.spyOn(URL, 'revokeObjectURL');
	const old = state.publishPreviewUrl;
	vi.mocked(invoke).mockRejectedValueOnce(new Error('gpu'));
	await generatePublishPreview();
	expect(revoke).toHaveBeenCalledWith(old);
	expect(state.publishError).toBe('gpu');
	expect(state.publishPreviewBlob).toBeNull();
	expect(state.isGeneratingPreview).toBe(false);
});

test.each(['form', 'project'])('invalidates an in-flight image on closing the %s', async (end) => {
	await setup();
	let resolve!: (bytes: ArrayBuffer) => void;
	vi.mocked(invoke).mockReturnValueOnce(
		new Promise((done) => {
			resolve = done;
		})
	);
	openPublishForm();
	const rendering = generatePublishPreview();
	await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
	if (end === 'form') closePublishForm();
	else globalState.currentProject = null;
	state = globalState.presetLibrary;
	expect(state.isGeneratingPreview).toBe(false);
	resolve(new ArrayBuffer(4));
	await rendering;
	expect(state.publishPreviewBlob).toBeNull();
	expect(state.publishPreviewUrl).toBe('');
	expect(state.publishError).toBeNull();
});

test('rejects a stale project revision and an empty track without publishing an old preview', async () => {
	const project = await setup();
	openPublishForm();
	const rendering = generatePublishPreview();
	project.content.videoStyle.getStylesOfTarget('arabic').setStyle('horizontal-position', 88);
	await rendering;
	expect(state.publishPreviewBlob).toBeNull();
	expect(state.publishError).toBeTruthy();
	project.content.timeline.getSubtitleTrack().clips = [];
	vi.mocked(invoke).mockClear();
	await generatePublishPreview();
	expect(invoke).not.toHaveBeenCalled();
	expect(state.publishError).toBeTruthy();
});

test('keeps the selected frame when changing overlays and picks another clip on regeneration', async () => {
	const project = await setup();
	project.content.timeline
		.getSubtitleTrack()
		.clips.push(new PredefinedSubtitleClip(1001, 1999, 'Other', 'سلام'));
	openPublishForm();
	await generatePublishPreview(true);
	const first = state.lastPreviewClipId;
	expect(first).not.toBeNull();
	state.includedCustomClipIds = new Set([
		project.content.timeline.getCustomClipTrack()!.clips[0].id
	]);
	await generatePublishPreview(true);
	expect(state.lastPreviewClipId).toBe(first);
	await generatePublishPreview();
	expect(state.lastPreviewClipId).not.toBe(first);
	const times = vi
		.mocked(invoke)
		.mock.calls.map(([, request]) => (request as { timeMs: number }).timeMs);
	expect(times[1]).toBe(times[0]);
	expect(times[2]).not.toBe(times[0]);
});
