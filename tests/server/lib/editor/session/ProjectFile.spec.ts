import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { applyManualWordTimings } from '$lib/services/segmentation/review';
import { projectTask } from '$lib/services/providers/projectTask';
import { fixture, talkCodec } from '../../core/talk';
import { ProjectStore } from '$lib/core/ProjectStore';
import { projectFiles } from '$lib/platform/atomicWrite';
import { selectTrack, splitClip, translationTracks } from '$lib/core/tracks';
import { applyAiSubtitleSplitValidationSuccess } from '$lib/services/ai/AiSubtitleSplittingService';
import { splitSubtitleClipLocally } from '$lib/services/segmentation/split';
import { SerializableBase } from '$lib/classes/serialization/SerializableBase';
import { saveBeforeLeave } from '$lib/editor/session/saveBeforeLeave';
import { beforeEach, expect, it, vi } from 'vitest';
import { rename, writeTextFile } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectEditorTabs, TrackType } from '$lib/classes/enums';
import {
	SubtitleClip,
	AssetClip,
	CustomTextClip,
	PredefinedSubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { Quran, Verse, Word } from '$lib/classes/quran/Quran';
import {
	PredefinedSubtitleTranslation,
	VerseTranslation
} from '$lib/classes/translations/Translation.svelte';
import { AssetTrack, CustomTextTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import ExportService from '$lib/services/export/ExportService';
import { ProjectService } from '$lib/services/project/ProjectService';
import { globalState } from '$lib/runes/globalState.svelte';
import { nativeCaptions } from '$lib/render/nativeCaptions';
import { generateSubtitles } from '$lib/services/export/subtitleContent';
import { nativeMedia } from '$lib/render/nativeProject';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import tutorial from '../../../../../static/tutorial/1774428451900961.json';

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('@tauri-apps/plugin-fs', async (load) => ({
	...(await load<typeof import('@tauri-apps/plugin-fs')>()),
	exists: async (path: string) => disk.has(path),
	mkdir: async (path: string) => disk.set(path, ''),
	readDir: async (path: string) =>
		[...disk.keys()]
			.filter((k) => k.startsWith(path + '/'))
			.map((k) => ({ name: k.slice(path.length + 1), isFile: true })),
	copyFile: async (from: string, to: string) => disk.set(to, disk.get(from)!),
	readTextFile: async (path: string) => disk.get(path),
	remove: async (path: string) => disk.delete(path),
	writeTextFile: vi.fn(async (path: string, value: string) => {
		disk.set(path, value);
	}),
	rename: vi.fn(async (from: string, to: string) => {
		disk.set(to, disk.get(from)!);
		disk.delete(from);
	})
}));
vi.mock('@tauri-apps/api/path', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/path')>()),
	appDataDir: async () => '/test',
	join: async (...parts: string[]) => parts.join('/').replaceAll('//', '/')
}));
vi.mock('@tauri-apps/api/core', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));

beforeEach(() => {
	initializeClassRegistry();
	disk.clear();
	vi.restoreAllMocks();
	globalState.userProjectsDetails = [];
	globalState.currentProject = null;
});

it('preserves both halves, WBW, translations and editor preferences after undo, redo, save and reopen', async () => {
	const project = decodeProject(tutorial);
	globalState.currentProject = project;
	const { history } = getProjectSession(project);
	const track = project.content.timeline.getRecitationTrack();
	const clip = track.clips[0] as SubtitleClip;
	const verse = new Verse(
		1,
		['بسم', 'الله', 'الرحمن', 'الرحيم'].map((w) => new Word(w, w, w))
	);
	vi.spyOn(Quran, 'getVerse').mockResolvedValue(verse);
	project.content.projectTranslation.versesTranslations['eng-mustafakhattaba']['1:1'] =
		'In the name of Allah';
	const fetchVerse = vi
		.spyOn(project.content.projectTranslation, 'downloadVerseTranslation')
		.mockRejectedValue(new Error('offline'));
	const before = encodeProject(project);
	project.projectEditorState.timeline.cursorPosition = 1410;
	expect(await track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition)).toBe(
		true
	);
	expect(fetchVerse).not.toHaveBeenCalled();
	const split = encodeProject(project);
	expect(track.clips.length).toBe(9);
	expect(history.undo()).toBe(true);
	expect(encodeProject(project).content).toEqual(before.content);
	expect(history.redo()).toBe(true);
	expect(encodeProject(project).content).toEqual(split.content);
	project.projectEditorState.stylesEditor.selectedSubtitles = [clip];
	project.projectEditorState.timeline.zoom = 123;
	for (const tab of Object.values(ProjectEditorTabs)) project.projectEditorState.currentTab = tab;
	await ProjectService.saveAndIndex(project);
	expect(history.dirty).toBe(false);
	const data = disk.get('/test/v4/projects/' + project.detail.id + '.json')!;
	expect(data).not.toContain('__className');
	expect(data).not.toContain('selectedSubtitles');
	globalState.currentProject = null;
	const loaded = await ProjectService.load(project.detail.id);
	const subtitles = loaded.content.timeline.getRecitationTrack();
	expect(subtitles).toBeInstanceOf(SubtitleTrack);
	expect(loaded.projectEditorState.timeline.zoom).toBe(123);
	expect(loaded.projectEditorState.currentTab).toBe(ProjectEditorTabs.Export);
	for (const index of [0, 1]) {
		const part = subtitles.clips[index] as SubtitleClip;
		expect(part.id).toBe(track.clips[index].id);
		expect(part.alignmentMetadata?.words.length).toBeGreaterThan(0);
		expect(Object.values(part.translations)[0]).toBeInstanceOf(VerseTranslation);
	}
	expect(nativeMedia(loaded).audios).toHaveLength(1);
});

it('leaves the previous file usable when staging or publication fails', async () => {
	const project = decodeProject(tutorial);
	await ProjectService.saveAndIndex(project);
	const { history } = getProjectSession(project);
	history.track('rename', () => (project.detail.name = 'changed'));
	for (const operation of [writeTextFile, rename]) {
		vi.mocked(operation).mockRejectedValueOnce(new Error('disk'));
		await expect(ProjectService.saveAndIndex(project)).rejects.toThrow('disk');
		expect((await ProjectService.load(project.detail.id)).detail.name).toBe(tutorial.detail.name);
		expect(history.dirty).toBe(true);
		expect([...disk.keys()].some((path) => path.endsWith('.tmp'))).toBe(false);
	}
	await ProjectService.saveAndIndex(project);
	expect((await ProjectService.load(project.detail.id)).detail.name).toBe('changed');
});

it('opens existing V4 subtitle gaps without shifting real clips or persisting placeholders', () => {
	const file = encodeProject(decodeProject(tutorial));
	const source = file.content.timeline.tracks.find(({ type }) => type === TrackType.Subtitle)!;
	const expected = source.clips.map(({ id, startTime, endTime }) => [id, startTime, endTime]);
	source.clips.splice(0, 0, {
		type: 'Silence',
		id: 501,
		startTime: 0,
		endTime: 199,
		duration: 199
	});
	source.clips.splice(2, 0, {
		type: 'Silence',
		id: 502,
		startTime: 3221,
		endTime: 3359,
		duration: 138
	});

	const project = decodeProject(file);
	const track = project.content.timeline.getRecitationTrack();
	expect(track.clips.map(({ id, startTime, endTime }) => [id, startTime, endTime])).toEqual(
		expected
	);
	expect(track.getCurrentClip(50)).toBeNull();
	expect(track.getCurrentClip(3300)).toBeNull();
	expect(source.clips[0].type).toBe('Silence');
	project.projectEditorState.subtitlesEditor.markedSubtitleStart = 50;
	const saved = encodeProject(project);
	expect(JSON.stringify(saved)).not.toContain('"type":"Silence"');
	expect(saved.preferences.subtitlesEditor).not.toHaveProperty('markedSubtitleStart');
});

it('keeps animated captions and SRT cues out of leading, internal and trailing gaps', async () => {
	const project = decodeProject(tutorial);
	const { timeline, projectTranslation } = project.content;
	const track = timeline.getRecitationTrack();
	const first = new PredefinedSubtitleClip(200, 3220, 'Other', 'نص أول', false, null, null);
	const second = new PredefinedSubtitleClip(3360, 9100, 'Other', 'نص ثان', false, null, null);
	const edition = projectTranslation.addedTranslationEditions[0].name;
	first.translations[edition] = new PredefinedSubtitleTranslation('First caption');
	second.translations[edition] = new PredefinedSubtitleTranslation('Second caption');
	const arabic = project.content.videoStyle.getStylesOfTarget('arabic');
	arabic.findStyle('font-family')!.value = 'Hafs';
	track.clips = [first, second];
	const rows = nativeCaptions(project);
	for (const time of [0, first.endTime, 3300, second.endTime, second.endTime + 500]) {
		expect(track.getCurrentClip(time)).toBeNull();
		const frame = rows.find(({ start, end }) => start <= time && time < end)!;
		expect(
			frame.rows.filter(({ id, runs }) => (id === 'arabic' || id === edition) && runs.length)
		).toEqual([]);
	}
	for (const clip of [first, second]) {
		const frame = rows.find(({ start }) => start === clip.startTime)!;
		const arabic = frame.rows.find(({ id }) => id === 'arabic')!;
		expect(arabic.runs.length).toBeGreaterThan(0);
		expect(arabic.ranges).toEqual([[clip.startTime, clip.endTime]]);
	}
	const exported = await generateSubtitles(project, {
		subtitleFormat: 'SRT',
		includedTarget: { [edition]: true },
		exportVerseNumbers: {},
		arabicTextFormat: 'Plain',
		customFileName: ''
	});
	expect(exported.count).toBe(2);
	expect(exported.fileContent).toContain('00:00:00,200 --> 00:00:03,220');
	expect(exported.fileContent).toContain('00:00:03,360 --> 00:00:09,100');
});

it('drops obsolete subtitle image paths when opening and saving a project', () => {
	const file = encodeProject(decodeProject(tutorial));
	const source = file.content.timeline.tracks.find(({ type }) => type === TrackType.Subtitle)!;
	const subtitle = source.clips.find(({ type }) => type === 'quran-verse')!;
	subtitle.associatedImagePath = '/obsolete/subtitle.png';

	const reopened = decodeProject(file);
	expect(
		reopened.content.timeline.getRecitationTrack().getClipById(subtitle.id)
	).not.toHaveProperty('associatedImagePath');
	expect(JSON.stringify(encodeProject(reopened))).not.toContain('associatedImagePath');
});

it('keeps private media and the styled banner in a duplicate and a simulated archive', async () => {
	const project = decodeProject(tutorial);
	const folder = await ProjectService.getAssetFolderForProject(project.detail.id);
	disk.set(folder, '');
	disk.set(folder + '/audio.mp3', 'audio');
	disk.set(folder + '/banner.png', 'image');
	project.content.assets[0].filePath = folder + '/audio.mp3';
	project.content.videoStyle.getStylesOfTarget('global').findStyle('ayah-container-image')!.value =
		folder + '/banner.png';
	await ProjectService.saveAndIndex(project);
	const copy = await ProjectService.duplicate(project.detail.id);
	expect(copy.detail.id).not.toBe(project.detail.id);
	expect(copy.content.assets[0].filePath).toBe(
		(await ProjectService.getAssetFolderForProject(copy.detail.id)) + '/audio.mp3'
	);
	expect(disk.get(copy.content.assets[0].filePath)).toBe('audio');
	vi.spyOn(QPCFontProvider, 'loadImportedFonts').mockResolvedValue([]);
	vi.mocked(invoke).mockResolvedValueOnce(undefined);
	await ProjectService.exportProjectPackage(copy, 'test.qc');
	const manifest = vi.mocked(invoke).mock.calls.at(-1)![1] as {
		projectJson: string;
		assets: unknown[];
		linkedImages: Array<{ kind: string; styleId: string; fileName: string; sourcePath: string }>;
	};
	expect(manifest.linkedImages).toMatchObject([
		{
			kind: 'style',
			styleId: 'ayah-container-image',
			sourcePath: expect.stringContaining(String(copy.detail.id))
		}
	]);
	vi.mocked(invoke).mockResolvedValueOnce({
		project: JSON.parse(manifest.projectJson),
		assets: manifest.assets,
		linkedImages: manifest.linkedImages
	});
	vi.spyOn(
		copy.content.videoStyle.constructor.prototype,
		'ensureStylesSchemaUpToDate'
	).mockResolvedValue(undefined);
	await ProjectService.importProjectPackage('test.qc');
	const latest = globalState.userProjectsDetails[0];
	expect(latest.id).not.toBe(copy.detail.id);
	const imported = await ProjectService.load(latest.id);
	expect(imported.content.assets[0].filePath).toContain(String(latest.id));
	expect(
		imported.content.videoStyle.getStylesOfTarget('global').findStyle('ayah-container-image')!.value
	).toBe(
		(await ProjectService.getAssetFolderForProject(latest.id)) +
			'/' +
			manifest.linkedImages[0].fileName
	);
});

it('refuses unversioned projects before overwriting or importing anything', async () => {
	const legacy = new Project(new ProjectDetail('Legacy', '')).toJSON();
	expect(() => decodeProject(legacy)).toThrow();
	await expect(
		ProjectService.importProjectsBackup([legacy as { detail: { id: number } }])
	).rejects.toThrow();
	expect(disk.size).toBe(0);
});

it('refuses to replace an existing file from an unbound copy, even on retry', async () => {
	const file = '/test/v4/projects/' + tutorial.detail.id + '.json';
	disk.set(file, JSON.stringify(tutorial));
	const copy = decodeProject(tutorial);
	copy.detail.name = 'Replacement';
	await expect(ProjectService.save(copy)).rejects.toThrow('Project already exists');
	await expect(ProjectService.save(copy)).rejects.toThrow('Project already exists');
	expect(disk.get(file)).toBe(JSON.stringify(tutorial));
	const owner = await ProjectService.load(copy.detail.id);
	owner.detail.name = 'Authorized update';
	await ProjectService.save(owner);
	expect((await ProjectService.load(copy.detail.id)).detail.name).toBe('Authorized update');
});

it('rejects a stale batch write after an editor save of the same id', async () => {
	const project = decodeProject(tutorial);
	await ProjectService.saveAndIndex(project);
	const batch = await ProjectService.load(project.detail.id);
	project.detail.name = 'Edited';
	await ProjectService.saveAndIndex(project);
	await expect(ProjectService.saveAndIndex(batch)).rejects.toThrow('Stale project revision');
	expect((await ProjectService.load(project.detail.id)).detail.name).toBe('Edited');
});

it('keeps ISO text literal and rejects malformed recitation tracks', () => {
	const data = structuredClone(tutorial);
	const iso = '2026-01-02T03:04:05.000Z';
	data.detail.name = iso;
	const clip = data.content.timeline.tracks[1].clips[0];
	Object.assign(clip, { text: iso });
	const project = decodeProject(data);
	expect(project.detail.name).toBe(iso);
	expect(project.detail.createdAt).toBeInstanceOf(Date);
	expect((project.content.timeline.tracks[1].clips[0] as SubtitleClip).text).toBe(iso);
	clip.type = 'Asset';
	expect(() => decodeProject(data)).toThrow();
});

it('includes pending edits when saving metadata from the editor', async () => {
	const project = decodeProject(tutorial);
	globalState.currentProject = project;
	await ProjectService.saveAndIndex(project);
	project.detail.reciter = 'Updated';
	project.content.assets[0].filePath = 'edited.mp3';
	await ProjectService.saveDetail(project.detail);
	const loaded = await ProjectService.load(project.detail.id);
	expect(loaded.detail.reciter).toBe('Updated');
	expect(loaded.content.assets[0].filePath).toBe('edited.mp3');
});

it('reserves the entire batch before deleting projects and releases acquired folders on conflict', async () => {
	const project = decodeProject(tutorial);
	await ProjectService.saveAndIndex(project);
	const ipc = vi.mocked(invoke);
	ipc.mockClear();
	ipc
		.mockResolvedValueOnce('first')
		.mockRejectedValueOnce('MEDIA_IN_USE')
		.mockResolvedValueOnce(undefined);
	await expect(ProjectService.deleteMany([project.detail.id, 123])).rejects.toThrow();
	expect(ipc).toHaveBeenLastCalledWith('end_media_removal', { token: 'first' });
	expect((await ProjectService.load(project.detail.id)).detail.id).toBe(project.detail.id);
	expect(globalState.userProjectsDetails).toHaveLength(1);
});

it('refuses late saves from deleted sessions even if the same identifier is reused', async () => {
	const old = decodeProject(tutorial);
	await ProjectService.saveAndIndex(old);
	await ProjectService.delete(old.detail.id);
	await expect(ProjectService.saveAndIndex(old)).rejects.toThrow('Stale project revision');
	expect(globalState.userProjectsDetails).toHaveLength(0);
	await expect(ProjectService.load(old.detail.id)).rejects.toThrow('not found');
	const next = decodeProject(tutorial);
	next.detail.name = 'Restored';
	await ProjectService.saveAndIndex(next);
	await expect(ProjectService.saveAndIndex(old)).rejects.toThrow('Stale project revision');
	expect((await ProjectService.load(next.detail.id)).detail.name).toBe('Restored');
});

it('derives saved durations from both bounds and validates them on read', () => {
	const project = decodeProject(tutorial);
	const clip = project.content.timeline.tracks[1].clips[0];
	const mediaClip = new AssetClip(86_400_000.1234, 86_400_000.1246, 1);
	expect(mediaClip.duration).toBe(0.002);
	clip.endTime += 42;
	const data = encodeProject(project);
	const saved = data.content.timeline.tracks[1].clips[0];
	expect(saved.duration).toBe(clip.endTime - clip.startTime);
	const media = data.content.timeline.tracks.find((track) => track.type === 'Audio')!.clips[0];
	media.sourceStartTime = -1;
	expect(() => decodeProject(data)).toThrow('Invalid media reference');
	media.sourceStartTime = 0;
	saved.duration++;
	expect(() => decodeProject(data)).toThrow('Invalid clip');
});

it.each(['switch', 'edit', 'failure'])(
	'stages subtitle additions and edits until translations arrive (%s)',
	async (mode) => {
		const project = decodeProject(tutorial);
		globalState.currentProject = project;
		const { history } = getProjectSession(project);
		const track = project.content.timeline.getRecitationTrack();
		const clip = track.clips[0] as SubtitleClip;
		project.projectEditorState.timeline.cursorPosition = track.getDuration().ms + 500;
		const verse = new Verse(1, [new Word('word', 'word', 'one')]);
		const spy = vi.spyOn(project.content.projectTranslation, 'downloadVerseTranslation');
		if (mode === 'failure') spy.mockRejectedValue(new Error('offline'));
		else spy.mockResolvedValue('prepared');
		const before = encodeProject(project);
		const editing = track.editSubtitle(clip, verse, 0, 0, 1);
		const adding = track.addSubtitle(
			verse,
			0,
			0,
			1,
			project.projectEditorState.timeline.cursorPosition
		);
		expect(history.inTransaction).toBe(false);
		expect(spy).toHaveBeenCalledTimes(2);
		if (mode === 'switch') globalState.currentProject = decodeProject(tutorial);
		if (mode === 'edit') history.track('rename', () => (project.detail.name = 'new name'));
		if (mode === 'failure') {
			await expect(editing).rejects.toThrow('offline');
			await expect(adding).rejects.toThrow('offline');
		} else {
			expect(await Promise.all([editing, adding])).toEqual([false, false]);
		}
		expect(encodeProject(project).content).toEqual(before.content);
		expect(encodeProject(globalState.currentProject).content).toEqual(before.content);
		expect(history.canUndo).toBe(mode === 'edit');
	}
);

it('refuses missing editor tracks and null preferences before import', async () => {
	for (const track of tutorial.content.timeline.tracks) {
		const file = structuredClone(tutorial);
		file.content.timeline.tracks = file.content.timeline.tracks.filter((t) => t.id !== track.id);
		await expect(ProjectService.importProject(file)).rejects.toThrow('Missing editor track');
	}
	const file = structuredClone(tutorial);
	Object.assign(file.preferences, { timeline: null });
	await expect(ProjectService.importProject(file)).rejects.toThrow('Invalid editor preferences');
	expect(disk.size).toBe(0);
});

it('keeps the submitted revision and leaves the previous export queue untouched', async () => {
	const project = decodeProject(tutorial);
	const id = project.detail.id;
	disk.set('/test/exports/' + id + '.json', 'previous');
	const saving = ExportService.saveProject(project);
	project.detail.name = 'Edited later';
	await saving;
	expect(disk.get('/test/exports/' + id + '.json')).toBe('previous');
	expect(disk.has('/test/v4/exports/' + id + '.json')).toBe(true);
	expect((await ExportService.loadProject(id)).detail.name).toBe(tutorial.detail.name);
});

it('keeps unsaved changes in the editor when an edit overlaps navigation', async () => {
	const project = decodeProject(tutorial);
	globalState.currentProject = project;
	const leaving = saveBeforeLeave(project);
	const { history } = getProjectSession(project);
	history.track('edit', () => (project.detail.name = 'Edited later'));
	expect(await leaving).toBe(false);
	expect(history.dirty).toBe(true);
	expect(globalState.userProjectsDetails[0].name).toBe(tutorial.detail.name);
	expect(await saveBeforeLeave(project)).toBe(true);
	expect((await ProjectService.load(project.detail.id)).detail.name).toBe('Edited later');
});

it('keeps distinct child types for constructors with the same runtime name', () => {
	const First = class Container extends SerializableBase {};
	const Second = class Container extends SerializableBase {};
	SerializableBase.registerChildClass(First, 'child', ProjectDetail);
	SerializableBase.registerChildClass(Second, 'child', VerseTranslation);
	expect(First.fromJSON({ child: {} })).toMatchObject({ child: expect.any(ProjectDetail) });
	expect(Second.fromJSON({ child: {} })).toMatchObject({ child: expect.any(VerseTranslation) });
});

it('shares automatic WBW cuts with the editor without losing review flags or touching a different project', async () => {
	const project = decodeProject(tutorial);
	const other = decodeProject(tutorial);
	globalState.currentProject = other;
	const otherBefore = encodeProject(other);
	const { history } = getProjectSession(project);
	const track = project.content.timeline.getRecitationTrack();
	const clip = track.clips[0] as SubtitleClip;
	clip.comeFromIA = true;
	clip.needsReview = true;
	const verse = new Verse(
		1,
		['a', 'b', 'c', 'd'].map((w) => new Word(w, w, w))
	);
	vi.spyOn(Quran, 'getVerse').mockResolvedValue(verse);
	const download = vi.spyOn(project.content.projectTranslation, 'downloadVerseTranslation');
	const before = encodeProject(project);
	download.mockRejectedValueOnce(new Error('offline'));
	await expect(splitSubtitleClipLocally(clip, 1, project)).rejects.toThrow('offline');
	expect(encodeProject(project).content).toEqual(before.content);
	expect(history.canUndo).toBe(false);
	download.mockResolvedValue('prepared');
	const right = await splitSubtitleClipLocally(clip, 1, project);
	expect(right).toMatchObject({ startWordIndex: 2, comeFromIA: true, needsReview: true });
	expect(right!.alignmentMetadata?.words[0].start).toBe(0);
	expect(history.undo()).toBe(true);
	expect(encodeProject(project).content).toEqual(before.content);
	expect(encodeProject(other)).toEqual(otherBefore);
	expect(getProjectSession(other).history.canUndo).toBe(false);
});

it('rolls back the first automatic boundary if another boundary of the same segment fails', async () => {
	const project = decodeProject(tutorial);
	const { history } = getProjectSession(project);
	const clip = project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
	const verse = new Verse(
		1,
		['a', 'b', 'c', 'd'].map((w) => new Word(w, w, w))
	);
	vi.spyOn(Quran, 'getVerse').mockResolvedValueOnce(verse).mockResolvedValueOnce(undefined);
	vi.spyOn(project.content.projectTranslation, 'downloadVerseTranslation').mockResolvedValue(
		'prepared'
	);
	const before = encodeProject(project);
	const result = await applyAiSubtitleSplitValidationSuccess(
		[
			{
				candidate: {
					subtitle: clip,
					segmentIndex: 1,
					verseKey: '1:1',
					startTime: clip.startTime,
					endTime: clip.endTime,
					wordCount: 4,
					maxWords: 2,
					words: ['a', 'b', 'c', 'd'].map((arabic, index) => ({ index, arabic }))
				},
				chunkEndWordIndexes: [0, 1, 3]
			}
		],
		project
	);
	expect(result.erroredSegments).toBe(1);
	expect(result.appliedSplits).toBe(0);
	expect(encodeProject(project).content).toEqual(before.content);
	expect(history.canUndo).toBe(false);
	expect(history.inTransaction).toBe(false);
});

it('round trips every extra track, selected audio, locked tracks and bindings for export', async () => {
	const project = decodeProject(tutorial);
	const { timeline, assets } = project.content;
	const secondAudio = new AssetTrack(TrackType.Audio);
	const source = new AssetClip(0, 1000, assets[0].id);
	secondAudio.clips.push(source);
	const secondVideo = new AssetTrack(TrackType.Video);
	const secondText = new CustomTextTrack();
	secondText.clips.push(new CustomTextClip(VideoStyleFactory.createCustomCategory()));
	timeline.tracks.push(secondAudio, secondVideo, secondText);
	timeline.analysisTrackId = secondAudio.id;
	secondAudio.name = 'Récitation';
	secondAudio.locked = true;
	const cue = timeline.getRecitationTrack().clips.find((clip) => clip instanceof SubtitleClip)!;
	cue.audioClipId = source.id;
	const before = encodeProject(project).content.timeline;
	await ProjectService.saveAndIndex(project);
	const restored = await ProjectService.load(project.detail.id);
	expect(encodeProject(restored).content.timeline).toEqual(before);
	const restoredTimeline = restored.content.timeline;
	expect(restoredTimeline.tracks.at(-1)).toBeInstanceOf(CustomTextTrack);
	expect(restoredTimeline.getMediaTrack(TrackType.Audio).id).toBe(secondAudio.id);
	expect(nativeMedia(restored).audios).toHaveLength(2);
	await ExportService.saveProject(restored);
	expect(disk.has('/test/v4/exports/' + restored.detail.id + '.json')).toBe(true);
	const broken = encodeProject(restored);
	const subtitles = broken.content.timeline.tracks.find(({ type }) => type === 'Subtitle')!;
	subtitles.clips.find(({ id }) => id === cue.id)!.audioClipId = -1;
	expect(() => decodeProject(broken)).toThrow('Invalid subtitle audio binding');
});

it('publishes the second project kind through the same file adapter and orders same-tick operations', async () => {
	const files = projectFiles(() => ProjectService.ensureFolder('v4/talk'));
	const store = new ProjectStore(files, talkCodec);
	const session = talkCodec.decode(fixture());
	const tracks = session.document.content.timeline.tracks;
	const text = selectTrack(tracks, 'CustomClip', 5).clips;
	const source = selectTrack(tracks, 'CustomClip', 6).clips;
	const [fr] = translationTracks(source, ['fr']);
	session.history.track('split and translate', () => {
		splitClip(text, 0, { ...text[0], id: 7, startTime: 1250, duration: 750, text: 'mots' });
		text[0].text = 'Quelques';
		fr.clips[0].translation.text = 'Au nom de Dieu';
	});
	const save = store.save(session);
	const reading = store.load(42);
	expect(session.history.undo()).toBe(true);
	await save;
	const restored = await reading;
	expect(session.history.dirty).toBe(true);
	expect(session.history.redo()).toBe(true);
	expect(session.history.dirty).toBe(false);
	expect(restored.document).toEqual(session.document);
	expect(restored.document.content.timeline.tracks).toHaveLength(6);
	expect(await store.detail(42)).toEqual({ ...session.document.detail, kind: 'test-talk' });
	const otherKind = new ProjectStore(files, { ...talkCodec, kind: 'other' });
	await expect(otherKind.delete(42)).rejects.toThrow('Invalid V4 project');
	expect(await store.detail(42)).toEqual({ ...session.document.detail, kind: 'test-talk' });
	const path = '/test/v4/talk/42.json';
	expect(rename).toHaveBeenCalledWith(expect.stringMatching(/42\.json\..+\.tmp$/), path);
	expect(JSON.parse(disk.get(path)!)).toEqual(restored.document);
	await expect(ProjectService.load(42, false, 'v4/talk')).rejects.toThrow('Invalid V4 project');
	restored.history.track('rename', () => (restored.document.detail.name = 'Session B'));
	const update = store.save(restored);
	const conflict = store.save(session);
	const deleting = store.delete(42);
	const late = store.save(restored);
	await update;
	await expect(conflict).rejects.toThrow('Stale project revision');
	await deleting;
	await expect(late).rejects.toThrow('Stale project revision');
	expect(disk.has(path)).toBe(false);
	expect(globalState.currentProject).toBeNull();
});

it('renders the only populated media track even after an empty track moves ahead of it', () => {
	const project = decodeProject(tutorial);
	const { timeline } = project.content;
	const voice = timeline.getTrack(TrackType.Audio);
	const first = new AssetTrack(TrackType.Audio);
	timeline.addTrack(first);
	expect(timeline.getRecitationTrack()).toBeInstanceOf(SubtitleTrack);
	expect(timeline.getFirstTrack(TrackType.Audio)).toBe(first);
	expect(() => timeline.getTrack(TrackType.Audio)).toThrow('Ambiguous track');
	expect(timeline.getTrack(TrackType.Audio, voice.id)).toBe(voice);
	expect(nativeMedia(project).audios).toHaveLength(1);
	expect(timeline.getMediaTrack(TrackType.Audio)).toBe(voice);
	project.detail.updateVideoDetailAttributes(timeline);
	expect(project.detail.duration.ms).toBe(voice.getDuration().ms);
	expect(timeline.getFirstTrack(TrackType.Audio)).toBe(first);
});

it.each([null, 'invalid', 12])(
	'rejects invalid project dates before indexing the library (%s)',
	(date) => {
		const data = structuredClone(tutorial);
		Object.assign(data.detail, { updatedAt: date });
		expect(() => decodeProject(data)).toThrow('Invalid project date');
	}
);

it('rolls back a command that edits the content of a locked track', () => {
	const project = decodeProject(tutorial);
	const { history } = getProjectSession(project);
	const track = project.content.timeline.getRecitationTrack();
	const clip = track.clips[0];
	track.locked = true;
	const start = clip.startTime;
	const name = project.detail.name;

	expect(() =>
		history.track('edit source', () => {
			project.detail.name = 'changed';
			clip.startTime += 1;
		})
	).toThrow('Locked timeline track');

	expect(clip.startTime).toBe(start);
	expect(project.detail.name).toBe(name);
	expect(history.canUndo).toBe(false);
	expect(() => track.clips.splice(0, 1)).toThrow('Locked timeline track');
	history.track('toggle locked track output', () => {
		track.hidden = true;
	});
	expect(track.hidden).toBe(true);
	expect(history.undo()).toBe(true);
	expect(track.hidden).toBe(false);
});

it('tracks edits through a track retained before opening the editor session', () => {
	const project = decodeProject(tutorial);
	const track = project.content.timeline.getTrack(TrackType.Video);
	const { history } = getProjectSession(project);
	history.track('insert video', () =>
		track.clips.push(new AssetClip(0, 5000, project.content.assets[0].id))
	);
	expect(history.undo()).toBe(true);
	expect(track.clips).toHaveLength(0);
	expect(history.redo()).toBe(true);
	expect(track.clips).toHaveLength(1);
});

it('isolates identical clip IDs, alignment edits, style history and save snapshots from the visible project', async () => {
	const background = decodeProject(tutorial);
	const visible = decodeProject(tutorial);
	globalState.currentProject = visible;
	const track = background.content.timeline.getRecitationTrack();
	const other = visible.content.timeline.getRecitationTrack();
	const clip = track.clips[0] as SubtitleClip;
	const peer = other.clips[0] as SubtitleClip;
	expect(clip.id).toBe(peer.id);
	const before = JSON.stringify(encodeProject(visible));
	const own = getProjectSession(background).history;
	const displayed = getProjectSession(visible).history;
	const start = clip.startTime;
	const alignment = JSON.stringify(clip.alignmentMetadata);
	const view = background.projectEditorState;
	const redraw = vi.spyOn(globalState, 'updateVideoPreviewUI');
	const guard = projectTask(background);
	const active = projectTask(visible);
	const independent = projectTask(visible, true);
	globalState.shared.wbwEdit.active = true;
	globalState.shared.wbwEdit.clipId = peer.id;
	globalState.shared.wbwEdit.draftWords = [{ location: '1:1:1', start: 0, end: 1, word: 'a' }];
	globalState.currentProject = null;
	globalState.currentProject = visible;
	expect(active()).toBe(false);
	expect(globalState.shared.wbwEdit.active).toBe(false);
	expect(globalState.shared.wbwEdit.draftWords).toEqual([]);
	expect(independent()).toBe(true);
	expect(guard()).toBe(true);
	// Aucune lecture des panneaux n'est permise pendant ces commandes.
	Object.defineProperty(background, 'projectEditorState', {
		configurable: true,
		get() {
			throw new Error('Editor access');
		}
	});
	try {
		const words = clip.alignmentMetadata!.words.map((word) => ({ ...word }));
		expect(applyManualWordTimings(background, peer, words)).toBe(false);
		expect(applyManualWordTimings(background, clip, words)).toBe(true);
		expect(clip.wbwTimestampsManuallyEdited).toBe(true);
		words[0].end += 1;
		expect(clip.alignmentMetadata!.words[0].end).not.toBe(words[0].end);
		expect(own.undo()).toBe(true);
		expect(JSON.stringify(clip.alignmentMetadata)).toBe(alignment);
		expect(track.applyVisualMerge([peer, clip], 'both')).toBe(false);
		expect(() => own.track('foreign clip', () => track.clips.push(peer))).toThrow(/two histories/);
		expect(track.clips).not.toContain(peer);
		expect(() =>
			own.track('foreign alignment', () => (clip.alignmentMetadata = peer.alignmentMetadata))
		).toThrow(/two histories/);
		clip.setStartTime(start + 1.125);
		expect(clip.startTime).toBe(start + 1.125);
		expect(guard()).toBe(false);
		expect(own.undo()).toBe(true);
		expect(clip.startTime).toBe(start);
		expect(JSON.stringify(clip.alignmentMetadata)).toBe(alignment);
		expect(own.canUndo).toBe(false);
		expect(own.redo()).toBe(true);
		const styles = background.content.videoStyle.getStylesOfTarget('arabic');
		const family = styles.findStyle('font-family')!.value;
		styles.setStyle('font-family', 'isolation-test');
		expect(styles.findStyle('font-family')!.value).toBe('isolation-test');
		expect(own.undo()).toBe(true);
		expect(styles.findStyle('font-family')!.value).toBe(family);
	} finally {
		Object.defineProperty(background, 'projectEditorState', {
			value: view,
			configurable: true,
			enumerable: true,
			writable: true
		});
	}
	expect(redraw).not.toHaveBeenCalled();
	expect(displayed.canUndo).toBe(false);
	expect(displayed.dirty).toBe(false);
	expect(JSON.stringify(encodeProject(visible))).toBe(before);
	const copy = decodeProject(encodeProject(background));
	expect(copy.content.timeline.getRecitationTrack().clips[0].startTime).toBe(start + 1.125);
});
