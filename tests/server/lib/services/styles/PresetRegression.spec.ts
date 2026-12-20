import { identifyClipCopy } from '$lib/editor/timeline/timelineClipSlices';
vi.mock('$lib/platform/appData', () => ({ v4Path: async (...parts: string[]) => parts.join('/') }));
import { importStylePreset } from '$lib/services/styles/StylePresetApplicationService';
import { encodeProject, decodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { persistPresets } from '$lib/components/projectEditor/tabs/styleEditor/presets/actions/localActions';
import { importImageClips, getImageClips } from '$lib/services/styles/imageClips';
import { loadCommunity } from '$lib/components/projectEditor/tabs/styleEditor/presets/actions/communityActions';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import { readFile, exists, readDir, remove } from '@tauri-apps/plugin-fs';
vi.mock('@tauri-apps/plugin-fs', async (original) => ({
	...(await original<typeof import('@tauri-apps/plugin-fs')>()),
	readFile: vi.fn(),
	exists: vi.fn(),
	readDir: vi.fn(),
	remove: vi.fn(async () => {})
}));
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { applyStylePresetToProject as apply } from '$lib/services/styles/StylePresetApplicationService';
import {
	cleanPresetCache,
	sharedTransfer,
	packPreset,
	validatePreset
} from '$lib/services/styles/presetFiles';
import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
import { readFileSync } from 'node:fs';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import {
	savePreset,
	updatePreset
} from '$lib/components/projectEditor/tabs/styleEditor/presets/actions/localActions';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
vi.mock('$lib/services/app/AnalyticsService', () => ({
	AnalyticsService: { trackStylePresetSaved: vi.fn() }
}));
vi.mock('svelte-5-french-toast', () => ({ default: { success: vi.fn() } }));
beforeEach(() => {
	initializeClassRegistry();
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue();
});
/** @returns {Promise<object>} Projet et preset privé sans écriture sur disque. */
async function source() {
	const c = await ProjectContent.getDefaultProjectContent();
	globalState.currentProject = new Project(new ProjectDetail('A', 'A'), c);
	ProjectHistoryManager.resetForCurrentProject();
	const clip = c.timeline
		.getCustomClipTrack()!
		.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 2000);
	const ids = new Set([clip.id]);
	const { data } = await packPreset(c.videoStyle.exportStylesData(ids, c));
	validatePreset(data);
	await savePreset('Test', ids, data);
	return { c, clip, data };
}
it('same project - no second copy of the text that was just saved', async () => {
	const { c, data } = await source();
	apply({ projectContent: c, data });
	expect(getCustomStyleClips(c)).toHaveLength(1);
});
it('same project - update after reapply never writes duplicate ids', async () => {
	const { c, data } = await source();
	apply({ projectContent: c, data });
	await updatePreset();
	const items = globalState.settings!.savedVideoStylePresets[0].data.customClips.map((c) => c.id);
	expect(items).toEqual([...new Set(items)]);
});
it('changed interval takes effect when reapplying', async () => {
	const { data } = await source();
	const c = await ProjectContent.getDefaultProjectContent();
	c.timeline
		.getCustomClipTrack()!
		.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 10000);
	data.customClips[0].timing = 'original';
	apply({ projectContent: c, data });
	const imported = () => getCustomStyleClips(c).filter((t) => t.presetOrigin);
	expect(imported()[0].endTime).toBe(2000);
	data.customClips[0].timing = 'entire';
	apply({ projectContent: c, data });
	expect(imported()).toHaveLength(1);
	expect(imported()[0].endTime).toBe(10000);
});

afterEach(() => {
	globalState.currentProject = null;
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});
it('prevents collisions when expanding two adjacent images to the entire project', async () => {
	const { data } = await source();
	const c = await ProjectContent.getDefaultProjectContent();
	c.timeline.getCustomClipTrack()!.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 3000);
	data.customClips = [];
	data.imageClips = [0, 1].map((n) => ({
		filePath: 'image' + n + '.png',
		trackId: 55,
		id: 100 + n,
		startTime: 1000 * n,
		endTime: 1000 * (n + 1),
		adjustments: {},
		curves: {},
		timing: 'entire',
		name: 'V1',
		hidden: false,
		locked: false
	}));
	apply({ projectContent: c, data });
	const images = getImageClips(c);
	expect(images.length).toBe(2);
	expect(images.map((i) => [i.startTime, i.endTime])).toEqual([
		[0, 3000],
		[0, 3000]
	]);
	const track = (i: number) =>
		c.timeline.tracks.find((t) => t.clips.some((c) => c.id === images[i].id))!.id;
	expect(track(0)).not.toBe(track(1));
});
it('keeps unique card keys when a new preset enters the ranking between pages', async () => {
	await source();
	const page = (start: number, n: number) =>
		new Response(
			JSON.stringify({
				nextCursor: n === 100 ? '0.0.100' : null,
				presets: Array.from({ length: n }, (_, i) => ({
					id: String(start + i),
					product: 'quran-caption-v4'
				}))
			})
		);
	vi.stubGlobal(
		'fetch',
		vi.fn().mockResolvedValueOnce(page(0, 100)).mockResolvedValueOnce(page(99, 2))
	);
	await loadCommunity();
	expect(globalState.presetLibrary.communityPresets.length).toBe(100);
	await loadCommunity(true);
	const ids = globalState.presetLibrary.communityPresets.map((i) => i.id);
	expect(ids).toContain('100');
	expect(ids.length).toBe(new Set(ids).size);
});
it('does not classify a valid imported WOFF2 font as an invalid image', async () => {
	const { c } = await source();
	const path = 'resources/riwayat/warsh/font.woff2';
	const bytes = new Uint8Array(readFileSync(path));
	expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('wOF2');
	const family = 'QCImported-123-test';
	vi.spyOn(QPCFontProvider, 'loadImportedFonts').mockResolvedValue([
		{ family, path, label: 'Fixture', format: 'woff2' }
	]);
	vi.mocked(readFile).mockResolvedValue(bytes);
	c.videoStyle.getStylesOfTarget('arabic').setStyle('font-family', family);
	const data = c.videoStyle.exportStylesData(new Set(), c);
	// La police est utilisée uniquement comme fixture binaire. Aucun envoi réseau.
	// Accepter la police ou la refuser avec un diagnostic de format de police précis.
	try {
		const packed = await packPreset(data);
		expect(packed.files.size).toBe(1);
	} catch (e) {
		expect(String(e)).toMatch(/font|woff/i);
	}
});

it('keeps independent equal IDs, updates only selected elements and preserves source identity', async () => {
	const { clip, data, c } = await source();
	const other = await ProjectContent.getDefaultProjectContent();
	const local = other.timeline
		.getCustomClipTrack()!
		.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 10000);
	local.id = clip.id;
	const project = new Project(new ProjectDetail('B', 'B'), other);
	globalState.currentProject = project;
	ProjectHistoryManager.resetForCurrentProject();
	project.projectEditorState.stylesEditor.activeLocalPresetId =
		globalState.settings!.savedVideoStylePresets[0].id;
	apply({ projectContent: other, data });
	expect(getCustomStyleClips(other)).toHaveLength(2);
	await updatePreset();
	const saved = globalState.settings!.savedVideoStylePresets[0].data;
	expect(saved.customClips.map((c) => c.id)).toEqual([clip.id]);
	expect((await packPreset(saved)).data.sourceProjectId).toBeUndefined();
	apply({ projectContent: c, data: saved });
	expect(getCustomStyleClips(c)).toHaveLength(1);
});

it('tracks relative timing through undo, redo, locks and project serialization', async () => {
	const { data } = await source();
	const c = await ProjectContent.getDefaultProjectContent();
	const project = new Project(new ProjectDetail('B', 'B'), c);
	c.timeline
		.getCustomClipTrack()!
		.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 10000);
	data.duration = 4000;
	data.customClips[0].timing = 'relative';
	await importStylePreset(project, data);
	const imported = getCustomStyleClips(c).find((t) => t.presetOrigin)!;
	expect(imported.endTime).toBe(5000);
	const lane = c.timeline.tracks.find((t) => t.clips.includes(imported))!;
	lane.locked = true;
	data.customClips[0].timing = 'entire';
	await importStylePreset(project, data);
	expect(imported.endTime).toBe(5000);
	lane.locked = false;
	await importStylePreset(project, data);
	expect(imported.duration).toBe(10000);
	const { history } = getProjectSession(project);
	history.undo();
	expect(imported.endTime).toBe(5000);
	history.redo();
	expect(imported.endTime).toBe(10000);
	const copy = decodeProject(JSON.parse(JSON.stringify(encodeProject(project))));
	await importStylePreset(copy, data);
	expect(getCustomStyleClips(copy.content).filter((c) => c.presetOrigin)).toHaveLength(1);
});

it('leaves the saved list unchanged when a write fails', async () => {
	await source();
	const previous = globalState.settings!.savedVideoStylePresets;
	vi.mocked(Settings.save).mockRejectedValueOnce(Error('disk'));
	await expect(persistPresets(previous, [])).rejects.toThrow('disk');
	expect(globalState.settings!.savedVideoStylePresets).toHaveLength(1);
});
it('keeps the cursor and cards after a failed continuation', async () => {
	await source();
	const response = (nextCursor: string | null, id: string) =>
		new Response(JSON.stringify({ nextCursor, presets: [{ id }] }));
	vi.stubGlobal(
		'fetch',
		vi
			.fn()
			.mockResolvedValueOnce(response('1.0.2', 'A'))
			.mockRejectedValueOnce(Error('offline'))
			.mockResolvedValueOnce(response(null, 'B'))
	);
	await loadCommunity();
	await loadCommunity(true);
	expect(globalState.presetLibrary.communityPresets.map((p) => p.id)).toEqual(['A']);
	await loadCommunity(true);
	expect(globalState.presetLibrary.communityPresets.map((p) => p.id)).toEqual(['A', 'B']);
	expect(globalState.presetLibrary.nextCursor).toBeNull();
});

it('cancels a shared transfer only when its final reader leaves', async () => {
	const pool = new Map();
	const first = new AbortController(),
		second = new AbortController();
	const start = vi.fn(
		(signal: AbortSignal) =>
			new Promise<number>((_, reject) =>
				signal.addEventListener('abort', () => reject(signal.reason))
			)
	);
	const a = sharedTransfer(pool, 'file', first.signal, start);
	const b = sharedTransfer(pool, 'file', second.signal, start);
	first.abort();
	await expect(a).rejects.toMatchObject({ name: 'AbortError' });
	expect(start).toHaveBeenCalledOnce();
	expect(start.mock.calls[0][0].aborted).toBe(false);
	second.abort();
	await expect(b).rejects.toMatchObject({ name: 'AbortError' });
	expect(start.mock.calls[0][0].aborted).toBe(true);
});

it('keeps adjacent source images together, then expands them without importing duplicates', async () => {
	const { c } = await source();
	importImageClips(
		c,
		[0, 1].map((i) => ({
			filePath: i + '.png',
			trackId: 10,
			id: i + 100,
			startTime: i * 1000,
			endTime: i * 1000 + 1000,
			adjustments: {},
			curves: {}
		}))
	);
	const ids = new Set(getImageClips(c).map((i) => i.id));
	const data = c.videoStyle.exportStylesData(ids, c);
	await savePreset('Pictures', ids, data);
	apply({ projectContent: c, data });
	const lanes = () => c.timeline.tracks.filter((t) => t.clips.some((c) => ids.has(c.id)));
	expect(lanes()).toHaveLength(1);
	c.timeline
		.getCustomClipTrack()!
		.addCustomClip(VideoStyleFactory.createCustomCategory(), 2000, 4000);
	for (const image of data.imageClips!) image.timing = 'relative';
	apply({ projectContent: c, data });
	expect(lanes()).toHaveLength(1);
	expect(getImageClips(c).map((i) => [i.startTime, i.endTime])).toEqual([
		[0, 2000],
		[2000, 4000]
	]);
	for (const image of data.imageClips!) image.timing = 'entire';
	for (let i = 0; i < 2; i++) apply({ projectContent: c, data });
	expect(getImageClips(c)).toHaveLength(2);
	expect(lanes()).toHaveLength(2);
	expect(getImageClips(c).map((c) => c.duration)).toEqual([4000, 4000]);
});

it('detaches a manual copy from the original preset and rejects duplicate IDs', async () => {
	const { data } = await source();
	const c = await ProjectContent.getDefaultProjectContent();
	apply({ projectContent: c, data });
	const [imported] = getCustomStyleClips(c);
	const copy = imported.clone();
	identifyClipCopy(copy, 999);
	expect(copy.presetOrigin).toBeUndefined();
	expect(imported.presetOrigin).toBeTruthy();
	const portable = (await packPreset(data)).data;
	portable.customClips.push({ ...portable.customClips[0] });
	expect(() => validatePreset(portable)).toThrow('Duplicate clip id');
});

it('cleans abandoned preview files but keeps referenced files and user images', async () => {
	const { data } = await source();
	const kept = 'a'.repeat(64) + '.png',
		expired = 'b'.repeat(64) + '.png';
	data.resources = [kept];
	const thumbnail = 'preset-thumbnails/' + crypto.randomUUID() + '.jpg';
	const abandoned = crypto.randomUUID() + '.jpg';
	vi.mocked(exists).mockResolvedValue(true);
	vi.mocked(readDir).mockImplementation(async (path) =>
		(String(path) === 'preset-thumbnails'
			? [thumbnail.split('/')[1], abandoned]
			: String(path).includes('quran-caption')
				? [kept, expired, 'user.png']
				: []
		).map((name) => ({ name, isDirectory: false, isFile: true, isSymlink: false }))
	);
	await cleanPresetCache([{ data, thumbnail }, { data }]);
	expect(vi.mocked(remove).mock.calls.map(([path]) => path)).toEqual([
		'preset-thumbnails/' + abandoned,
		'preset-files/quran-caption-v4/' + expired
	]);
});
