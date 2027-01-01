import Settings from '$lib/classes/settings/Settings.svelte';
import Exporter from '$lib/services/export/Exporter';
import ExportFileService from '$lib/services/export/ExportFileService';
import { Batch } from '$lib/classes/project/Batch';
import { VersionService } from '$lib/services/app/VersionService.svelte';
import { reportProject, createDraft, deliver } from '$lib/services/app/feedback';
import { BatchService } from '$lib/services/batch/BatchService';
import { Status } from '$lib/classes/project/Status';
import { openProject } from '$lib/editor/session/openProject';
import { filterStandaloneProjects } from '$lib/components/home/homeExplorer';
import RecitersManager, { reciterCalligraphies } from '$lib/classes/quran/Reciter';
import { readFileSync } from 'node:fs';
import { readStyles, saveStyles } from '$lib/classes/styles/styleDocument';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { applyManualWordTimings } from '$lib/services/segmentation/review';
import { projectTask } from '$lib/services/providers/projectTask';
import { fixture, talkCodec } from '../../core/talk';
import { ProjectStore } from '$lib/core/ProjectStore';
import { quranPart, textPart } from '$lib/core/speechParts';
import { projectFiles } from '$lib/platform/atomicWrite';
import { selectTrack, splitClip, translationTracks } from '$lib/core/tracks';
import { applyAiSubtitleSplitValidationSuccess } from '$lib/services/ai/AiSubtitleSplittingService';
import { splitSubtitleClipLocally } from '$lib/services/segmentation/split';
import { SerializableBase } from '$lib/classes/serialization/SerializableBase';
import ExportQueue from '$lib/services/export/ExportQueue';
import ModalManager from '$lib/components/modals/ModalManager';
import { removeAllSubtitles } from '$lib/components/projectEditor/timeline/timelineActions';
import { removeSubtitles } from '$lib/services/subtitles/SubtitleActions';
import { refreshSegmentationContextFromTrack } from '$lib/services/segmentation/context';
import {
	prepareWindowClose,
	saveBeforeLeave,
	saveForLeave,
	startAutosave
} from '$lib/editor/session/saveBeforeLeave';
import toast from 'svelte-5-french-toast';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { beforeEach, expect, it, vi } from 'vitest';
import { readTextFile, rename, writeTextFile } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Project } from '$lib/classes/project/Project';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectEditorTabs, TrackType } from '$lib/classes/enums';
import {
	SubtitleClip,
	acceptReviewIssue,
	isClipPendingVerification,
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
import { reviewTranslation } from '$lib/editor/translations/translationEdits';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import ExportService from '$lib/services/export/ExportService';
import { ProjectService } from '$lib/services/project/ProjectService';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	applyTimelineEdit,
	copyTimelineClips,
	pasteTimelineClips,
	planTimelineMove,
	duplicateTimelineClips
} from '$lib/editor/timeline/timelineEdits';
import { ayahRanges, nativeCaptions } from '$lib/render/nativeCaptions';
import { generateSubtitles } from '$lib/services/export/subtitleContent';
import { nativeMedia } from '$lib/render/nativeProject';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import { library, type Resource } from '$lib/services/translations/translationCatalog.svelte';
import tutorial from '../../../../fixtures/projects/1774428451900961.json';

vi.mock('$lib/services/project/projectThumbnail', () => ({
	scheduleThumbnail: vi.fn(),
	deleteThumbnail: vi.fn(async () => {})
}));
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
	readTextFile: vi.fn(async (path: string) => disk.get(path)),
	remove: async (path: string, options?: { recursive?: boolean }) => {
		if (options?.recursive)
			for (const file of disk.keys()) if (file.startsWith(path + '/')) disk.delete(file);
		disk.delete(path);
	},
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
	join: async (...parts: string[]) => parts.join('/').replaceAll('//', '/').replace(/[/]+$/, '')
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

it('refreshes stale verse bounds from the recitation track without editing the saved clips', () => {
	const file = encodeProject(decodeProject(tutorial));
	file.detail.verseRange = { parts: [{ surah: 1, verseStart: 2, verseEnd: 7 }] };
	const project = decodeProject(file);
	const parts = [{ surah: 1, verseStart: 1, verseEnd: 7 }];
	expect(project.detail.verseRange.parts).toEqual(parts);
	const saved = encodeProject(project);
	expect(saved.detail.verseRange).toEqual({ parts });
	expect(saved.content).toEqual(file.content);
	expect(file.detail.verseRange).toEqual({ parts: [{ surah: 1, verseStart: 2, verseEnd: 7 }] });
});

it.each(['speech', 'recitation'] as const)(
	'repairs stale %s progress without relabeling or rewriting translations',
	async (kind) => {
		const project =
			kind === 'speech'
				? await ProjectService.createEmptyProject({ name: 'Speech', kind })
				: decodeProject(tutorial);
		const catalog = project.content.projectTranslation;
		if (kind === 'speech') {
			const fr = (await catalog.addLanguage(
				project,
				'French',
				new Edition('local', 'local', '', 'French', 'ltr', '', '', '', '')
			))!;
			const track = getSpeechTrack(project);
			track.addTranscript('One', 1000);
			track.addTranscript('Two', 2000);
			const first = track.clips[0] as SpeechClip;
			first.translations[fr.name].textPart(first.parts[0].id).text = 'Un';
			first.translations[fr.name].updateStatus('reviewed', fr, project);
		} else {
			const name = catalog.addedTranslationEditions[0].name;
			project.content.timeline.getRecitationTrack().clips = [0, 1].map((i) => {
				const clip = new SubtitleClip(i * 1000, (i + 1) * 1000, 1, 1, i, i, 'A', [], false, false);
				clip.translations[name] = new VerseTranslation('Texte', i ? 'to review' : 'reviewed');
				return clip;
			});
		}
		const name = catalog.addedTranslationEditions[0].name;
		project.detail.translations[name] = { label: 'Mon édition', percentage: 100 };
		const file = encodeProject(project);
		const reopened = decodeProject(file);
		expect(reopened.detail.translations[name]).toEqual({ label: 'Mon édition', percentage: 50 });
		expect(getProjectSession(reopened).history.dirty).toBe(false);
		expect(encodeProject(reopened).content).toEqual(file.content);
		expect(decodeProject(encodeProject(reopened)).detail.translations[name].percentage).toBe(50);
		expect(file).toEqual(encodeProject(project));
		const track = reopened.content.timeline.getSubtitleTrack();
		expect(duplicateTimelineClips(reopened, [track.clips[1].id], 3000)).toHaveLength(1);
		expect(decodeProject(encodeProject(reopened)).detail.translations[name]).toEqual({
			label: 'Mon édition',
			percentage: 33
		});
		const edition = reopened.content.projectTranslation.getEditionFromName(name);
		const last = track.clips[2] as SubtitleClip | SpeechClip;
		const { history } = getProjectSession(reopened);
		history.track('review translation', () => {
			if (last instanceof SubtitleClip) reviewTranslation(reopened, last, edition);
			else {
				const translation = last.translations[name];
				translation.textPart(last.parts[0].id).text = 'Deux';
				translation.updateStatus('reviewed', edition, reopened);
			}
		});
		expect(reopened.detail.translations[name]).toEqual({ label: 'Mon édition', percentage: 66 });
		expect(decodeProject(encodeProject(reopened)).detail.translations[name]).toEqual({
			label: 'Mon édition',
			percentage: 66
		});
	}
);

it('refreshes catalogue labels on replacement and preserves explicit labels during recounts', async () => {
	const project = decodeProject(tutorial);
	const catalog = project.content.projectTranslation;
	const edition = new Edition('fr', 'fr', 'Auteur', 'French', 'ltr', '', '', '', '');
	const texts = { '1:1': 'Au nom de Dieu' };
	await catalog.addTranslationToProject(project, edition, texts);
	expect(project.detail.translations.fr.label).toBe('Auteur');
	const updated = { ...edition, title: 'Catalogue' };
	await catalog.addTranslationToProject(project, updated, texts, { replaceExisting: true });
	expect(project.detail.translations.fr.label).toBe('Catalogue');
	catalog.updateProjectPercentage(project, updated, 'Mon édition');
	await catalog.addTranslationToProject(project, edition, texts, { replaceExisting: true });
	expect(project.detail.translations.fr.label).toBe('Mon édition');
	catalog.updateProjectPercentage(project, edition, '');
	catalog.prepareClipTranslations().applyDownloadedVerses(project);
	expect(project.detail.translations.fr.label).toBe('');
});

it('refreshes Turkish credits only for matching versions and leaves saved splits intact', () => {
	const copy = structuredClone(tutorial);
	const pt = copy.content.projectTranslation;
	const id = 'qc-tur-diyanetisleri1';
	const old = pt.addedTranslationEditions[0];
	Object.assign(old, { key: id, version: '1.0', author: 'Diyanet Isleri' });
	const author = 'Elmalılı Hamdi Yazır (Eski aktarım)';
	const saved = library.catalogs.qc;
	try {
		library.catalogs.qc = {
			synced: 0,
			items: [{ id, author, title: 'Turkish · ' + author, version: '1.0' } as Resource]
		};
		const project = decodeProject(copy);
		const current = project.content.projectTranslation;
		expect(current.addedTranslationEditions[0]).toMatchObject({ key: id, author });
		expect(current.versesTranslations).toEqual(pt.versesTranslations);
		expect(encodeProject(project).content.timeline).toEqual(
			encodeProject(decodeProject(tutorial)).content.timeline
		);
		Object.assign(old, { version: '2.0' });
		expect(decodeProject(copy).content.projectTranslation.addedTranslationEditions[0].author).toBe(
			old.author
		);
	} finally {
		library.catalogs.qc = saved;
	}
});

it('splits a saved recitation with sub-microsecond residue without accepting a different end', async () => {
	const file = encodeProject(decodeProject(tutorial));
	const original = file.content.timeline.tracks.find((track) => track.type === 'Subtitle')!
		.clips[0];
	original.endTime = 3220.0000000000005;
	const project = decodeProject(file);
	globalState.currentProject = project;
	const track = project.content.timeline.getRecitationTrack();
	const { history } = getProjectSession(project);
	expect(await track.splitSubtitle(original.id, 1400, { duplicateText: true })).toBe(true);
	expect(track.clips[1].endTime).toBe(3220);
	expect(history.undo()).toBe(true);
	expect(encodeProject(project).content).toEqual(file.content);
	expect(history.redo()).toBe(true);
	const reopened = decodeProject(encodeProject(project)).content.timeline.getRecitationTrack();
	expect(reopened.clips[1].endTime).toBe(3220);
	expect(() =>
		splitClip([original], 0, { ...original, id: -1, startTime: 1400, endTime: 3220.001 })
	).toThrow('Invalid split');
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

it('keeps pasted speech saveable after adding and removing languages without changing the clipboard', async () => {
	const project = await ProjectService.createEmptyProject({ name: 'Speech', kind: 'speech' });
	const track = getSpeechTrack(project);
	const catalog = project.content.projectTranslation;
	const local = new Edition('local', 'local', '', 'French', 'ltr', '', '', '', '');
	const fr = (await catalog.addLanguage(project, 'French', local))!;
	expect(track.addTranscript('One', 1000)).toBe(true);
	const first = track.clips[0] as SpeechClip;
	first.translations[fr.name].textPart(first.parts[0].id).text = 'Un';
	const clipboard = copyTimelineClips(project, [first.id])!;
	const en = (await catalog.addLanguage(project, 'English', local))!;
	expect(pasteTimelineClips(project, clipboard, 1000)).toHaveLength(1);
	await ProjectService.save(project);
	const copy = getSpeechTrack(await ProjectService.load(project.detail.id)).clips[1] as SpeechClip;
	expect(copy.parts[0].id).not.toBe(first.parts[0].id);
	expect(copy.translations[fr.name].textPart(copy.parts[0].id).text).toBe('Un');
	expect(copy.translations[en.name].textPart(copy.parts[0].id).text).toBe('');
	catalog.removeTranslation(project, fr);
	expect(pasteTimelineClips(project, clipboard, 2000)).toHaveLength(1);
	await ProjectService.save(project);
	const last = getSpeechTrack(await ProjectService.load(project.detail.id)).clips[2] as SpeechClip;
	expect(Object.keys(last.translations)).toEqual([en.name]);
	const { history } = getProjectSession(project);
	expect(history.undo()).toBe(true);
	expect(history.undo()).toBe(true);
	expect(pasteTimelineClips(project, clipboard, 2000)).toHaveLength(1);
	const repeated = track.clips[2] as SpeechClip;
	expect(repeated.translations[fr.name].textPart(repeated.parts[0].id).text).toBe('Un');
});

it('resets only edition-dependent speech selections when pasting into the same language', async () => {
	const project = await ProjectService.createEmptyProject({ name: 'Speech', kind: 'speech' });
	const track = getSpeechTrack(project);
	const catalog = project.content.projectTranslation;
	const local = new Edition('a', 'a', '', 'French', 'ltr', '', '', '', '');
	const { name } = (await catalog.addLanguage(project, 'French', local))!;
	const verse = quranPart({ surah: 1, verse: 1, startWord: null, endWord: null });
	const manual = quranPart(verse.reference);
	const intro = textPart('One');
	expect(track.addTranscript([intro, verse, manual], 1000)).toBe(true);
	catalog.versesTranslations[name]['1:1'] = 'Au nom de Dieu';
	const first = track.clips[0] as SpeechClip;
	const tr = first.translations[name];
	tr.textPart(intro.id).text = 'Un';
	tr.manuallyEdited = true;
	tr.quranPart(manual.id).selection = {
		startUnitIndex: 0,
		endUnitIndex: 0,
		isBruteForce: true,
		manualText: 'Saisie locale'
	};
	tr.quranPart(verse.id).selection = {
		startUnitIndex: 1,
		endUnitIndex: 1,
		isBruteForce: false,
		manualText: ''
	};
	tr.status = 'reviewed';
	const clipboard = copyTimelineClips(project, [first.id])!;
	vi.spyOn(catalog, 'downloadVerseTranslation').mockResolvedValue('Par le nom de Dieu');
	await catalog.addLanguage(project, 'French', { ...local, key: 'b' }, {}, true);
	expect(pasteTimelineClips(project, clipboard, 1000)).toHaveLength(1);
	const reopened = decodeProject(encodeProject(project));
	const copy = getSpeechTrack(reopened).clips[1] as SpeechClip;
	const translated = copy.translations[name];
	expect(translated.textPart(copy.parts[0].id).text).toBe('Un');
	expect(translated.quranPart(copy.parts[1].id).selection).toBeUndefined();
	expect(translated.quranPart(copy.parts[3].id).selection?.manualText).toBe('Saisie locale');
	expect(translated.manuallyEdited).toBe(true);
	expect(translated.status).toBe('to review');
});

it('pastes verses with the current editions and their saved texts after replacing a translation', async () => {
	const project = decodeProject(tutorial);
	const track = project.content.timeline.getRecitationTrack();
	const catalog = project.content.projectTranslation;
	const clipboard = copyTimelineClips(project, [track.clips[0].id])!;
	catalog.removeTranslation(project, catalog.addedTranslationEditions[0]);
	const fr = new Edition('fr', 'fr', 'FR', 'French', 'ltr', '', '', '', '');
	expect(await catalog.addTranslationToProject(project, fr, { '1:1': 'Au nom de Dieu' })).toBe(
		true
	);
	expect(pasteTimelineClips(project, clipboard, 50000)).toHaveLength(1);
	await ProjectService.save(project);
	const saved = (
		await ProjectService.load(project.detail.id)
	).content.timeline.getRecitationTrack();
	const last = saved.clips.at(-1) as SubtitleClip;
	expect(Object.keys(last.translations)).toEqual([fr.name]);
	expect(last.translations[fr.name].text).toBe('Au nom de Dieu');
});

it('keeps pasted text out of a different SRT import with the same filename', async () => {
	const project = decodeProject(tutorial);
	const track = project.content.timeline.getRecitationTrack();
	const catalog = project.content.projectTranslation;
	const first = track.clips[0] as SubtitleClip;
	const old = new Edition('srt-1', 'demo', 'demo', 'French', 'ltr', 'srt-import', '', '', '');
	catalog.addedTranslationEditions.push(old);
	first.translations.demo = new VerseTranslation('Premier', 'fetched');
	const clipboard = copyTimelineClips(project, [first.id])!;
	catalog.removeTranslation(project, old);
	catalog.addedTranslationEditions.push(
		new Edition('srt-2', 'demo', 'demo', 'English', 'ltr', 'srt-import', '', '', '')
	);
	first.translations.demo = new VerseTranslation('First', 'fetched');
	expect(pasteTimelineClips(project, clipboard, 50000)).toHaveLength(1);
	await ProjectService.save(project);
	const saved = (
		await ProjectService.load(project.detail.id)
	).content.timeline.getRecitationTrack();
	expect((saved.clips[0] as SubtitleClip).translations.demo.text).toBe('First');
	expect((saved.clips.at(-1) as SubtitleClip).translations.demo).toMatchObject({
		text: '',
		status: 'to translate'
	});
});

it('cleans bound captions, local styles, selection and timing context when removing the source asset', async () => {
	const project = decodeProject(tutorial);
	const { timeline, assets, videoStyle } = project.content;
	const audio = timeline.getMediaTrack(TrackType.Audio).clips[0] as AssetClip;
	const asset = assets.find((item) => item.id === audio.assetId)!;
	const track = timeline.getRecitationTrack();
	const first = track.clips[0] as SubtitleClip;
	first.audioClipId = audio.id;
	expect(applyManualWordTimings(project, first, first.alignmentMetadata!.words)).toBe(true);
	expect(project.content.segmentationContext.alignedSegments[0].clipId).toBe(first.id);
	const arabic = videoStyle.getStylesOfTarget('arabic');
	arabic.overrides[first.id] = { 'font-size': 42 };
	project.projectEditorState.stylesEditor.selectedSubtitles = [first];
	globalState.currentProject = project;
	const { history } = getProjectSession(project);
	const before = encodeProject(project);
	expect(project.content.removeAsset(asset)).toBe(true);
	expect(track.clips).toHaveLength(7);
	expect(project.projectEditorState.stylesEditor.selectedSubtitles).toHaveLength(0);
	expect(arabic.overrides[first.id]).toBeUndefined();
	expect(
		project.content.segmentationContext.alignedSegments.some((s) => s.clipId === first.id)
	).toBe(false);
	expect(project.detail.duration.ms).toBe(0);
	const after = encodeProject(project);
	expect(history.undo()).toBe(true);
	expect(encodeProject(project)).toEqual(before);
	expect(history.redo()).toBe(true);
	await ProjectService.save(project);
	expect(encodeProject(await ProjectService.load(project.detail.id))).toEqual(after);
});

it.each(['recitation', 'speech'] as const)(
	'clears local keys and the project summary when removing all %s subtitles',
	async (kind) => {
		loadLocale('en');
		setLocale('en');
		vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(true);
		const project =
			kind === 'speech'
				? await ProjectService.createEmptyProject({ name: 'Speech', kind })
				: decodeProject(tutorial);
		globalState.currentProject = project;
		if (kind === 'speech') getSpeechTrack(project).addTranscript('One', 1000);
		else refreshSegmentationContextFromTrack(true, project);
		const { timeline, videoStyle } = project.content;
		const track = timeline.getSubtitleTrack();
		const id = track.clips[0].id;
		const style = videoStyle.getStylesOfTarget('arabic');
		style.setStyleForClips([id], 'font-size', 36);
		style.setKeyframe('font-size', 500, 48, [id]);
		const { history } = getProjectSession(project);
		const before = encodeProject(project);
		await removeAllSubtitles();
		expect(track.clips).toHaveLength(0);
		expect.soft(project.detail.verseRange.parts).toEqual([]);
		expect.soft(project.detail.percentageCaptioned).toBe(0);
		expect.soft(project.content.segmentationContext.alignedSegments).toHaveLength(0);
		expect.soft(style.overrides[id]).toBeUndefined();
		expect.soft(style.overrideKeyframes[id]).toBeUndefined();
		const saved = encodeProject(project);
		expect(history.undo()).toBe(true);
		expect(encodeProject(project)).toEqual(before);
		expect(history.redo()).toBe(true);
		expect(encodeProject(project)).toEqual(saved);
		expect(encodeProject(decodeProject(saved))).toEqual(saved);
	}
);

it('drops only the removed subtitle from the saved alignment and restores it on undo', () => {
	const project = decodeProject(tutorial);
	globalState.currentProject = project;
	refreshSegmentationContextFromTrack(true, project);
	const track = project.content.timeline.getRecitationTrack();
	const before = encodeProject(project);
	removeSubtitles(project, track.clips[2]);
	const reopened = decodeProject(encodeProject(project));
	expect(reopened.content.segmentationContext.alignedSegments.map((s) => s.clipId)).toEqual(
		track.clips.map((clip) => clip.id)
	);
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(encodeProject(project)).toEqual(before);
});

it('respects a locked translation when removing all subtitles', async () => {
	loadLocale('en');
	setLocale('en');
	vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(true);
	const project = decodeProject(tutorial);
	globalState.currentProject = project;
	const { timeline, projectTranslation } = project.content;
	timeline.translations[projectTranslation.addedTranslationEditions[0].name] = { locked: true };
	const before = encodeProject(project);
	await removeAllSubtitles();
	expect(encodeProject(project)).toEqual(before);
	expect(getProjectSession(project).history.canUndo).toBe(false);
});

it('drops keyframe markers for absorbed speech segments and restores them on undo', async () => {
	const project = await ProjectService.createEmptyProject({ name: 'Speech', kind: 'speech' });
	const track = getSpeechTrack(project);
	track.addTranscript('One', 1000);
	track.addTranscript('Two', 2000, 1000);
	const [first, second] = track.clips as SpeechClip[];
	const style = project.content.videoStyle.getStylesOfTarget('arabic');
	style.setStyleForClips([first.id], 'font-size', 36);
	style.setStyleForClips([second.id], 'font-size', 50);
	style.setKeyframe('font-size', 1500, 48, [second.id]);
	const { history } = getProjectSession(project);
	expect(track.mergeSubtitlesPermanently([first, second])).toBe(true);
	expect(style.getAllKeyframeTimes()).toEqual([]);
	expect(style.overrides[second.id]).toBeUndefined();
	expect(style.getEffectiveValue('font-size', first.id)).toBe(36);
	expect(history.undo()).toBe(true);
	expect(style.getAllKeyframeTimes()).toEqual([1500]);
	expect(style.overrides[second.id]['font-size']).toBe(50);
	expect(history.redo()).toBe(true);
	await ProjectService.save(project);
	expect(
		(await ProjectService.load(project.detail.id)).content.videoStyle.getAllKeyframeTimes()
	).toEqual([]);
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

it('keeps private media and the styled banner in a duplicate and a simulated archive', async () => {
	const project = decodeProject(tutorial);
	project.detail.batchId = 49123;
	project.detail.batchOrder = 4;
	const folder = await ProjectService.getAssetFolderForProject(project.detail.id);
	disk.set(folder, '');
	disk.set(folder + '/audio.mp3', 'audio');
	disk.set(folder + '/banner.png', 'image');
	const previews = (await ProjectService.getProjectsFolderPath()) + '/';
	disk.set(previews + project.detail.id + '.preview', 'thumbnail');
	project.content.assets[0].filePath = folder + '/audio.mp3';
	project.content.videoStyle.getStylesOfTarget('global').findStyle('ayah-container-image')!.value =
		folder + '/banner.png';
	await ProjectService.saveAndIndex(project);
	const saveAndIndex = ProjectService.saveAndIndex.bind(ProjectService);
	vi.spyOn(ProjectService, 'saveAndIndex').mockImplementationOnce((duplicate, update) => {
		expect(disk.get(previews + duplicate.detail.id + '.preview')).toBe('thumbnail');
		return saveAndIndex(duplicate, update);
	});
	const copy = await ProjectService.duplicate(project.detail.id);
	expect(copy.detail.batchId).toBeNull();
	expect(copy.detail.batchOrder).toBeNull();
	expect((await ProjectService.load(project.detail.id)).detail.batchId).toBe(49123);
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

/** @returns {ReturnType<typeof encodeProject>} Document membre d'un lot de test. */
function batchMember(): ReturnType<typeof encodeProject> {
	const p = decodeProject(tutorial);
	p.detail.batchId = 49123;
	p.detail.batchOrder = 4;
	return encodeProject(p);
}

it.each(['json', 'qc'])(
	'makes a single .%s project from a batch reachable without the original batch',
	async (format) => {
		const data = batchMember();
		if (format === 'json') await ProjectService.importProject(data);
		else {
			vi.mocked(invoke).mockResolvedValueOnce({
				version: 1,
				project: data,
				assets: data.content.assets.map(({ id }: { id: number }) => ({
					id,
					fileName: id + '.mp4',
					size: 1
				}))
			});
			await ProjectService.importProjectPackage('standalone.qc');
		}
		await ProjectService.loadUserProjectsDetails();
		const [summary] = globalState.userProjectsDetails;
		expect(summary).toBeDefined();
		expect(filterStandaloneProjects([summary])).toHaveLength(1);
		expect(summary.batchOrder).toBeNull();
		expect(summary.id).not.toBe(data.detail.id);
		expect(data.detail.batchId).toBe(49123);
	}
);

it('restores matching members, excludes local files and detaches them on dissolution', async () => {
	const data = batchMember();
	const local = decodeProject(tutorial);
	local.detail.id = 999;
	await ProjectService.saveAndIndex(local);
	const batch = {
		version: 1,
		id: 49123,
		name: 'Batch',
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString(),
		projects: [
			{ projectId: data.detail.id, order: 4 },
			{ projectId: 999, order: 5 }
		],
		selectedProjectIds: [999]
	};
	const result = await BatchService.restoreBackup({
		version: 2,
		projects: [data, encodeProject(local)],
		batches: [batch]
	});
	expect(result.projectResult).toMatchObject({ imported: 1, skipped: 1 });
	expect((await ProjectService.load(data.detail.id)).detail).toMatchObject({
		batchId: 49123,
		batchOrder: 4
	});
	const restored = await BatchService.load(batch.id);
	expect(restored.projects.map((p) => p.projectId)).toEqual([data.detail.id]);
	expect(restored.selectedProjectIds).toEqual([]);
	const other = batchMember();
	other.detail.id = 888;
	await BatchService.restoreBackup({ version: 2, projects: [other], batches: [batch] });
	expect((await ProjectService.load(888)).detail.batchId).toBeNull();
	await BatchService.dissolve(batch.id);
	expect((await ProjectService.load(data.detail.id)).detail).toMatchObject({
		batchId: null,
		batchOrder: null
	});
});

it('does not leave a failed attachment in the restored manifest', async () => {
	const data = batchMember();
	const batch = {
		version: 1,
		id: 49123,
		name: 'Batch',
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString(),
		projects: [{ projectId: data.detail.id, order: 4 }],
		selectedProjectIds: [data.detail.id]
	};
	vi.spyOn(ProjectService, 'attachRestoredProject').mockRejectedValueOnce(new Error('disk full'));
	const { batchResult } = await BatchService.restoreBackup({
		version: 2,
		projects: [data],
		batches: [batch]
	});
	expect(batchResult.invalid).toBe(1);
	expect((await BatchService.load(batch.id)).projects).toEqual([]);
	expect(filterStandaloneProjects(globalState.userProjectsDetails)).toHaveLength(1);
});

it('keeps restored children accessible without a manifest and ignores unrelated batch deletions', async () => {
	const data = batchMember();
	await BatchService.restoreBackup({ version: 2, projects: [data], batches: [] });
	await ProjectService.deleteMany([data.detail.id], false, 49123);
	expect((await ProjectService.load(data.detail.id)).detail.batchId).toBeNull();
});

it.each(['recitation', 'speech'] as const)(
	'serializes library changes, immediate opening and editor saves for %s',
	async (kind) => {
		const project = await ProjectService.createEmptyProject({ name: 'First', kind });
		const { id, updatedAt } = project.detail;
		const changes = [
			ProjectService.updateLibrary(id, 'toggleStar'),
			ProjectService.updateLibrary(id, { name: 'Renamed' }),
			ProjectService.updateLibrary(id, { reciter: 'Person' }),
			ProjectService.updateLibrary(id, { status: Status.TO_REVIEW })
		];
		const opening = openProject(id);
		await Promise.all(changes);
		expect(await opening).toBe(true);
		const editing = globalState.currentProject!;
		expect(editing.detail.updatedAt).toEqual(updatedAt);
		editing.content.timeline.markers = [{ time: 0, name: 'Edit' }];
		await ProjectService.saveAndIndex(editing);
		const reopened = await ProjectService.load(id);
		expect(reopened.detail).toMatchObject({
			name: 'Renamed',
			reciter: 'Person',
			starred: true,
			status: Status.TO_REVIEW
		});
		expect(reopened.content.timeline.markers).toEqual(editing.content.timeline.markers);
		const saving = ProjectService.saveAndIndex(editing);
		await ProjectService.updateLibrary(id, 'toggleStar');
		await saving;
		await ProjectService.saveAndIndex(editing);
		expect((await ProjectService.load(id)).detail.starred).toBe(false);
	}
);

it('rechecks the loaded revision after a click during opening and rejects an older session', async () => {
	const project = decodeProject(tutorial);
	await ProjectService.saveAndIndex(project);
	const { id } = project.detail;
	const opening = openProject(id);
	await ProjectService.updateLibrary(id, 'toggleStar');
	expect(await opening).toBe(true);
	expect(globalState.currentProject!.detail.starred).toBe(true);
	await ProjectService.saveAndIndex(globalState.currentProject!);
	await expect(ProjectService.save(project)).rejects.toThrow('Stale project revision');
});

it('does not close a word edit from a newer project when an older opening finishes', async () => {
	const older = decodeProject(tutorial);
	const latest = decodeProject(tutorial);
	let resume!: (project: Project) => void;
	const pending = openProject(new Promise<Project>((resolve) => (resume = resolve)));

	expect(await openProject(Promise.resolve(latest))).toBe(true);
	const requestClose = vi.fn(async () => true);
	globalState.shared.wbwEdit.requestClose = requestClose;
	try {
		resume(older);
		expect(await pending).toBe(false);
		expect(requestClose).not.toHaveBeenCalled();
		expect(globalState.currentProject).toBe(latest);
	} finally {
		globalState.shared.wbwEdit.requestClose = null;
	}
});

it('keeps new edits when a saved project changes while another project is loading', async () => {
	const active = decodeProject(tutorial);
	const target = decodeProject(tutorial);
	target.detail.id = 42;
	globalState.currentProject = active;
	expect(await saveBeforeLeave(active)).toBe(true);

	let resume!: (project: Project) => void;
	const pending = openProject(new Promise<Project>((resolve) => (resume = resolve)));
	const { history } = getProjectSession(active);
	history.track('edit', () => (active.detail.name = 'Edited while loading'));
	resume(target);

	expect(await pending).toBe(false);
	expect(globalState.currentProject).toBe(active);
	expect(history.dirty).toBe(true);
});

it('publishes only successful changes, including when a duplicate is queued', async () => {
	const project = decodeProject(tutorial);
	await ProjectService.saveAndIndex(project);
	const { id, name } = project.detail;
	vi.mocked(rename).mockRejectedValueOnce(new Error('disk full'));
	const failed = ProjectService.updateLibrary(id, { name: 'Rejected' });
	const saved = ProjectService.updateLibrary(id, 'toggleStar');
	const copy = ProjectService.duplicate(id);
	await expect(failed).rejects.toThrow('disk full');
	await saved;
	expect(globalState.userProjectsDetails.find((p) => p.id === id)).toMatchObject({
		name,
		starred: true
	});
	expect((await copy).detail.starred).toBe(true);
	await Promise.all([ProjectService.updateLibrary(id, 'toggleStar'), ProjectService.delete(id)]);
	expect(globalState.userProjectsDetails.some((p) => p.id === id)).toBe(false);
	await expect(ProjectService.updateLibrary(id, 'toggleStar')).rejects.toThrow();
});

it('retains a newer favorite when another file holds up the library refresh', async () => {
	const first = decodeProject(tutorial);
	const slow = decodeProject(tutorial);
	slow.detail.id = 999;
	await ProjectService.saveAndIndex(first);
	await ProjectService.saveAndIndex(slow);
	let resume!: () => void;
	const blocked = new Promise<void>((resolve) => (resume = resolve));
	vi.mocked(readTextFile)
		.mockClear()
		.mockImplementation(async (path) => {
			if (String(path).endsWith('/999.json')) await blocked;
			return disk.get(String(path))!;
		});
	const refresh = ProjectService.loadUserProjectsDetails();
	await vi.waitFor(() => expect(readTextFile).toHaveBeenCalledTimes(2));
	await ProjectService.updateLibrary(first.detail.id, 'toggleStar');
	resume();
	await refresh;
	expect(globalState.userProjectsDetails.find((p) => p.id === first.detail.id)?.starred).toBe(true);
});

it('finishes copying private media before a concurrent deletion removes the source', async () => {
	const project = decodeProject(tutorial);
	const { id } = project.detail;
	const folder = await ProjectService.getAssetFolderForProject(id);
	disk.set(folder, '');
	disk.set(folder + '/audio.mp3', 'audio');
	project.content.assets[0].filePath = folder + '/audio.mp3';
	await ProjectService.saveAndIndex(project);
	const [copy] = await Promise.all([ProjectService.duplicate(id), ProjectService.delete(id)]);
	expect(disk.get(copy.content.assets[0].filePath)).toBe('audio');
	expect(disk.has(folder + '/audio.mp3')).toBe(false);
	expect(globalState.userProjectsDetails.map((p) => p.id)).toEqual([copy.detail.id]);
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
	await ProjectService.saveAndIndex(project);
	const loaded = await ProjectService.load(project.detail.id);
	expect(loaded.detail.reciter).toBe('Updated');
	expect(loaded.content.assets[0].filePath).toBe('edited.mp3');
});

it('saves a library change independently of an editor gesture that gets cancelled', async () => {
	const project = decodeProject(tutorial);
	await ProjectService.saveAndIndex(project);
	globalState.currentProject = project;
	const { history } = getProjectSession(project);
	const { id, name, starred } = project.detail;

	history.begin('edit');
	project.detail.name = 'Temporary name';
	const updating = ProjectService.updateLibrary(id, 'toggleStar');
	const duringGesture = project.detail.starred;
	history.cancel();

	await updating;
	expect(duringGesture).toBe(starred);
	expect(history.canUndo).toBe(false);
	expect((await ProjectService.load(id)).detail).toMatchObject({ name, starred: !starred });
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
	const opening = openProject(old.detail.id);
	await ProjectService.delete(old.detail.id);
	expect(await opening).toBe(false);
	expect(globalState.currentProject).toBeNull();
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

it('autosaves continuous edits, undo and redo after opening during a favorite change', async () => {
	const initial = decodeProject(tutorial);
	await ProjectService.saveAndIndex(initial);
	const favorite = ProjectService.updateLibrary(initial.detail.id, 'toggleStar');
	expect(await openProject(initial.detail.id)).toBe(true);
	await favorite;
	const project = globalState.currentProject!;
	vi.useFakeTimers();
	const { history } = getProjectSession(project);
	const save = vi.spyOn(ProjectService, 'saveAndIndex');
	const autosave = startAutosave(project);
	try {
		project.projectEditorState.videoPreview.isPlaying = true;
		for (let i = 0; i < 6; i++) {
			history.track('rename', () => (project.detail.name = 'Name ' + i));
			await vi.advanceTimersByTimeAsync(800);
		}
		expect(save).toHaveBeenCalledTimes(1);
		expect((await ProjectService.load(project.detail.id)).detail.name).toBe('Name 5');
		history.undo();
		await vi.advanceTimersByTimeAsync(1000);
		expect((await ProjectService.load(project.detail.id)).detail.name).toBe('Name 4');
		history.redo();
		await vi.advanceTimersByTimeAsync(1000);
		expect((await ProjectService.load(project.detail.id)).detail.name).toBe('Name 5');
		project.projectEditorState.timeline.cursorPosition += 100;
		await vi.advanceTimersByTimeAsync(15000);
		expect(save).toHaveBeenCalledTimes(3);
		expect((await ProjectService.load(project.detail.id)).detail.starred).toBe(true);
	} finally {
		autosave.stop();
		vi.useRealTimers();
	}
});

it('waits for the outer gesture and saves the latest edit after a slow write', async () => {
	vi.useFakeTimers();
	const project = decodeProject(tutorial);
	globalState.currentProject = project;
	const { history } = getProjectSession(project);
	let finish!: () => void;
	const save = vi
		.spyOn(ProjectService, 'saveAndIndex')
		.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
	const autosave = startAutosave(project);
	try {
		history.begin('drag');
		project.detail.name = 'Moving';
		const leaving = autosave.flush();
		await vi.advanceTimersByTimeAsync(5000);
		expect(save).not.toHaveBeenCalled();
		history.commit();
		await vi.advanceTimersByTimeAsync(0);
		project.detail.name = 'Final';
		await vi.advanceTimersByTimeAsync(2000);
		expect(save).toHaveBeenCalledTimes(1);
		finish();
		await leaving;
		await vi.advanceTimersByTimeAsync(0);
		expect(save).toHaveBeenCalledTimes(2);
		expect((await ProjectService.load(project.detail.id)).detail.name).toBe('Final');
		project.detail.name = 'Leaving';
		await autosave.flush();
		expect((await ProjectService.load(project.detail.id)).detail.name).toBe('Leaving');
		project.detail.name = 'Detached';
		autosave.stop();
		await vi.advanceTimersByTimeAsync(16000);
		expect(save).toHaveBeenCalledTimes(3);
	} finally {
		autosave.stop();
		vi.useRealTimers();
	}
});

it('reports an autosave failure once and retries the latest revision', async () => {
	vi.useFakeTimers();
	loadLocale('en');
	setLocale('en');
	const project = decodeProject(tutorial);
	globalState.currentProject = project;
	const notify = vi.spyOn(toast, 'error').mockReturnValue('error');
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const save = vi
		.spyOn(ProjectService, 'saveAndIndex')
		.mockRejectedValueOnce(new Error('disk'))
		.mockRejectedValueOnce(new Error('disk'));
	const autosave = startAutosave(project);
	try {
		project.detail.name = 'First';
		await vi.advanceTimersByTimeAsync(1000);
		expect(save).toHaveBeenCalledTimes(1);
		project.detail.name = 'Latest';
		await vi.advanceTimersByTimeAsync(6000);
		expect(notify).toHaveBeenCalledTimes(1);
		expect(save).toHaveBeenCalledTimes(3);
		expect((await ProjectService.load(project.detail.id)).detail.name).toBe('Latest');
	} finally {
		autosave.stop();
		vi.useRealTimers();
	}
});

it.each(['decline', 'draft', 'disk', 'new export', 'late export', 'publishing', 'close'])(
	'protects running exports on window close: %s',
	async (mode) => {
		globalState.currentProject = decodeProject(tutorial);
		const running = [{} as never];
		vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue(running);
		if (mode === 'new export')
			vi.mocked(ExportService.currentlyExportingProjects).mockReturnValueOnce([]);
		if (mode === 'late export')
			vi.mocked(ExportService.currentlyExportingProjects)
				.mockReturnValueOnce([])
				.mockReturnValueOnce([]);
		vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(mode !== 'decline');
		const cancel = vi.spyOn(ExportQueue, 'cancel').mockImplementation(async () => {
			if (mode === 'close') vi.mocked(ExportService.currentlyExportingProjects).mockReturnValue([]);
		});
		vi.spyOn(ExportService, 'saveExports').mockResolvedValue(undefined);
		vi.spyOn(ExportService, 'flushExportLogs').mockResolvedValue(undefined);
		const save = vi.spyOn(ProjectService, 'saveAndIndex');
		if (mode === 'disk') save.mockRejectedValueOnce(new Error('disk'));
		if (mode === 'draft') globalState.shared.wbwEdit.requestClose = async () => false;
		try {
			expect(await prepareWindowClose()).toBe(mode === 'close');
			if (mode === 'close' || mode === 'publishing') {
				expect(ExportService.saveExports).toHaveBeenCalledOnce();
				expect(cancel).toHaveBeenCalledWith(running[0], 'app_close');
				expect(save.mock.invocationCallOrder[0]).toBeLessThan(cancel.mock.invocationCallOrder[0]);
			} else expect(cancel).not.toHaveBeenCalled();
		} finally {
			globalState.shared.wbwEdit.requestClose = null;
		}
	}
);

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

it.each(['edit', 'reopen'])(
	'invalidates a successful save before leaving after a late %s',
	async (action) => {
		const project = decodeProject(tutorial);
		globalState.currentProject = project;
		const stillSaved = await saveForLeave(project);
		expect(stillSaved?.()).toBe(true);

		if (action === 'edit')
			getProjectSession(project).history.track(
				'edit',
				() => (project.detail.name = 'Edited later')
			);
		else globalState.currentProject = await ProjectService.load(project.detail.id);

		expect(stillSaved?.()).toBe(false);
		expect((await ProjectService.load(project.detail.id)).detail.name).toBe(tutorial.detail.name);
	}
);

it('does not close the active word edit when asked to save a past project', async () => {
	const past = decodeProject(tutorial);
	const active = decodeProject(tutorial);
	globalState.currentProject = active;
	const requestClose = vi.fn(async () => true);
	globalState.shared.wbwEdit.requestClose = requestClose;
	try {
		expect(await saveBeforeLeave(past)).toBe(false);
		expect(requestClose).not.toHaveBeenCalled();
	} finally {
		globalState.shared.wbwEdit.requestClose = null;
	}
});

it('keeps a newly applied preset preference when it overlaps navigation', async () => {
	const project = decodeProject(tutorial);
	globalState.currentProject = project;
	const leaving = saveBeforeLeave(project);
	const { history } = getProjectSession(project);
	const styles = project.projectEditorState.stylesEditor;
	history.track('preset', () => history.assign(styles, 'activeLocalPresetId', 123));

	expect(await leaving).toBe(false);
	expect(await saveBeforeLeave(project)).toBe(true);
	const reopened = await ProjectService.load(project.detail.id);
	expect(reopened.projectEditorState.stylesEditor.activeLocalPresetId).toBe(123);
});

it('keeps the window open when an edit follows the last save during window close', async () => {
	const project = decodeProject(tutorial);
	globalState.currentProject = project;
	const { history } = getProjectSession(project);
	vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue([]);
	vi.spyOn(ExportService, 'flushExportLogs').mockImplementation(async () => {
		history.track('edit', () => (project.detail.name = 'Edited while closing'));
	});

	expect(await prepareWindowClose()).toBe(false);
	expect(history.dirty).toBe(true);
	expect(globalState.currentProject).toBe(project);
	expect((await ProjectService.load(project.detail.id)).detail.name).toBe(tutorial.detail.name);
});

it('keeps the same saved revision across the window-close promise boundary', async () => {
	const project = decodeProject(tutorial);
	globalState.currentProject = project;
	const { history } = getProjectSession(project);
	vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue([]);
	vi.spyOn(ExportService, 'flushExportLogs').mockResolvedValue(undefined);
	vi.spyOn(ProjectService, 'saveAndIndex').mockImplementationOnce(() => {
		const saving = Promise.resolve();
		void saving.then(() => {
			queueMicrotask(() => {
				history.track('edit', () => (project.detail.name = 'Edited as save finished'));
			});
		});
		return saving;
	});

	expect(await prepareWindowClose()).toBe(false);
	expect(history.dirty).toBe(true);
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
	clip.wordLinks = [1, 2, 3];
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
	expect(clip.wordLinks).toEqual([1]);
	expect(right?.wordLinks).toEqual([1]);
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
	const files = projectFiles(() => ProjectService.ensureFolder('talk'));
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
	await expect(ProjectService.load(42, false, 'talk')).rejects.toThrow('Invalid V4 project');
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

it('preserves partial review across undo, redo and reopening the document', () => {
	const project = decodeProject(tutorial);
	const track = project.content.timeline.getRecitationTrack();
	const clip = track.clips[0] as SubtitleClip;
	clip.needsCoverageReview = true;
	clip.needsLongReview = true;
	clip.needsWbwTimestampReview = true;
	clip.hasBeenVerified = false;
	const history = getProjectSession(project).history;
	history.track('verify subtitle', () => acceptReviewIssue(clip, 'coverage'));
	expect(clip.needsCoverageReview).toBe(false);
	expect(history.undo()).toBe(true);
	expect((track.clips[0] as SubtitleClip).needsCoverageReview).toBe(true);
	expect(history.redo()).toBe(true);
	const reopened = decodeProject(encodeProject(project)).content.timeline.getRecitationTrack()
		.clips[0] as SubtitleClip;
	expect(reopened.needsCoverageReview).toBe(false);
	expect(reopened.needsWbwTimestampReview).toBe(true);
	expect(isClipPendingVerification(reopened)).toBe(true);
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
		clip.needsCoverageReview = true;
		clip.needsReview = true;
		clip.needsWbwTimestampReview = true;
		expect(applyManualWordTimings(background, clip, words)).toBe(true);
		expect(clip.needsCoverageReview).toBe(true);
		expect(clip.needsReview).toBe(true);
		expect(clip.needsWbwTimestampReview).toBe(false);
		expect(clip.wbwTimestampsManuallyEdited).toBe(true);
		words[0].end += 1;
		expect(clip.alignmentMetadata!.words[0].end).not.toBe(words[0].end);
		expect(own.undo()).toBe(true);
		expect(JSON.stringify(clip.alignmentMetadata)).toBe(alignment);
		expect(track.applyVisualMerge([peer, clip], 'arabic')).toBe(false);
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

it('preserves the default RGBA background on a static translation', () => {
	const project = decodeProject(tutorial);
	const id = 'eng-mustafakhattaba';
	const styles = project.content.videoStyle.getStylesOfTarget(id);
	styles.setStyle('background-enable', true);
	const row = nativeCaptions(project, 30, [1000, 1100])[0].rows.find((r) => r.id === id);
	expect(row?.styles['background-color']).toBe('rgba(0,0,0,0.8)');
});

it('follows subtitle content through slide transitions and preserves independent background timing', () => {
	const project = decodeProject(tutorial);
	const first = new SubtitleClip(1000, 3000, 1, 1, 0, 0, 'بسم', [], false, false);
	const next = new SubtitleClip(3120, 5000, 1, 1, 1, 1, 'الله', [], false, false);
	project.content.timeline.getRecitationTrack().clips = [first, next];
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	styles.setStyle('font-family', 'Hafs');
	styles.setStyle('border-enable', true);
	styles.setStyleForClips([first.id], 'background-enable', true);
	styles.setStyle('animation-0', '{"variant":1,"duration":500}');
	styles.setStyle('animation-1', '{"variant":2,"duration":500}');
	expect(styles.findStyle('background-timing')?.value).toBe('follow-subtitles');
	const frames = nativeCaptions(project);
	for (const time of [0, 1000, 2999, 3000, 3060, 3120, 5000]) {
		const frame = frames.find((f) => f.start <= time && time < f.end)!;
		const row = frame.rows.find((r) => r.id === 'arabic');
		if ((time >= 1000 && time < 3000) || (time >= 3120 && time < 5000))
			expect(row?.background).toEqual([]);
		else expect(row).toBeUndefined();
	}
	styles.setStyle('background-timing', 'custom-timing');
	styles.setStyle('time-ranges', [{ startTime: 2000, endTime: 4200 }]);
	styles.setStyleForClips([first.id], 'background-timing', 'always-visible');
	const reopened = decodeProject(encodeProject(project));
	const gap = nativeCaptions(reopened, 30, [3030, 3080])[0];
	expect(gap.rows.find((r) => r.id === 'arabic')?.background).toEqual([]);
	const [preset] = readStyles(saveStyles([styles], true), true);
	expect(preset.getEffectiveValue('background-timing', first.id)).toBe('custom-timing');
	styles.clearStyleForClips([first.id], 'background-timing');
	const custom = nativeCaptions(project, 30, [3030, 3080])[0];
	expect(custom.rows.find((r) => r.id === 'arabic')?.background).toEqual([[2000, 4200]]);
});

it('keeps manual silent margins when resizing and splitting a recitation with word animations', async () => {
	const project = decodeProject(tutorial);
	const clip = new SubtitleClip(2000, 7000, 1, 1, 0, 1, 'بسم الله', [], false, false);
	project.content.timeline.getRecitationTrack().clips = [clip];
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	styles.setStyle('font-family', 'Hafs');
	styles.setStyle('wbw-enable', false);
	styles.setStyle('animation-0', '{"variant":26,"sync":"word"}');
	styles.setStyle('background-enable', true);
	expect(
		applyManualWordTimings(
			project,
			clip,
			[
				{ location: '1:1:1', start: 1, end: 1.5 },
				{ location: '1:1:2', start: 2, end: 4 }
			],
			false
		)
	).toBe(true);
	clip.setStartTime(1500);
	clip.setEndTime(7500);
	const row = nativeCaptions(project, 30, [3200, 3300])[0].rows.find((r) => r.id === 'arabic');
	expect(row?.ranges).toEqual([[1500, 7500]]);
	for (const time of [1800, 3800, 6600]) {
		const frame = nativeCaptions(project, 30, [time, time + 1])[0];
		expect(frame.rows.find((r) => r.id === 'arabic')?.background).toEqual([]);
	}
	expect(row?.times).toEqual([
		[3000, 3500],
		[4000, 6000]
	]);
	globalState.currentProject = project;
	vi.spyOn(Quran, 'getVerse').mockResolvedValue(
		new Verse(
			1,
			['بسم', 'الله', 'الرحمن', 'الرحيم'].map((w) => new Word(w, w, w))
		)
	);
	const track = project.content.timeline.getRecitationTrack();
	expect(await track.splitSubtitle(clip.id, 3500)).toBe(true);
	const halves = nativeCaptions(project).flatMap((frame) =>
		frame.rows.filter((r) => r.id === 'arabic').flatMap((r) => r.times ?? [])
	);
	expect(halves).toEqual([
		[3000, 3500],
		[4000, 6000]
	]);
});

it('keeps old reciter lettering and exports only the chosen reciter’s calligraphy', async () => {
	const people = RecitersManager.reciters;
	try {
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			new Response(readFileSync('static/people/reciters.json', 'utf8'))
		);
		await RecitersManager.loadReciters();
		const ids = RecitersManager.reciters.flatMap((person) => person.haramayn ?? []);
		expect(new Set(ids)).toEqual(new Set(Array.from({ length: 26 }, (_, i) => i + 1)));
		const project = decodeProject(tutorial);
		project.content.videoStyle.getStylesOfTarget('arabic').setStyle('font-family', 'Hafs');
		const global = project.content.videoStyle.getStylesOfTarget('global');
		global.setStyle('show-reciter-name', true);
		global.setStyle('reciter-show-arabic', true);
		const original = nativeCaptions(project, 30, [1000, 1500])[0];
		expect(original.rows.find((row) => row.id === 'reciter-name:arabic')?.runs).toEqual([
			{ font: 'Reciters', text: '109' }
		]);
		project.detail.reciterCalligraphy = 3;
		const preview = nativeCaptions(project, 30, [1000, 1500])[0];
		const exported = nativeCaptions(decodeProject(encodeProject(project)), 30);
		const name = preview.rows.find((row) => row.id === 'reciter-name:arabic')!;
		expect(name.runs).toEqual([{ font: 'Haramayn', text: '3' }]);
		expect(exported[0].rows.find((row) => row.id === name.id)?.runs).toEqual(name.runs);
		project.detail.reciterCalligraphy = 1042;
		const packed = nativeCaptions(decodeProject(encodeProject(project)), 30);
		expect(packed[0].rows.find((row) => row.id === name.id)?.runs).toEqual([
			{ font: 'qc-elgharib', text: String.fromCharCode(0xe000 + 4041) }
		]);
		const old = decodeProject({
			...tutorial,
			detail: { ...tutorial.detail, reciter: 'Khalid Almohana' }
		});
		const reciter = RecitersManager.getReciterObject(old.detail.reciter);
		expect(reciterCalligraphies(reciter, old.detail.reciterCalligraphy).selected.font).toBe('Hafs');
		expect(reciterCalligraphies(reciter, null).selected.text).toBe('18');
		expect(reciterCalligraphies(reciter, 3).selected.text).toBe('18');
		const alias = RecitersManager.getReciterObject('Ali Al-Huthaifi');
		const lettering = reciterCalligraphies(alias, 0);
		expect(lettering.selected.font).toBe('Hafs');
		expect(lettering.options.slice(0, 3).map((option) => option.text)).toEqual([
			'80',
			'12',
			alias.arabic
		]);
	} finally {
		RecitersManager.reciters = people;
	}
});

it('keeps name colors and opacity curves independent while sharing effects after reopening', () => {
	const project = decodeProject(tutorial);
	const { videoStyle } = project.content;
	vi.spyOn(RecitersManager, 'getReciterObject').mockReturnValue({
		latin: project.detail.reciter,
		arabic: 'ياسر الدوسري',
		number: 92
	});
	videoStyle.getStylesOfTarget('arabic').setStyle('font-family', 'Hafs');
	const global = videoStyle.getStylesOfTarget('global');
	global.setStyle('show-verse-number', true);
	const verse = global.findStyle('verse-number-text-style')!.getCompositeStyle('opacity')!;
	verse.setKeyframe(0, 0.5);
	verse.setKeyframe(2000, 1);
	for (const kind of ['surah', 'reciter'] as const) {
		global.setStyle(`${kind}-arabic-color`, '#ff0000');
		global.setKeyframe(`${kind}-arabic-opacity`, 0, 0.25);
		global.setKeyframe(`${kind}-arabic-opacity`, 2000, 0.75);
		const latin = global.findStyle(`${kind}-latin-text-style`)!;
		latin.setCompositeStyleValue('opacity', 0.6);
		latin.setCompositeStyleValue('text-glow-enable', true);
		latin.setCompositeStyleValue('outline-enable', true);
		latin.getCompositeStyle('text-color')!.setKeyframe(0, '#111111');
		latin.getCompositeStyle('text-color')!.setKeyframe(2000, '#222222');
	}
	const [frame] = nativeCaptions(decodeProject(encodeProject(project)), 30, [1000, 1500]);
	for (const kind of ['surah', 'reciter']) {
		const arabic = frame.rows.find((row) => row.id === kind + '-name:arabic')!;
		const latin = frame.rows.find((row) => row.id === kind + '-name')!;
		expect(arabic.styles['text-color']).toBe('#ff0000');
		expect(arabic.curves?.['text-color']).toBeUndefined();
		expect(arabic.curves?.opacity).toEqual([
			[0, 0.25],
			[2000, 0.75]
		]);
		expect(latin.styles.opacity).toBe(0.6);
		expect(latin.curves?.opacity).toBeUndefined();
		expect(latin.curves?.['text-color']).toHaveLength(2);
		for (const row of [arabic, latin])
			expect(row.styles).toMatchObject({
				'group-opacity': 0.75,
				'text-glow-enable': true,
				'outline-enable': true
			});
	}
	const number = frame.rows.find((row) => row.id === 'verse-number')!;
	expect(number.styles['group-opacity']).toBe(1);
	expect(number.curves?.['group-opacity']).toBeUndefined();
	expect(number.curves?.opacity).toEqual([
		[0, 0.5],
		[2000, 1]
	]);
});

it('keeps community splits complete and visible when reopening a project with all filters enabled', () => {
	const project = decodeProject(tutorial);
	const { timeline, projectTranslation } = project.content;
	const edition = projectTranslation.addedTranslationEditions[0];
	const clip = new SubtitleClip(0, 1000, 1, 1, 0, 1, 'A', [], false, true);
	clip.translations[edition.name] = new VerseTranslation('visible', 'community');
	timeline.getRecitationTrack().clips = [clip];
	const editor = project.projectEditorState.translationsEditor;
	editor.checkOnlyFilters(Object.keys(editor.filters));
	delete editor.filters.community;
	const reopened = decodeProject(encodeProject(project));
	const saved = reopened.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
	const translation = saved.translations[edition.name];
	expect(translation.status).toBe('community');
	expect(translation.isStatusComplete()).toBe(true);
	reopened.content.projectTranslation.updateProjectPercentage(reopened, edition);
	expect(reopened.detail.translations[edition.name].percentage).toBe(100);
	expect(reopened.projectEditorState.translationsEditor.filters.community).toBe(true);
	reopened.projectEditorState.translationsEditor.filters.community = false;
	expect(
		decodeProject(encodeProject(reopened)).projectEditorState.translationsEditor.filters.community
	).toBe(false);
});

it('keeps free translations on either side of overlapping selections in a visual merge', () => {
	const project = decodeProject(tutorial);
	const { timeline, projectTranslation, videoStyle } = project.content;
	const track = timeline.getRecitationTrack();
	const edition = projectTranslation.addedTranslationEditions[0].name;
	videoStyle.getStylesOfTarget('arabic').findStyle('font-family')!.value = 'Hafs';
	const clips = ['Red apple', 'one two', 'two three', 'Blue pear'].map((text, i) => {
		const clip = new SubtitleClip(i * 1000, (i + 1) * 1000, 1, 1, i, i, 'A', [], false, i === 3);
		const translation = new VerseTranslation(text, 'reviewed');
		if (i === 0 || i === 3) translation.isBruteForce = translation.manuallyEdited = true;
		else translation.selectRange('one two three', i - 1, i);
		clip.translations[edition] = translation;
		return clip;
	});
	track.clips = clips;
	expect(track.applyVisualMerge(clips, edition)).toBe(true);
	for (const source of [project, decodeProject(encodeProject(project))]) {
		const row = nativeCaptions(source)[0].rows.find((r) => r.id === edition);
		expect(row?.runs.map((run) => run.text).join('')).toContain(
			'Red apple one two three Blue pear'
		);
	}
});

it('renders a repeated free phrase once but keeps separate indexed occurrences', () => {
	const project = decodeProject(tutorial);
	const { timeline, projectTranslation, videoStyle } = project.content;
	const track = timeline.getRecitationTrack();
	const edition = projectTranslation.addedTranslationEditions[0].name;
	videoStyle.getStylesOfTarget('arabic').findStyle('font-family')!.value = 'Hafs';
	const clips = [0, 1, 2, 3].map((i) => {
		const clip = new SubtitleClip(i * 1000, (i + 1) * 1000, 1, 1, i, i, 'A', [], false, i === 3);
		const translation = new VerseTranslation(i < 2 ? 'Same phrase' : 'echo', 'reviewed');
		if (i < 2) translation.isBruteForce = true;
		else translation.selectRange('echo echo', i - 2, i - 2);
		clip.translations[edition] = translation;
		return clip;
	});
	track.clips = clips;
	expect(track.applyVisualMerge(clips, edition)).toBe(true);
	const row = nativeCaptions(project)[0].rows.find((r) => r.id === edition);
	expect(
		row?.runs
			.map((run) => run.text)
			.join('')
			.trim()
	).toMatch(/^(?:1\. )?Same phrase echo echo$/);
});

it('renders a sparse merged edition throughout the group with one lookup per layer', () => {
	const project = decodeProject(tutorial);
	const { timeline, projectTranslation, videoStyle } = project.content;
	const track = timeline.getRecitationTrack();
	const edition = projectTranslation.addedTranslationEditions[0].name;
	videoStyle.getStylesOfTarget('arabic').findStyle('font-family')!.value = 'Hafs';
	const clips = Array.from(
		{ length: 400 },
		(_, i) => new SubtitleClip(i * 100, (i + 1) * 100, 1, 1, i, i, 'A', [], false, false)
	);
	projectTranslation.addedTranslationEditions[0].source = 'srt-import';
	clips[1].translations[edition] = new VerseTranslation('visible', 'fetched');
	clips[2].translations[edition] = new VerseTranslation('suite', 'fetched');
	track.clips = clips;
	track.applyVisualMergeToAll('*', false);
	const lookup = vi.spyOn(track, 'getVisualMergeGroupForClipId');
	const frames = nativeCaptions(project);
	for (const frame of frames.filter((frame) => frame.start < 40000)) {
		const row = frame.rows.find((row) => row.id === edition);
		expect(row?.runs.map((run) => run.text).join('')).toContain('visible suite');
		expect(row?.ranges).toEqual([[0, 40000]]);
	}
	expect(lookup.mock.calls.length).toBeLessThanOrEqual(
		1 + projectTranslation.addedTranslationEditions.length
	);
	const preview = nativeCaptions(project, 30, [25500, 25600]);
	expect(preview[0].rows.find((r) => r.id === edition)).toEqual(
		frames.find((frame) => frame.start === 25500)?.rows.find((r) => r.id === edition)
	);
});

it('isolates both halves of a moved group across undo and reopening', async () => {
	const project = decodeProject(tutorial);
	const track = project.content.timeline.getRecitationTrack();
	const clips = Array.from(
		{ length: 4 },
		(_, i) => new SubtitleClip(i * 1000, (i + 1) * 1000, 1, 1, i, i, 'A', [], false, false)
	);
	track.clips = clips;
	track.applyVisualMergeToAll('*', false);
	const [a, b, c, d] = clips;
	const history = getProjectSession(project).history;
	expect(await applyTimelineEdit(project, planTimelineMove(project, c.id, [d.id], 3000))).toBe(
		true
	);
	expect(a.visualMerges.arabic).not.toBe(c.visualMerges.arabic);
	expect(ayahRanges(track.clips).get(a.id)).toEqual([0, 2000]);
	expect(history.undo()).toBe(true);
	expect(track.linked(1, 'arabic')).toBe(true);
	expect(history.redo()).toBe(true);
	const reopened = decodeProject(encodeProject(project)).content.timeline.getRecitationTrack();
	expect(reopened.linked(1, 'arabic')).toBe(false);
	reopened.unmergeVisualGroup(reopened.getVisualMergeGroupForClipId(b.id)!.groupId);
	expect(reopened.linked(0, 'arabic')).toBe(false);
	expect(reopened.linked(2, 'arabic')).toBe(true);
});

it('keeps successive recitations separate for animation clocks and global merges', () => {
	const project = decodeProject(tutorial);
	const track = project.content.timeline.getRecitationTrack();
	const clips = [0, 1, 0, 1].map(
		(word, i) =>
			new SubtitleClip(i * 1000, (i + 1) * 1000, 1, 1, word, word, 'A', [], false, word === 1)
	);
	track.clips = clips;
	expect(track.applyVisualMerge(clips, '*')).toBe(false);
	track.applyVisualMergeToAll('*', true);
	expect(track.linked(0, 'arabic')).toBe(true);
	expect(track.linked(1, 'arabic')).toBe(false);
	expect(track.linked(2, 'arabic')).toBe(true);
	expect([...ayahRanges(clips).values()]).toEqual([
		[0, 2000],
		[0, 2000],
		[2000, 4000],
		[2000, 4000]
	]);
});

it('duplicates independent groups and samples animated overrides at each cut', () => {
	const project = decodeProject(tutorial);
	const track = project.content.timeline.getRecitationTrack();
	const first = new SubtitleClip(0, 1000, 1, 1, 0, 1, 'A', [], false, false);
	const second = new SubtitleClip(1000, 2000, 1, 1, 2, 3, 'B', [], false, true);
	track.clips = [first, second];
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	styles.findStyle('font-family')!.value = 'Hafs';
	styles.setKeyframe('font-size', 0, 10, [first.id]);
	styles.setKeyframe('font-size', 2000, 30, [first.id]);
	track.applyVisualMergeToAll('*', false);
	const frames = nativeCaptions(project);
	for (const time of [0, 1000]) {
		const row = frames.find((f) => f.start === time)?.rows.find((r) => r.id === 'arabic');
		expect(row?.styles['font-size']).toBe(styles.getEffectiveValue('font-size', first.id, time));
	}
	expect(frames[0].rows.find((r) => r.id === 'arabic')?.styles['font-size']).not.toBe(
		frames.find((f) => f.start === 1000)?.rows.find((r) => r.id === 'arabic')?.styles['font-size']
	);
	const copied = duplicateTimelineClips(project, [first.id, second.id], 3000)!;
	expect(copied).toHaveLength(2);
	const group = track.getVisualMergeGroupForClipId(copied[0])!;
	expect(group.clips.map((c) => c.id)).toEqual(copied);
	expect(group.groupId).not.toBe(first.visualMerges.arabic);
	track.unmergeVisualGroup(group.groupId);
	expect(track.linked(0, 'arabic')).toBe(true);
});
it.each(['Basmala', "Isti'adha", 'normal'] as const)('[QC review] formula %s', (type) => {
	const project = decodeProject(tutorial);
	const clip =
		type === 'normal'
			? new SubtitleClip(1000, 3000, 1, 1, 0, 3, 'بسم الله الرحمن الرحيم', [], true, true)
			: new PredefinedSubtitleClip(1000, 3000, type);
	project.content.timeline.getRecitationTrack().clips = [clip];
	const s = project.content.videoStyle.getStylesOfTarget('arabic');
	s.setStyle('font-family', 'Hafs');
	s.setStyle('basmala-style', 'current-font');
	s.setStyle('istiadha-style', 'current-font');
	s.setStyle('animation-11', '{"variant":0,"sync":"word"}');
	const words = clip.text
		.split(/\s+/)
		.map((w, i) => ({ word: w, start: i * 0.3, end: (i + 1) * 0.3, location: '1:1:' + (i + 1) }));
	clip.alignmentMetadata = {
		source: 'api',
		timeFrom: 1,
		timeTo: 3,
		segment: 1,
		specialType: type === 'normal' ? undefined : type,
		matchedText: clip.text,
		words,
		refFrom: '1:1:1',
		refTo: '1:1:4'
	};
	const row = nativeCaptions(project, 30, [1200, 1250])[0].rows.find((r) => r.id === 'arabic')!;

	expect(row.times?.length).toBe(words.length);
	expect(row.times?.[0]).toEqual([1000, 1300]);
	if (type !== 'normal')
		for (const font of ['QPC1', 'QPC2']) {
			s.setStyle('font-family', font);
			const qpc = nativeCaptions(project, 30, [1200, 1250])[0].rows.find((r) => r.id === 'arabic')!;
			expect(qpc.times).toEqual(type === 'Basmala' ? undefined : row.times);
		}
});

it('backs up a project that becomes readable again after the library scan', async () => {
	loadLocale('en');
	setLocale('en');
	const member = batchMember();
	const batch = new Batch('Recitations', [], 49123);
	await BatchService.restoreBackup({
		version: 2,
		projects: [member],
		batches: [{ ...batch.toJSON(), projects: [{ projectId: member.detail.id, order: 4 }] }]
	});
	const speech = await ProjectService.createEmptyProject({ name: 'Talk', kind: 'speech' });
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	vi.spyOn(toast, 'error').mockReturnValue('error');
	await vi.mocked(readTextFile).withImplementation(
		async (path) => {
			if (String(path).endsWith('/' + member.detail.id + '.json')) throw new Error('busy');
			return disk.get(String(path))!;
		},
		async () => {
			await ProjectService.loadUserProjectsDetails();
		}
	);
	expect(globalState.userProjectsDetails.map((p) => p.id)).toEqual([speech.detail.id]);

	const save = vi.spyOn(ExportFileService, 'saveTextFile').mockResolvedValue('backup.json');
	expect(await Exporter.backupAllProjects()).toBe('saved');
	const file = JSON.parse(save.mock.calls[0][1]);
	expect(file.projects).toHaveLength(2);
	expect(globalState.userProjectsDetails.map((p) => p.id)).toEqual([speech.detail.id]);

	disk.clear();
	globalState.userProjectsDetails = [];
	const restored = await BatchService.restoreBackup(file);
	expect(restored.projectResult).toMatchObject({ imported: 2, skipped: 0, invalid: 0 });
	expect((await ProjectService.load(speech.detail.id)).kind).toBe('speech');
	expect((await ProjectService.load(member.detail.id)).detail.batchId).toBe(batch.id);
	expect((await BatchService.load(batch.id)).projects.map((p) => p.projectId)).toEqual([
		member.detail.id
	]);
});

it('backs up only canonical project files before the library has been indexed', async () => {
	loadLocale('en');
	setLocale('en');
	await ProjectService.save(decodeProject(tutorial));
	const folder = await ProjectService.getProjectsFolderPath();
	for (const name of ['42.preview', '42.json.id.tmp', '042.json', '42copy.json', 'notes.json'])
		disk.set(folder + '/' + name, 'unrelated');
	const save = vi.spyOn(ExportFileService, 'saveTextFile').mockResolvedValue('backup.json');
	expect(await Exporter.backupAllProjects()).toBe('saved');
	expect(JSON.parse(save.mock.calls[0][1]).projects).toMatchObject([
		{ detail: { id: tutorial.detail.id } }
	]);
});

it('refuses a partial backup when an unindexed project is unreadable', async () => {
	await ProjectService.saveAndIndex(decodeProject(tutorial));
	disk.set((await ProjectService.getProjectsFolderPath()) + '/42.json', '{');
	const save = vi.spyOn(ExportFileService, 'saveTextFile').mockResolvedValue('backup.json');
	await expect(Exporter.backupAllProjects()).rejects.toThrow(SyntaxError);
	expect(save).not.toHaveBeenCalled();
});

it('still fails the backup if an indexed project has disappeared', async () => {
	await ProjectService.saveAndIndex(decodeProject(tutorial));
	disk.delete((await ProjectService.getProjectsFolderPath()) + '/' + tutorial.detail.id + '.json');
	const save = vi.spyOn(ExportFileService, 'saveTextFile').mockResolvedValue('backup.json');
	await expect(Exporter.backupAllProjects()).rejects.toThrow('not found');
	expect(save).not.toHaveBeenCalled();
});

it('refuses a partial backup when only a batch still references a missing project', async () => {
	const member = batchMember();
	const batch = new Batch('Recitations', [], 49123);
	await BatchService.restoreBackup({
		version: 2,
		projects: [member],
		batches: [{ ...batch.toJSON(), projects: [{ projectId: member.detail.id, order: 4 }] }]
	});
	disk.delete((await ProjectService.getProjectsFolderPath()) + '/' + member.detail.id + '.json');
	await ProjectService.loadUserProjectsDetails();
	expect(globalState.userProjectsDetails).toHaveLength(0);

	const save = vi.spyOn(ExportFileService, 'saveTextFile').mockResolvedValue('backup.json');
	await expect(Exporter.backupAllProjects()).rejects.toThrow('not found');
	expect(save).not.toHaveBeenCalled();
});

it('refuses a partial backup when the projects directory cannot be listed', async () => {
	await ProjectService.saveAndIndex(decodeProject(tutorial));
	const folder = await ProjectService.getProjectsFolderPath();
	const fs = await import('@tauri-apps/plugin-fs');
	const { readDir } = fs;
	vi.spyOn(fs, 'readDir').mockImplementation(async (path, options) => {
		if (path === folder) throw new Error('unavailable');
		return readDir(path, options);
	});
	const save = vi.spyOn(ExportFileService, 'saveTextFile').mockResolvedValue('backup.json');
	await expect(Exporter.backupAllProjects()).rejects.toThrow('unavailable');
	expect(save).not.toHaveBeenCalled();
});

it('distinguishes empty, cancelled, failed and saved backups and restores batches without projects', async () => {
	loadLocale('en');
	setLocale('en');
	const save = vi.spyOn(ExportFileService, 'saveTextFile');
	expect(await Exporter.backupAllProjects()).toBe('empty');
	expect(save).not.toHaveBeenCalled();
	await BatchService.save(new Batch('Local batch', [], 901));
	save.mockResolvedValueOnce('');
	expect(await Exporter.backupAllProjects()).toBe('cancelled');
	save.mockRejectedValueOnce(new Error('disk'));
	await expect(Exporter.backupAllProjects()).rejects.toThrow('disk');
	save.mockResolvedValueOnce('backup.json');
	expect(await Exporter.backupAllProjects()).toBe('saved');
	const file = JSON.parse(save.mock.calls.at(-1)![1]);
	expect(file.projects).toEqual([]);
	disk.clear();
	const restored = await BatchService.restoreBackup(file);
	expect(restored.batchResult.imported).toBe(1);
	expect((await BatchService.load(901)).name).toBe('Local batch');
});
it('captures unsaved edits without asset paths or credentials and retries only for the same project', async () => {
	const p = decodeProject(tutorial);
	p.detail.name = 'Unsaved';
	const settings = new Settings();
	settings.exportSettings.videoCodec = 'h265';
	settings.persistentUiState.projectEditorLayout.timelineHeight = 42;
	settings.aiTranslationSettings.openAiApiKey = 'private-secret';
	settings.aiTranslationSettings.textAiApiEndpoint = 'https://custom.example/v1?model=example';
	settings.aiTranslationSettings.aiBoldCustomNote = 'Note';
	settings.speechToTextSettings.groqApiKey = 'private-secret';
	settings.speechToTextSettings.elevenLabsApiKey = 'private-secret';
	settings.speechToTextSettings.language = 'de';
	settings.persistentUiState.styleLibraryDeviceId = 'private-secret';
	settings.exportSettings.randomBackgroundFolder = 'C:/Backgrounds';
	settings.defaultValuesSettings.youtubeVideoDescription = 'Description';
	Object.assign(settings.exportSettings, {
		futureOption: [
			{
				enabled: true,
				api_key: 'private-secret',
				refreshToken: 'private-secret',
				accountId: 'private-secret',
				endpoint:
					'https://user:private-secret@example.org/path?access_token=private-secret&mode=fast'
			}
		]
	});
	p.content.assets[0].filePath = 'C:/private/local/audio.mp3';
	p.content.assets[0].metadata = { apiKey: 'sensitive', token: 'sensitive' };
	const json = await reportProject(p).text();
	expect(json).not.toContain('private/local');
	expect(json).not.toContain('sensitive');
	expect(decodeProject(JSON.parse(json)).detail.name).toBe('Unsaved');
	const draft = createDraft();
	draft.values = {
		title: 'Test',
		observed: 'what',
		expected: 'expected',
		steps: 'steps',
		email: 'test@example.org'
	};
	vi.spyOn(VersionService, 'getAppVersion').mockResolvedValue('4');
	const network = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'));
	await deliver('bug', draft, 'settings_support', p, () => null, settings);
	expect(network).not.toHaveBeenCalled();
	expect(draft.error).toBe('prepare');
	await deliver('bug', draft, 'settings_support', p, () => p, settings);
	expect(draft.error).toBe('error');
	expect(draft.values.title).toBe('Test');
	settings.exportSettings.videoCodec = 'h264';
	network.mockResolvedValueOnce(Response.json({ id: draft.id }));
	await Promise.all([
		deliver('bug', draft, 'settings_support', p, () => p, settings),
		deliver('bug', draft, 'settings_support', p, () => p, settings)
	]);
	expect(network).toHaveBeenCalledTimes(2);
	expect(network.mock.calls[0][1]!.body).toBe(network.mock.calls[1][1]!.body);
	expect(draft.sent).toBe(true);
	const form = network.mock.calls[1][1]!.body as FormData;
	expect(form.getAll('attachment')).toHaveLength(1);
	const diagnostics = form.get('attachment') as File;
	expect(diagnostics.name).toBe('qc-settings.json');
	const text = await diagnostics.text();
	expect(text).not.toContain('private-secret');
	expect(JSON.parse(text)).toMatchObject({
		exportSettings: {
			videoCodec: 'h265',
			randomBackgroundFolder: 'C:/Backgrounds',
			futureOption: [{ enabled: true, endpoint: 'https://example.org/path?mode=fast' }]
		},
		persistentUiState: { projectEditorLayout: { timelineHeight: 42 } },
		aiTranslationSettings: {
			textAiApiEndpoint: 'https://custom.example/v1?model=example',
			aiBoldCustomNote: 'Note'
		},
		defaultValuesSettings: { youtubeVideoDescription: 'Description' },
		speechToTextSettings: { language: 'de' }
	});
	expect(settings.aiTranslationSettings.openAiApiKey).toBe('private-secret');
	expect(decodeProject(JSON.parse(await (form.get('project') as Blob).text())).detail.name).toBe(
		'Unsaved'
	);
});

it.each(['recitation', 'speech'] as const)(
	'[QC review] preserves the technical stream offsets needed to reproduce a sync bug in %s',
	async (kind) => {
		const { AssetType } = await import('$lib/classes/enums');
		const { timelineStreams } = await import('$lib/classes/timeline/tracks/AssetTrack.svelte');
		const file = encodeProject(await ProjectService.createEmptyProject({ name: 'review', kind }));
		file.content.assets = encodeProject(decodeProject(tutorial)).content.assets;
		const p = decodeProject(file);
		const asset = p.content.assets[0];
		asset.type = AssetType.Video;
		asset.fileName = 'sample.mp4';
		asset.filePath = '/private-path/sample.mp4';
		asset.duration.ms = 8000;
		asset.metadata = {
			apiKey: 'secret-value',
			timelineStreams: [
				{ type: 'video', startMs: 0, durationMs: 8000 },
				{ type: 'audio', startMs: 300, durationMs: 7700, sourceStartMs: 125 }
			]
		};
		const json = await reportProject(p).text();
		expect(json).not.toContain('private-path');
		expect(json).not.toContain('secret-value');
		const restored = decodeProject(JSON.parse(json));
		expect(timelineStreams(restored.content.assets[0])).toEqual(timelineStreams(asset));
		Object.assign((asset.metadata.timelineStreams as object[])[0], {
			extra: { url: 'https://private.example' }
		});
		(asset.metadata.timelineStreams as object[]).push({
			type: 'audio',
			startMs: -1,
			durationMs: 100
		});
		const sanitized = await reportProject(p).text();
		expect(sanitized).not.toContain('private.example');
		expect(timelineStreams(decodeProject(JSON.parse(sanitized)).content.assets[0])).toEqual(
			timelineStreams(restored.content.assets[0])
		);
		expect(asset.metadata.apiKey).toBe('secret-value');
	}
);

it('attaches the last opened project from Home without opening it again', async () => {
	const storage = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: storage.get.bind(storage),
		setItem: storage.set.bind(storage)
	});
	try {
		const project = decodeProject(tutorial);
		await ProjectService.saveAndIndex(project);
		globalState.currentProject = project;
		globalState.currentProject = null;
		const other = decodeProject(tutorial);
		other.detail.id = 42;
		globalState.userProjectsDetails.unshift(other.detail);
		const last = globalState.lastOpenedProject;
		expect(last?.id).toBe(project.detail.id);
		const draft = createDraft();
		draft.values.email = 'test@example.org';
		vi.spyOn(VersionService, 'getAppVersion').mockResolvedValue('4');
		const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ id: draft.id }));
		await deliver(
			'bug',
			draft,
			'settings_support',
			null,
			() => globalState.currentProject,
			new Settings(),
			last?.id
		);
		expect(draft.sent).toBe(true);
		expect(globalState.currentProject).toBeNull();
		const body = send.mock.calls[0][1]!.body as FormData;
		expect(JSON.parse(String(body.get('report')))).toMatchObject({
			context: 'project',
			kind: project.kind
		});
		expect(await (body.get('project') as File).text()).toBe(await reportProject(project).text());
		globalState.userProjectsDetails = [other.detail];
		expect(globalState.lastOpenedProject).toBeUndefined();
	} finally {
		vi.unstubAllGlobals();
	}
});

it('[QC review] keeps a retry safe when the user edits a report after a lost response', async () => {
	const draft = createDraft();
	draft.values = {
		title: 'Original',
		observed: 'Video freezes',
		expected: 'Video plays',
		steps: 'Press play',
		email: 'test@example.org'
	};
	const version = vi.spyOn(VersionService, 'getAppVersion').mockResolvedValue('4');
	const originalId = draft.id;
	const send = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Lost response'));
	try {
		await deliver('bug', draft, 'settings_support', null, () => null);
		expect(draft.error).toBe('prepare');
		expect(send).not.toHaveBeenCalled();
		await deliver('bug', draft, 'settings_support', null, () => null, new Settings());
		expect(send).toHaveBeenCalledTimes(1);
		const first = send.mock.calls[0][1]!.body as FormData;
		expect(first.has('project')).toBe(false);
		expect((first.get('attachment') as File).name).toBe('qc-settings.json');
		expect(draft.sent).toBe(false);
		draft.values.title = 'Updated';
		draft.files = [new File(['evidence'], 'sample.txt')];
		// The current server acknowledges the original ID without storing changed content.
		send.mockImplementation(async (_url, init) => {
			const report = JSON.parse(String((init!.body as FormData).get('report')));
			return Response.json({ id: report.id }, { status: report.id === originalId ? 200 : 201 });
		});
		await deliver('bug', draft, 'settings_support', null, () => null, new Settings());
		if (draft.sent) {
			const body = send.mock.calls[1][1]!.body as FormData;
			const report = JSON.parse(String(body.get('report')));
			expect(report.title).toBe('Updated');
			expect(body.getAll('attachment').map((file) => (file as File).name)).toEqual([
				'qc-settings.json',
				'sample.txt'
			]);
			expect(report.id).not.toBe(originalId);
		} else {
			expect(draft.values.title).toBe('Updated');
			expect(draft.files).toHaveLength(1);
		}
	} finally {
		send.mockRestore();
		version.mockRestore();
	}
});

it.each([
	[400, 'badReport'],
	[409, 'conflict'],
	[413, 'limit'],
	[429, 'rate'],
	[500, 'serverError'],
	[507, 'storageFull'],
	[504, 'timedOut']
] as const)('preserves a failed review on HTTP %i', async (status, error) => {
	const draft = createDraft();
	draft.values = { email: 'test@example.org', comment: 'Good' };
	draft.rating = 5;
	vi.spyOn(VersionService, 'getAppVersion').mockResolvedValue('4');
	const network = vi
		.spyOn(globalThis, 'fetch')
		.mockResolvedValueOnce(Response.json({ field: 'email', retryAfter: 30 }, { status }));
	await deliver('review', draft, 'settings_support', null, () => null, new Settings());
	expect(draft.error).toBe(error);
	expect(draft.values.comment).toBe('Good');
	expect(draft.rating).toBe(5);
	expect(draft.busy).toBe(false);
	expect((network.mock.calls[0][1]!.body as FormData).has('project')).toBe(false);
	expect((network.mock.calls[0][1]!.body as FormData).has('attachment')).toBe(false);
	if (status === 429) expect(draft.retryAfter).toBe(30);
	if (status === 400) expect(draft.field).toBe('email');
});

it('does not clear a draft when the project changes before the server replies', async () => {
	const project = decodeProject(tutorial);
	const draft = createDraft();
	draft.values = { email: 'test@example.org', title: 'Idea', situation: 'a', desired: 'b' };
	vi.spyOn(VersionService, 'getAppVersion').mockResolvedValue('4');
	let changed = false;
	const send = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => {
		changed = true;
		return Response.json({ id: draft.id });
	});
	await deliver(
		'idea',
		draft,
		'settings_support',
		project,
		() => (changed ? null : project),
		new Settings()
	);
	expect((send.mock.calls[0][1]!.body as FormData).has('project')).toBe(false);
	expect((send.mock.calls[0][1]!.body as FormData).has('attachment')).toBe(false);
	expect(draft.sent).toBe(false);
	expect(draft.values.title).toBe('Idea');
});
