import { afterEach, describe, expect, it, vi } from 'vitest';

import Exporter, {
	DEFAULT_YTB_CHAPTERS_FORMAT,
	formatYouTubeChapterLine,
	getRandomBackgroundCandidates,
	prepareRandomBackgroundProject,
	resolveProjectVideoExportRange,
	selectRandomBackgroundCandidate,
	type YouTubeChapterFormatValues
} from '$lib/classes/Exporter';
import {
	AssetClip,
	AssetType,
	Batch,
	Category,
	Edition,
	Style,
	StylesData,
	SubtitleClip,
	TrackType,
	Project,
	ProjectDetail,
	ProjectContent,
	Timeline
} from '$lib/classes';
import * as fs from '@tauri-apps/plugin-fs';
import * as path from '@tauri-apps/api/path';
import { VerseTranslation } from '$lib/classes/Translation.svelte';
import { AnalyticsService } from '$lib/services/AnalyticsService';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';
import Settings from '$lib/classes/Settings.svelte';
import { decodeProject, encodeProject } from '$lib/editor/projectFile';
import { BatchService } from '$lib/services/batch/BatchService';
import { ProjectService } from '$lib/services/ProjectService';
import ExportFileService from '$lib/services/ExportFileService';
import { ExportMediaInputBuilder } from '../../../fixtures/v3/ExportMediaInputBuilder';
import { AssetTrack, SubtitleTrack, CustomTextTrack } from '$lib/classes/Track.svelte';
import { nativeMedia } from '$lib/render/nativeProject';
import { globalState } from '$lib/runes/main.svelte';
import ExportService from '$lib/services/ExportService';
import Exportation, { ExportKind, ExportState } from '$lib/classes/Exportation.svelte';

vi.mock('@tauri-apps/api/path', { spy: true });
vi.mock('@tauri-apps/plugin-fs', { spy: true });

afterEach(() => vi.restoreAllMocks());

const baseValues: YouTubeChapterFormatValues = {
	timestamp: '0:03',
	surahNumber: 20,
	surahTranslation: 'Ta-Ha',
	surahTransliteration: 'Taha',
	verseArabic: 'طه',
	verseNumber: 2,
	hizbNumber: 32,
	juzNumber: 16,
	rubNumber: 127,
	verseTranslation: 'We have not sent down to you the Quran that you be distressed'
};

describe('Native project rendering', () => {
	it('provides a seekable timeline without introducing any media into an empty project', () => {
		const timeline = new Timeline([
			new AssetTrack(TrackType.Video),
			new AssetTrack(TrackType.Audio),
			new SubtitleTrack()
		]);
		const project = new Project(new ProjectDetail('Empty', ''), new ProjectContent(timeline));

		expect(timeline.getLongestTrackDuration().ms).toBe(0);
		expect(nativeMedia(project)).toMatchObject({
			playbackDuration: 120,
			videos: [],
			audios: []
		});
	});

	it.each([false, true])(
		'honors explicit SRT verse numbers (%s) over local preview styles',
		async (enabled) => {
			initializeClassRegistry();
			const previous = globalState.currentProject;
			const priorSettings = globalState.settings;
			const track = new SubtitleTrack();
			const clip = new SubtitleClip(0, 1000, 1, 1, 0, 0, 'بسم', [], true, true, {});
			clip.translations.fr = new VerseTranslation('Au nom', 'reviewed');
			track.clips = [clip];
			const project = new Project(
				new ProjectDetail('A', ''),
				new ProjectContent(new Timeline([track]))
			);
			project.content.projectTranslation.addedTranslationEditions.push(
				new Edition('fr', 'fr', '', 'fr', 'ltr', '', '', '', '')
			);
			const french = new StylesData('fr', [
				new Category({
					id: 'text',
					styles: [
						new Style({ id: 'show-verse-number', value: true }),
						new Style({ id: 'verse-number-position', value: 'before' }),
						new Style({ id: 'verse-number-format', value: '[<number>]' })
					]
				})
			]);
			french.overrides[clip.id] = { 'show-verse-number': !enabled };
			project.content.videoStyle.styles.push(new StylesData('arabic', []), french);
			const save = vi.spyOn(ExportFileService, 'saveTextFile').mockResolvedValue('test.srt');
			vi.spyOn(AnalyticsService, 'trackSubtitlesExport').mockImplementation(() => {});
			try {
				globalState.currentProject = project;
				globalState.settings = new Settings();
				globalState.settings.subtitleExportSettings.includedTarget = { fr: true };
				globalState.settings.subtitleExportSettings.exportVerseNumbers = { fr: enabled };
				const request = Exporter.exportSubtitles(
					globalState.currentProject!,
					globalState.settings!.subtitleExportSettings
				);
				globalState.currentProject = null;
				await request;
				expect(save.mock.calls[0][1]).toContain('Au nom');
				expect(save.mock.calls[0][1].includes('[1]')).toBe(enabled);
				expect(french.overrides[clip.id]['show-verse-number']).toBe(!enabled);
			} finally {
				globalState.currentProject = previous;
				globalState.settings = priorSettings;
			}
		}
	);

	it('persists and queues the requested revision even if the editor and preferences change before I/O', async () => {
		initializeClassRegistry();
		const previous = globalState.currentProject;
		const priorSettings = globalState.settings;
		const priorExports = globalState.exportations;
		const project = new Project(
			new ProjectDetail('A', ''),
			new ProjectContent(
				new Timeline([
					new AssetTrack(TrackType.Video),
					new AssetTrack(TrackType.Audio),
					new SubtitleTrack(),
					new CustomTextTrack()
				])
			)
		);
		project.projectEditorState.export.customFileName = 'Requested';
		project.projectEditorState.export.videoStartTime = 9_000;
		project.projectEditorState.export.videoEndTime = 12_000;
		project.content.videoStyle.styles.push(
			new StylesData('global', [
				new Category({
					id: 'general',
					styles: [new Style({ id: 'video-dimension', value: { width: 1280, height: 720 } })]
				})
			])
		);
		globalState.currentProject = project;
		globalState.settings = new Settings();
		globalState.settings.exportSettings.videoCodec = 'h265';
		globalState.exportations = [];
		const monitor = globalState.uiState.showExportMonitor;
		const worker = Exporter as unknown as {
			ensureBackgroundWorkersStarted: () => void;
			openExportWindow: (id: string) => Promise<void>;
		};
		const open = vi.spyOn(worker, 'openExportWindow').mockResolvedValue();
		vi.spyOn(worker, 'ensureBackgroundWorkersStarted').mockImplementation(() => {});
		vi.spyOn(ExportService, 'getExportFolder').mockResolvedValue('test');
		vi.spyOn(ProjectService, 'ensureFolder').mockResolvedValue('test');
		vi.spyOn(Exportation.prototype, 'startAnalytics').mockImplementation(() => {});
		vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
		vi.spyOn(path, 'join').mockImplementation(async (...parts) => parts.join('/'));
		const files = new Map<string, string>();
		vi.spyOn(fs, 'exists').mockImplementation(async (path) => files.has(String(path)));
		vi.spyOn(fs, 'writeTextFile').mockImplementation(async (path, text) => {
			files.set(String(path), text);
		});
		vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
			files.set(String(to), files.get(String(from))!);
			files.delete(String(from));
		});
		vi.spyOn(fs, 'readTextFile').mockImplementation(async (path) => files.get(String(path))!);
		try {
			const request = Exporter.exportVideo(globalState.currentProject!);
			project.detail.name = 'Edited';
			globalState.settings.exportSettings.videoCodec = 'h264';
			globalState.currentProject = new Project(new ProjectDetail('B', ''));
			await request;
			const job = globalState.exportations[0];
			expect(job.finalFilePath).toBe('test/Requested.mp4');
			expect(job).toMatchObject({
				videoStartTime: 9_000,
				videoEndTime: 12_000,
				videoLength: 3_000
			});
			expect(job.preferences?.videoCodec).toBe('h265');
			expect(job.sourceProjectId).toBe(project.detail.id);
			expect(open).toHaveBeenCalledExactlyOnceWith(String(job.exportId));
			const frozen = await ExportService.loadProject(job.exportId);
			expect(frozen.detail.name).toBe('A');
			expect(frozen.content.timeline.getRecitationTrack()).toBeInstanceOf(SubtitleTrack);
		} finally {
			globalState.uiState.showExportMonitor = monitor;
			globalState.currentProject = previous;
			globalState.settings = priorSettings;
			globalState.exportations = priorExports;
		}
	});

	it('composes visible video tracks from the background up', () => {
		const first = new AssetTrack(TrackType.Video);
		const plan = new AssetClip(0, 1000, 2);
		plan.composition = { enabled: true, color: '#00ff00', values: [0.28, 0.12, 0.6, 0.7, 1, 0, 0] };
		first.clips = [plan];
		const extra = new AssetTrack(TrackType.Video);
		extra.clips = [new AssetClip(0, 1000, 1)];
		const project = new Project(
			new ProjectDetail('Two plans', ''),
			new ProjectContent(new Timeline([first, extra]))
		);
		project.content.assets = [
			{ id: 1, filePath: 'background.mp4', type: AssetType.Video },
			{ id: 2, filePath: 'subject.mp4', type: AssetType.Video }
		] as typeof project.content.assets;
		project.content.videoStyle.styles.push(new StylesData('global'));
		expect(nativeMedia(project).videos.map((v) => [v.track, v.path])).toEqual([
			[0, 'background.mp4'],
			[1, 'subject.mp4']
		]);
		expect(nativeMedia(project).videos[1].settings).toEqual({
			enabled: true,
			values: [
				[0, 1, 0, 0.28],
				[0.12, 0.6, 0.7, 1],
				[0, 0, 0, 0]
			]
		});
		project.content.timeline.tracks.reverse();
		expect(nativeMedia(project).videos[0].path).toBe('subject.mp4');
		first.hidden = true;
		expect(nativeMedia(project).videos.map((v) => v.path)).toEqual(['background.mp4']);
	});

	it('keeps audio layers independent from analysis and omits only muted tracks', () => {
		const voice = new AssetTrack(TrackType.Audio);
		const music = new AssetTrack(TrackType.Audio);
		const clip = new AssetClip(250, 3000, 1);
		clip.volumePercent = 30;
		clip.sourceStartTime = 150;
		voice.clips = [new AssetClip(500, 4000, 2)];
		music.clips = [clip];
		const project = new Project(
			new ProjectDetail('Mix', ''),
			new ProjectContent(new Timeline([voice, music]))
		);
		project.content.assets = [
			{ id: 1, filePath: 'music.mp3', type: AssetType.Audio },
			{ id: 2, filePath: 'voice.mp3', type: AssetType.Audio }
		] as typeof project.content.assets;
		project.content.timeline.analysisTrackId = voice.id;
		voice.locked = true;
		expect(nativeMedia(project).audios).toMatchObject([
			{ path: 'music.mp3', start: 0.25, volume: 0.3, offset: 0.15 },
			{ path: 'voice.mp3', start: 0.5 }
		]);
		music.hidden = true;
		expect(nativeMedia(project).audios.map((sound) => sound.path)).toEqual(['voice.mp3']);
	});

	it('keeps animated media framing independent across tracks and a crossfade', () => {
		const background = new AssetClip(0, 1000, 1);
		const outgoing = new AssetClip(200, 800, 2);
		const incoming = new AssetClip(600, 1250, 3);
		const bottom = new AssetTrack(TrackType.Video);
		const top = new AssetTrack(TrackType.Video);
		bottom.clips = [background];
		top.clips = [outgoing, incoming];
		const project = new Project(
			new ProjectDetail('Framing', ''),
			new ProjectContent(new Timeline([top, bottom]))
		);
		project.content.assets = [1, 2, 3].map((id) => ({
			id,
			filePath: String(id),
			type: AssetType.Video
		})) as typeof project.content.assets;
		const styles = new StylesData('global', [
			new Category({
				id: 'general',
				styles: [
					new Style({ id: 'media-fill', value: false }),
					new Style({ id: 'media-scale', value: 100 }),
					new Style({ id: 'media-rotation', value: 0 }),
					new Style({ id: 'media-position-x', value: 0 }),
					new Style({ id: 'media-position-y', value: 0 }),
					new Style({ id: 'video-clip-transition', value: 'crossfade' })
				]
			})
		]);
		project.content.videoStyle.styles.push(styles);
		styles.setKeyframe('media-scale', 400, 150);
		styles.setStyleForClips([outgoing.id], 'media-scale', 225);
		styles.setStyleForClips([outgoing.id], 'media-fill', true);
		styles.setStyleForClips([outgoing.id], 'media-rotation', 90);
		styles.setKeyframe('media-scale', 500, 250, [outgoing.id]);
		styles.setStyleForClips([incoming.id], 'media-position-x', -50);
		styles.setKeyframe('media-position-y', 650, 50, [incoming.id]);
		const { videos } = nativeMedia(project, 29.97);
		const [baseFrames, outFrames, inFrames] = videos.map((clip) => clip.transforms!);
		expect(videos.map(({ track, start }) => [track, start])).toEqual([
			[0, 0],
			[1, 0.2],
			[1, 0.6]
		]);
		expect(baseFrames.map(({ start, values }) => [start, values[0]])).toEqual([
			[0, [1, 0, 0.5, 0.5]],
			[0.4, [1.5, 0, 0.5, 0.5]]
		]);
		expect(outFrames.map(({ start, values }) => [start, values[0]])).toEqual([
			[0.2, [2.25, 1, 0.5, 0.5]],
			[0.5, [2.5, 1, 0.5, 0.5]]
		]);
		expect(outFrames[1].values[1][1]).toBeCloseTo(1);
		expect(inFrames.map(({ start, values }) => [start, values[0]])).toEqual([
			[0.6, [1.5, 0, 0.25, 0.5]],
			[0.65, [1.5, 0, 0.25, 0.75]]
		]);
		expect(inFrames[1].values[1]).toEqual([1, 0, 0, 0]);
	});

	it.each([
		[ExportState.WaitingForRecord, false],
		[ExportState.Initializing, true],
		[ExportState.CreatingVideo, true],
		[ExportState.Canceled, false],
		[ExportState.Exported, false],
		[ExportState.Error, false]
	] as const)('reserves the video queue for %s only while active', (currentState, busy) => {
		const prior = globalState.exportations;
		try {
			globalState.exportations = [
				{ exportId: 13, exportKind: ExportKind.Video, currentState } as Exportation
			];
			expect(Reflect.get(Exporter, 'hasActiveVideoExport')()).toBe(busy);
		} finally {
			globalState.exportations = prior;
		}
	});

	it('advances to the next project without a capture window', async () => {
		const prior = globalState.exportations;
		const item = {
			exportId: 17,
			exportKind: ExportKind.Video,
			currentState: ExportState.WaitingForRecord
		} as Exportation;
		const open = vi
			.spyOn(
				Exporter as unknown as { openExportWindow: (id: string) => Promise<void> },
				'openExportWindow'
			)
			.mockResolvedValue();
		vi.spyOn(ExportService, 'saveExports').mockResolvedValue(undefined);
		try {
			globalState.exportations = [item];
			await Reflect.get(Exporter, 'processExportQueue')();
			await Reflect.get(Exporter, 'processExportQueue')();
			expect(open).toHaveBeenCalledExactlyOnceWith('17');
			expect(globalState.exportations[0].currentState).toBe(ExportState.Initializing);
		} finally {
			globalState.exportations = prior;
		}
	});

	it.each([true, false])(
		'keeps offsets, clip gain, chroma settings and the V3 visual schedule (still %s)',
		(still) => {
			const prior = globalState.currentProject;
			const video = new AssetTrack(TrackType.Video);
			const audio = new AssetTrack(TrackType.Audio);
			const voice = new AssetClip(1000, 6000, 1);
			voice.volumePercent = 170;
			voice.sourceStartTime = 800;
			audio.clips = [voice];
			video.clips = still
				? [new AssetClip(0, 0, 2)]
				: [new AssetClip(0, 3000, 1), new AssetClip(3001, 6000, 1)];
			const styles = new StylesData('global', [
				new Category({
					id: 'general',
					styles: [
						new Style({ id: 'video-clip-transition', value: 'crossfade' }),
						new Style({ id: 'video-clip-transition-duration', value: 500 })
					]
				})
			]);
			const assets = [
				{ id: 1, filePath: 'clip.mp4', type: AssetType.Video },
				{ id: 2, filePath: 'image.png', type: AssetType.Image }
			];
			globalState.currentProject = {
				content: {
					timeline: new Timeline([video, audio]),
					assets,
					getAssetById: (id: number) => assets[id - 1],
					videoStyle: { getStylesOfTarget: () => styles }
				}
			} as unknown as Project;
			try {
				const project = globalState.currentProject;
				globalState.currentProject = null;
				(video.clips[0] as AssetClip).composition = {
					enabled: true,
					color: '#00ff00',
					values: [0.33, 0.12, 0.5, 1, 1, 0, 0]
				};
				const data = nativeMedia(project);
				expect(data).toMatchObject({ duration: 6, playbackDuration: 126 });
				expect(data.audios[0]).toMatchObject({ start: 1, end: 6, offset: 0.8, volume: 1.7 });
				expect(data.videos[0].settings?.enabled).toBe(true);
				expect(data.videos[0].settings!.values[0]).toEqual([0, 1, 0, 0.33]);
				if (still) expect(data.videos[0]).toMatchObject({ start: 0, end: 6, image: true });
				else expect(data.videos[1].start).toBe(2.501);
			} finally {
				globalState.currentProject = prior;
			}
		}
	);
});

describe('YouTube chapter formatting', () => {
	it('keeps the default chapter output shape', () => {
		expect(formatYouTubeChapterLine(DEFAULT_YTB_CHAPTERS_FORMAT, baseValues)).toBe(
			'0:03 Surah 20, Verse 2'
		);
	});

	it('replaces verse placeholders in a custom format', () => {
		const line = formatYouTubeChapterLine(
			'<timestamp> <surah-number>:<verse-number> <verse-arabic> - <verse-translation>',
			baseValues
		);

		expect(line).toBe(
			'0:03 20:2 طه - We have not sent down to you the Quran that you be distressed'
		);
	});

	it('replaces surah name placeholders', () => {
		const line = formatYouTubeChapterLine(
			'<timestamp> <surah-transliteration> / <surah-translation>',
			baseValues
		);

		expect(line).toBe('0:03 Taha / Ta-Ha');
	});

	it('replaces Quran division placeholders', () => {
		const line = formatYouTubeChapterLine(
			'<timestamp> Hizb <hizb-number> Juz <juz-number> Rub <rub-number>',
			baseValues
		);

		expect(line).toBe('0:03 Hizb 32 Juz 16 Rub 127');
	});

	it('keeps unknown placeholders and supports blank verse translations', () => {
		const line = formatYouTubeChapterLine('<timestamp> <verse-translation> <unknown>', {
			...baseValues,
			verseTranslation: ''
		});

		expect(line).toBe('0:03  <unknown>');
	});
});

describe('Project video export range', () => {
	it('keeps a project-specific range lasting at least one second', () => {
		expect(resolveProjectVideoExportRange(1_250, 5_250, 10_000)).toEqual([1_250, 5_250]);
	});

	it('uses the full audio duration when the project range is shorter than one second', () => {
		expect(resolveProjectVideoExportRange(500, 1_400, 10_000)).toEqual([0, 10_000]);
		expect(resolveProjectVideoExportRange(0, 0, 10_000)).toEqual([0, 10_000]);
	});
});

/**
 * Construit un projet minimal pour tester la préparation d'un export vidéo.
 * @param {{ addRandomBackground?: boolean; exportWithoutBackground?: boolean; videoClips?: AssetClip[] }} options Options de l'état d'export et de la piste vidéo.
 * @returns {{ project: Project; videoTrack: { clips: AssetClip[] }; addAssetHeadless: ReturnType<typeof vi.fn> }} Projet et dépendances observables.
 */
function createRandomBackgroundProjectFixture(
	options: {
		addRandomBackground?: boolean;
		exportWithoutBackground?: boolean;
		videoClips?: AssetClip[];
	} = {}
) {
	const videoTrack = new AssetTrack(TrackType.Video);
	videoTrack.clips = options.videoClips ?? [];
	const audioTrack = new AssetTrack(TrackType.Audio);
	audioTrack.clips.push(new AssetClip(0, 5000, 1));
	const addAssetHeadless = vi.fn();
	const project = {
		projectEditorState: {
			export: {
				addRandomBackground: options.addRandomBackground ?? true,
				exportWithoutBackground: options.exportWithoutBackground ?? false
			}
		},
		content: {
			timeline: new Timeline([videoTrack, new AssetTrack(TrackType.Audio), audioTrack]),
			addAssetHeadless
		}
	} as unknown as Project;

	return { project, videoTrack, addAssetHeadless };
}

describe('Random export backgrounds', () => {
	it('filters compatible files without entering subdirectories', () => {
		const entries = [
			{ name: 'image.PNG', isFile: true, isDirectory: false },
			{ name: 'clip.webm', isFile: true, isDirectory: false },
			{ name: 'audio.mp3', isFile: true, isDirectory: false },
			{ name: 'notes.txt', isFile: true, isDirectory: false },
			{ name: 'nested', isFile: false, isDirectory: true }
		];

		expect(getRandomBackgroundCandidates(entries)).toEqual(['image.PNG', 'clip.webm']);
	});

	it('selects candidates independently from the random value', () => {
		const entries = [
			{ name: 'first.jpg', isFile: true, isDirectory: false },
			{ name: 'second.mp4', isFile: true, isDirectory: false }
		];

		expect(selectRandomBackgroundCandidate(entries, 0)).toBe('first.jpg');
		expect(selectRandomBackgroundCandidate(entries, 0.99)).toBe('second.mp4');
	});

	it('does nothing when the option is disabled or the video track is not empty', async () => {
		const disabled = createRandomBackgroundProjectFixture({ addRandomBackground: false });
		const disabledReader = vi.fn(async () => []);
		await prepareRandomBackgroundProject(disabled.project, 'pool', {
			readDirectory: disabledReader
		});
		expect(disabled.videoTrack.clips).toHaveLength(0);
		expect(disabledReader).not.toHaveBeenCalled();

		const existing = createRandomBackgroundProjectFixture({
			videoClips: [new AssetClip(0, 100, 4)]
		});
		const existingReader = vi.fn(async () => []);
		await prepareRandomBackgroundProject(existing.project, 'pool', {
			readDirectory: existingReader
		});
		expect(existing.videoTrack.clips).toHaveLength(1);
		expect(existingReader).not.toHaveBeenCalled();
	});

	it('falls back silently for an empty, inaccessible, or invalid pool', async () => {
		const empty = createRandomBackgroundProjectFixture();
		await prepareRandomBackgroundProject(empty.project, 'pool', {
			readDirectory: async () => [{ name: 'sound.mp3', isFile: true, isDirectory: false }]
		});
		expect(empty.videoTrack.clips).toHaveLength(0);

		const inaccessible = createRandomBackgroundProjectFixture();
		await prepareRandomBackgroundProject(inaccessible.project, 'pool', {
			readDirectory: async () => {
				throw new Error('access denied');
			}
		});
		expect(inaccessible.videoTrack.clips).toHaveLength(0);

		const invalid = createRandomBackgroundProjectFixture();
		await prepareRandomBackgroundProject(invalid.project, 'pool', {
			readDirectory: async () => [{ name: 'broken.jpg', isFile: true, isDirectory: false }]
		});
		expect(invalid.videoTrack.clips).toHaveLength(0);
	});

	it('respects the selected background target when several video tracks are empty', async () => {
		const { project, videoTrack, addAssetHeadless } = createRandomBackgroundProjectFixture();
		const destination = new AssetTrack(TrackType.Video);
		project.content.timeline.addTrack(destination);
		project.content.timeline.videoTrackId = videoTrack.id;
		expect(addAssetHeadless).not.toHaveBeenCalled();
		addAssetHeadless.mockReturnValue({
			id: 42,
			type: AssetType.Image,
			exists: true,
			checkExistence: vi.fn()
		});
		await prepareRandomBackgroundProject(project, 'pool', {
			readDirectory: async () => [{ name: 'background.jpg', isFile: true, isDirectory: false }],
			joinPath: async () => 'background.jpg'
		});
		expect(videoTrack.clips[0]).toMatchObject({ assetId: 42 });
		expect(destination.clips).toHaveLength(0);
	});

	it('creates a non-looping image clip', async () => {
		const fixture = createRandomBackgroundProjectFixture();
		const asset = {
			id: 7,
			type: AssetType.Image,
			exists: true,
			checkExistence: vi.fn(async () => undefined),
			ensureDurationLoaded: vi.fn(async () => undefined),
			hasDurationLoadError: vi.fn(() => false)
		};
		fixture.addAssetHeadless.mockReturnValue(asset);

		await prepareRandomBackgroundProject(fixture.project, 'pool', {
			readDirectory: async () => [{ name: 'background.jpg', isFile: true, isDirectory: false }],
			joinPath: async (folder, fileName) => `${folder}/${fileName}`
		});

		expect(fixture.videoTrack.clips[0]).toMatchObject({
			assetId: 7,
			startTime: 0,
			endTime: 0,
			loopUntilAudioEnd: false
		});
	});

	it('creates a looping video clip covering the audio duration', async () => {
		const fixture = createRandomBackgroundProjectFixture();
		const asset = {
			id: 8,
			type: AssetType.Video,
			exists: true,
			checkExistence: vi.fn(async () => undefined),
			ensureDurationLoaded: vi.fn(async () => undefined),
			hasDurationLoadError: vi.fn(() => false)
		};
		fixture.addAssetHeadless.mockReturnValue(asset);

		await prepareRandomBackgroundProject(fixture.project, 'pool', {
			readDirectory: async () => [{ name: 'background.mp4', isFile: true, isDirectory: false }],
			joinPath: async (folder, fileName) => `${folder}/${fileName}`
		});

		expect(asset.ensureDurationLoaded).toHaveBeenCalledOnce();
		expect(fixture.videoTrack.clips[0]).toMatchObject({
			assetId: 8,
			startTime: 0,
			endTime: 5000,
			loopUntilAudioEnd: true
		});
	});

	it('does not add a background when transparent export is enabled', async () => {
		const fixture = createRandomBackgroundProjectFixture({ exportWithoutBackground: true });
		const reader = vi.fn(async () => [
			{ name: 'background.jpg', isFile: true, isDirectory: false }
		]);

		await prepareRandomBackgroundProject(fixture.project, 'pool', { readDirectory: reader });

		expect(reader).not.toHaveBeenCalled();
		expect(fixture.videoTrack.clips).toHaveLength(0);
	});
});

describe('Background media export inputs', () => {
	it('rounds audio and video timings while preserving gain above 100%', () => {
		const previousProject = globalState.currentProject;
		const clip = new AssetClip(1000.25, 8030.75, 10);
		clip.sourceStartTime = 7.75;
		clip.volumePercent = 189.5;
		globalState.currentProject = {
			content: {
				timeline: { getMediaTrack: () => ({ clips: [clip] }) },
				getAssetById: () => ({ filePath: 'media.mp4', type: AssetType.Video })
			}
		} as unknown as Project;

		try {
			expect(ExportMediaInputBuilder.getVideoInputs()).toEqual([
				{
					path: 'media.mp4',
					loop_until_audio_end: false,
					source_start_ms: 8,
					timeline_start_ms: 1000,
					duration_ms: 7031
				}
			]);
			expect(ExportMediaInputBuilder.getAudioInputs()).toEqual({
				audios: ['media.mp4'],
				audioClips: [
					{
						path: 'media.mp4',
						source_start_ms: 8,
						timeline_start_ms: 1000,
						duration_ms: 7031,
						volume_percent: 189.5
					}
				]
			});
		} finally {
			globalState.currentProject = previousProject;
		}
	});

	it.each([
		[7030.08547008544, 7030],
		[7030.9, 7031],
		[0, 7030]
	])('exports integer image zoom durations for a %s ms clip', (duration, expectedZoomDuration) => {
		const previousProject = globalState.currentProject;
		const imageClip = new AssetClip(0, duration, 11);
		const originalDuration = imageClip.duration;
		imageClip.animateImageZoom = true;
		imageClip.imageZoomEnd = 1.75;
		globalState.currentProject = {
			content: {
				timeline: {
					getMediaTrack: () => ({ clips: [imageClip] }),
					getLongestTrackDurationIgnoringLoopedVideo: () => ({ ms: 7030.08547008544 })
				},
				getAssetById: () => ({ filePath: 'still.png', type: AssetType.Image })
			}
		} as unknown as Project;

		try {
			expect(ExportMediaInputBuilder.getVideoInputs()).toEqual([
				{
					path: 'still.png',
					loop_until_audio_end: false,
					source_start_ms: 0,
					timeline_start_ms: 0,
					duration_ms: Math.round(duration),
					image_zoom_duration_ms: expectedZoomDuration,
					image_zoom_end: 1.75
				}
			]);
			expect(imageClip.duration).toBe(originalDuration);
		} finally {
			globalState.currentProject = previousProject;
		}
	});

	it('exports timed image clips with their timeline duration', () => {
		const previousProject = globalState.currentProject;
		const videoClip = new AssetClip(0, 5_000, 10);
		const imageClip = new AssetClip(5_001, 15_001, 11);
		imageClip.animateImageZoom = true;
		imageClip.imageZoomEnd = 2;
		const assets = new Map([
			[
				10,
				{
					filePath: 'background.mp4',
					type: AssetType.Video,
					duration: { ms: 5_000 }
				}
			],
			[
				11,
				{
					filePath: 'still.png',
					type: AssetType.Image,
					duration: { ms: 0 }
				}
			]
		]);
		globalState.currentProject = {
			content: {
				timeline: { getMediaTrack: () => ({ clips: [videoClip, imageClip] }) },
				getAssetById: (id: number) => assets.get(id)
			}
		} as unknown as Project;

		try {
			expect(ExportMediaInputBuilder.getVideoInputs()).toEqual([
				{
					path: 'background.mp4',
					loop_until_audio_end: false,
					source_start_ms: 0,
					timeline_start_ms: 0,
					duration_ms: 5_000
				},
				{
					path: 'still.png',
					loop_until_audio_end: false,
					source_start_ms: 0,
					timeline_start_ms: 5_001,
					duration_ms: 10_000,
					image_zoom_duration_ms: 10_000,
					image_zoom_end: 2
				}
			]);
		} finally {
			globalState.currentProject = previousProject;
		}
	});

	it('exports media layout overrides for each video and image clip', () => {
		const previousProject = globalState.currentProject;
		const videoClip = new AssetClip(0, 5_000, 10);
		const imageClip = new AssetClip(5_001, 10_001, 11);
		const styles = new StylesData('global', [
			new Category({
				id: 'general',
				styles: [
					new Style({ id: 'media-fill', value: false }),
					new Style({ id: 'media-scale', value: 100 }),
					new Style({ id: 'media-rotation', value: 0 }),
					new Style({ id: 'media-position-x', value: 0 }),
					new Style({ id: 'media-position-y', value: 0 })
				]
			})
		]);
		styles.setStyleForClips([videoClip.id], 'media-fill', true);
		styles.setStyleForClips([videoClip.id], 'media-scale', 125.5);
		styles.setStyleForClips([videoClip.id], 'media-rotation', 90.5);
		styles.setStyleForClips([imageClip.id], 'media-rotation', -90.25);
		styles.setStyleForClips([imageClip.id], 'media-position-x', -20.75);
		styles.setStyleForClips([imageClip.id], 'media-position-y', 35.25);
		const assets = new Map([
			[10, { filePath: 'background.mp4', type: AssetType.Video, duration: { ms: 5_000 } }],
			[11, { filePath: 'still.png', type: AssetType.Image, duration: { ms: 0 } }]
		]);
		globalState.currentProject = {
			content: {
				timeline: { getMediaTrack: () => ({ clips: [videoClip, imageClip] }) },
				videoStyle: { getStylesOfTarget: () => styles },
				getAssetById: (id: number) => assets.get(id)
			}
		} as unknown as Project;

		try {
			expect(ExportMediaInputBuilder.getVideoInputs()).toEqual([
				expect.objectContaining({
					path: 'background.mp4',
					media_fill: true,
					media_scale: 125.5,
					media_rotation: 90.5
				}),
				expect.objectContaining({
					path: 'still.png',
					media_position_x: -20.75,
					media_position_y: 35.25,
					media_rotation: -90.25
				})
			]);
		} finally {
			globalState.currentProject = previousProject;
		}
	});
});

describe('Subtitle JSON export', () => {
	it('generates the same project-scoped JSON payload used by individual exports', () => {
		const clip = new SubtitleClip(250, 1250, 1, 2, 0, 1, 'verse', [], true, true);
		const project = {
			detail: { id: 42, name: 'Al-Fatiha', reciter: 'Reciter' },
			content: { timeline: { getSubtitleTrack: () => ({ clips: [clip] }) } }
		} as unknown as Project;

		const generated = Exporter.generateSubtitlesJson(project);
		const payload = JSON.parse(generated.content);

		expect(generated.segmentCount).toBe(1);
		expect(payload.project).toEqual({ id: 42, name: 'Al-Fatiha', reciter: 'Reciter' });
		expect(payload.segmentCount).toBe(1);
		expect(payload.segments[0]).toMatchObject({ startTimeMs: 250, endTimeMs: 1250 });
	});
});

describe('Batch backup', () => {
	it('exports one batch and its projects in the version 2 backup format', async () => {
		const batch = Batch.fromJSON({
			version: 1,
			id: 123,
			name: 'Complete Quran',
			createdAt: new Date().toISOString(),
			updatedAt: new Date().toISOString(),
			projects: [{ order: 1, projectId: 456 }]
		}) as Batch;
		vi.spyOn(BatchService, 'load').mockResolvedValue(batch);
		const project = new Project(
			new ProjectDetail('Backup', ''),
			new ProjectContent(
				new Timeline([
					new AssetTrack(TrackType.Video),
					new AssetTrack(TrackType.Audio),
					new SubtitleTrack(),
					new CustomTextTrack()
				])
			)
		);
		project.detail.id = 456;
		vi.spyOn(ProjectService, 'load').mockResolvedValue(project);
		const saveBackup = vi
			.spyOn(ExportFileService, 'saveTextFile')
			.mockResolvedValue('/backup.json');

		await Exporter.backupBatch(batch.id);

		const backup = JSON.parse(saveBackup.mock.calls[0][1]);
		expect(backup.version).toBe(2);
		expect(backup.projects).toEqual([JSON.parse(JSON.stringify(encodeProject(project)))]);
		expect(decodeProject(backup.projects[0]).detail.id).toBe(456);
		expect(backup.batches.map((savedBatch: Batch) => savedBatch.id)).toEqual([123]);
	});
});
