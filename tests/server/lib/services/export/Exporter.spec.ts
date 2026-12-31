import { afterEach, describe, expect, it, vi } from 'vitest';

import { Quran } from '$lib/classes/quran/Quran';
import { generateSubtitlesJson } from '$lib/services/export/subtitleContent';
import {
	DEFAULT_YTB_CHAPTERS_FORMAT,
	formatYouTubeChapterLine,
	generateYouTubeChapters,
	type YouTubeChapterFormatValues
} from '$lib/services/export/youtubeChapters';
import Exporter, {
	getRandomBackgroundCandidates,
	prepareRandomBackgroundProject,
	resolveProjectVideoExportRange,
	selectRandomBackgroundCandidate
} from '$lib/services/export/Exporter';
import { splitVideoRanges } from '$lib/components/projectEditor/tabs/export/VerseRangeSlider';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import {
	AssetClip,
	PredefinedSubtitleClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetType, TrackType } from '$lib/classes/enums';
import { Batch } from '$lib/classes/project/Batch';
import { Category, Style, StylesData } from '$lib/classes/styles';
import { Edition } from '$lib/classes/translations/Edition';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import ExportQueue, { mediaPaths } from '$lib/services/export/ExportQueue';
import * as capabilities from '$lib/platform/capabilities';
import * as core from '@tauri-apps/api/core';
import * as fs from '@tauri-apps/plugin-fs';
import * as path from '@tauri-apps/api/path';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import Settings from '$lib/classes/settings/Settings.svelte';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { BatchService } from '$lib/services/batch/BatchService';
import { ProjectService } from '$lib/services/project/ProjectService';
import ExportFileService from '$lib/services/export/ExportFileService';
import { AssetTrack, SubtitleTrack, CustomTextTrack } from '$lib/classes/timeline/tracks';
import { clipValue, setClipValue } from '$lib/core/clipParameters';
import { nativeMedia, resolveVisualizer } from '$lib/render/nativeProject';
import { loadStyleCategoryDefinitions } from '$lib/services/styles/StyleDefinitionCatalog';
import { WaveformService } from '$lib/services/media/WaveformService.svelte';
import { Duration } from '$lib/classes/timeline/Duration';
import { globalState } from '$lib/runes/globalState.svelte';
import ExportService, { applyExportProgress } from '$lib/services/export/ExportService';
import Exportation, { ExportKind, ExportState } from '$lib/classes/export/Exportation.svelte';

vi.mock('@tauri-apps/api/core', { spy: true });
vi.mock('@tauri-apps/api/path', { spy: true });
vi.mock('@tauri-apps/plugin-fs', { spy: true });

afterEach(() => vi.restoreAllMocks());

it('exports QPC2 from disk only and keeps Hafs when the pack is missing or unreadable', async () => {
	const { prepareRenderResources } = await import('$lib/services/export/prepareRender');
	const { default: fonts } = await import('$lib/services/styles/FontProvider');
	const resources = await import('$lib/services/translations/translationCatalog.svelte');
	const { library } = resources;
	const project = new Project(
		new ProjectDetail('Offline', ''),
		new ProjectContent(new Timeline([new SubtitleTrack()]))
	);
	const family = new Style({ id: 'font-family', value: 'QPC2' });
	project.content.videoStyle.styles.push(
		new StylesData('arabic', [new Category({ id: 'text', styles: [family] })])
	);
	vi.spyOn(resources, 'localLibrary').mockResolvedValue(undefined);
	const ipc = vi.spyOn(core, 'invoke').mockRejectedValue(new Error('read'));
	const installed = library.installed;
	const failures = library.failures;
	vi.stubGlobal('window', {});
	vi.stubGlobal('document', { fonts: new Set() });
	try {
		library.installed = {};
		library.failures = {};
		await prepareRenderResources(project);
		expect(fonts.getFontNameForVerse(1, 1, '2')).toBe('Hafs');
		expect(ipc).not.toHaveBeenCalled();

		library.installed.qpc2 = { bytes: 1, item: { id: 'qpc2' } } as (typeof installed)[string];
		await prepareRenderResources(project);
		expect(fonts.getFontNameForVerse(1, 1, '2')).toBe('Hafs');
		expect(family.value).toBe('QPC2');

		ipc.mockResolvedValue(new TextEncoder().encode('{"1:1":"QPC2_p0002"}').buffer);
		await prepareRenderResources(project);
		expect(fonts.getFontNameForVerse(1, 1, '2')).toBe('QPC2_p0002');
		expect(ipc.mock.calls.map(([cmd]) => cmd)).toEqual(Array(4).fill('resource_read'));
	} finally {
		fonts.invalidate('qpc2');
		library.installed = installed;
		library.failures = failures;
		vi.unstubAllGlobals();
	}
});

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

	it.each([ExportState.Canceled, ExportState.Error, ExportState.Exported])(
		'shares only rendered selections after success (%s)',
		async (state) => {
			const previous = globalState.exportations;
			const settings = globalState.settings;
			const project = new Project(
				new ProjectDetail('Private name', ''),
				new ProjectContent(new Timeline([new SubtitleTrack()]))
			);
			const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
			const source = 'one two three';
			project.content.projectTranslation.addedTranslationEditions.push(edition);
			project.content.projectTranslation.versesTranslations[edition.name] = { '1:1': source };
			project.content.videoStyle.styles.push(
				new StylesData('global', [
					new Category({
						id: 'general',
						styles: [new Style({ id: 'video-dimension', value: { width: 1280, height: 720 } })]
					})
				]),
				new StylesData(edition.name, [])
			);
			const track = project.content.timeline.getRecitationTrack();
			for (let i = 0; i < 3; i++) {
				const t = new VerseTranslation(source, 'reviewed');
				t.selectRange(source, i, i);
				t.manuallyEdited = true;
				track.clips.push(
					new SubtitleClip(1000 * i, 1000 * (i + 1), 1, 1, i, i, 'نص', [], false, i === 2, {
						[edition.name]: t
					})
				);
			}
			Object.assign(project.projectEditorState.export, {
				videoStartTime: 1000,
				videoEndTime: 3000,
				exportRangeMode: 'time',
				skipRanges: [{ startTime: 2000, endTime: 3000 }]
			});
			vi.spyOn(Exportation.prototype, 'startAnalytics').mockImplementation(() => {});
			vi.spyOn(Exportation.prototype, 'trackAnalyticsTerminal').mockReturnValue(true);
			vi.spyOn(core, 'invoke').mockResolvedValue(null);
			vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
			vi.spyOn(Quran, 'getSurahsNames').mockReturnValue([{ id: 1, transliteration: 'Al-Fatiha' }]);
			vi.stubGlobal('localStorage', { getItem: () => 'auth' });
			const fetch = vi.fn().mockRejectedValue(new Error('offline'));
			vi.stubGlobal('fetch', fetch);
			globalState.settings = new Settings();
			globalState.exportations = [];
			try {
				await ExportService.addExport(project.clone(), {
					finalFilePath: 'video.mp4',
					allowOverwrite: true,
					origin: 'ranges'
				});
				const job = globalState.exportations[0];
				expect(fetch).not.toHaveBeenCalled();
				const progress = {
					exportId: job.exportId,
					currentState: state,
					currentTime: 1000,
					progress: 100
				};
				applyExportProgress(progress);
				applyExportProgress({ ...progress, currentState: ExportState.Exported });
				expect(job.currentState).toBe(state);
				expect(fetch).toHaveBeenCalledTimes(state === ExportState.Exported ? 1 : 0);
				if (state === ExportState.Exported) {
					const [url, options] = fetch.mock.calls[0];
					expect(url).toContain('/trim/contribute');
					expect(options.body).not.toContain('Private name');
					expect(JSON.parse(options.body).items).toMatchObject([
						{ range: [1, 1], timing: [1000, 2000] }
					]);
				}
			} finally {
				globalState.settings = settings;
				globalState.exportations = previous;
				vi.unstubAllGlobals();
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
		globalState.settings.exportSettings.shareTranslationSplits = false;
		globalState.settings.exportSettings.renderer = 'cpu';
		globalState.exportations = [];
		const monitor = globalState.uiState.showExportMonitor;
		const worker = ExportQueue as unknown as {
			ensureBackgroundWorkersStarted: () => void;
			startExport: (id: string) => Promise<void>;
		};
		const open = vi.spyOn(worker, 'startExport').mockResolvedValue();
		vi.spyOn(worker, 'ensureBackgroundWorkersStarted').mockImplementation(() => {});
		vi.spyOn(ExportService, 'getExportFolder').mockResolvedValue('test');
		vi.spyOn(ProjectService, 'ensureFolder').mockResolvedValue('test');
		vi.spyOn(Exportation.prototype, 'startAnalytics').mockImplementation(() => {});
		vi.spyOn(core, 'invoke').mockResolvedValue(null);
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
			globalState.settings.exportSettings.shareTranslationSplits = true;
			globalState.settings.exportSettings.videoCodec = 'h264';
			globalState.settings.exportSettings.renderer = 'gpu';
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
			expect(job.preferences?.renderer).toBe('cpu');
			expect(job.preferences?.shareTranslationSplits).toBe(false);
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

	it('cleans the snapshot and releases media when queue publication fails', async () => {
		const project = new Project(
			new ProjectDetail('Private', ''),
			new ProjectContent(new Timeline([]))
		);
		const ipc = vi.spyOn(core, 'invoke').mockResolvedValue(null);
		vi.spyOn(
			ExportQueue as unknown as { ensureBackgroundWorkersStarted: () => Promise<void> },
			'ensureBackgroundWorkersStarted'
		).mockResolvedValue();
		const save = vi.spyOn(ExportService, 'saveProject').mockResolvedValue();
		const remove = vi.spyOn(ExportService, 'deleteProjectFile').mockResolvedValue();
		vi.spyOn(ExportService, 'addExport').mockRejectedValue('disk full');
		await expect(ExportQueue.enqueue(project, { finalFilePath: 'video.mp4' })).rejects.toBe(
			'disk full'
		);
		expect(save).toHaveBeenCalledWith(project);
		expect(remove).toHaveBeenCalledExactlyOnceWith(project.detail.id);
		expect(ipc).toHaveBeenLastCalledWith('release_export_media', {
			exportId: String(project.detail.id)
		});
	});

	it('advances in insertion order after a failed launch, ignoring late progress', async () => {
		const prior = globalState.exportations;
		const first = new Exportation(
			61,
			'a.mp4',
			'a.mp4',
			{ width: 10, height: 10 },
			0,
			10,
			'',
			ExportState.WaitingForRecord,
			30
		);
		const second = new Exportation(
			62,
			'b.mp4',
			'b.mp4',
			{ width: 10, height: 10 },
			0,
			10,
			'',
			ExportState.WaitingForRecord,
			30
		);
		try {
			globalState.exportations = [second, first];
			vi.spyOn(ExportService, 'currentlyExportingProjects').mockImplementation(() =>
				globalState.exportations.filter((item) => item.isOnGoing())
			);
			const cleanup = vi.spyOn(ExportService, 'cleanup').mockResolvedValue();
			vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
			const queue = ExportQueue as unknown as {
				startExport: (id: string) => Promise<void>;
				processExportQueue: () => Promise<void>;
			};
			const open = vi
				.spyOn(queue, 'startExport')
				.mockRejectedValueOnce('denied')
				.mockResolvedValue();
			await queue.processExportQueue();
			expect(first.currentState).toBe(ExportState.Error);
			expect(cleanup).toHaveBeenCalledExactlyOnceWith(61);
			applyExportProgress({
				exportId: 61,
				currentState: ExportState.CreatingVideo,
				progress: 80,
				currentTime: 8
			});
			expect(first.currentState).toBe(ExportState.Error);
			await queue.processExportQueue();
			expect(open.mock.calls).toEqual([['61'], ['62']]);
		} finally {
			globalState.exportations = prior;
		}
	});

	it('does not start an export canceled during the initialization write', async () => {
		const prior = globalState.exportations;
		const job = new Exportation(
			63,
			'a.mp4',
			'a.mp4',
			{ width: 10, height: 10 },
			0,
			10,
			'',
			ExportState.WaitingForRecord,
			30
		);
		try {
			globalState.exportations = [job];
			vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue([job]);
			const cleanup = vi.spyOn(ExportService, 'cleanup').mockResolvedValue();
			vi.spyOn(core, 'invoke').mockResolvedValue(false);
			vi.spyOn(ExportService, 'saveExports').mockImplementationOnce(() => ExportQueue.cancel(job));
			const queue = ExportQueue as unknown as {
				startExport: (id: string) => Promise<void>;
				processExportQueue: () => Promise<void>;
			};
			const open = vi.spyOn(queue, 'startExport').mockResolvedValue();
			await queue.processExportQueue();
			expect(job.currentState).toBe(ExportState.Canceled);
			expect(cleanup).toHaveBeenCalledExactlyOnceWith(63);
			expect(open).not.toHaveBeenCalled();
		} finally {
			globalState.exportations = prior;
		}
	});

	it('keeps the iOS media reservation until the cancelled recorder exits', async () => {
		const prior = globalState.exportations;
		const job = new Exportation(
			64,
			'a.mp4',
			'a.mp4',
			{ width: 10, height: 10 },
			0,
			10,
			'',
			ExportState.WaitingForRecord,
			30
		);
		try {
			globalState.exportations = [job];
			vi.spyOn(capabilities, 'isIOS', 'get').mockReturnValue(true);
			vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue([job]);
			vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
			vi.spyOn(job, 'trackAnalyticsTerminal').mockReturnValue(true);
			const cleanup = vi.spyOn(ExportService, 'cleanup').mockResolvedValue();
			const loading = Promise.withResolvers<Project>();
			const load = vi.spyOn(ExportService, 'loadProject').mockReturnValue(loading.promise);
			const processing = ExportQueue.processExportQueue();
			try {
				await vi.waitFor(() => expect(load).toHaveBeenCalledWith(64));
				await ExportQueue.cancel(job);
				expect(job.currentState).toBe(ExportState.Canceled);
				expect(cleanup).not.toHaveBeenCalled();
			} finally {
				loading.reject(new Error('EXPORT_CANCELLED'));
				await processing;
			}
			expect(cleanup).toHaveBeenCalledExactlyOnceWith(64);
		} finally {
			globalState.exportations = prior;
		}
	});

	it('keeps the iOS recorder in charge while its final rename is pending', async () => {
		const job = new Exportation(
			65,
			'a.mp4',
			'a.mp4',
			{ width: 10, height: 10 },
			0,
			10,
			'',
			ExportState.CreatingVideo,
			30
		);
		vi.spyOn(capabilities, 'isIOS', 'get').mockReturnValue(true);
		const cleanup = vi.spyOn(ExportService, 'cleanup').mockResolvedValue();
		job.publishing = true;
		await ExportQueue.cancel(job);
		expect(job.currentState).toBe(ExportState.CreatingVideo);
		expect(cleanup).not.toHaveBeenCalled();
		expect(job.toJSON()).not.toHaveProperty('publishing');
	});

	it('reserves only visible composition sources, once per file', () => {
		const track = new AssetTrack(TrackType.Video);
		track.clips = [new AssetClip(0, 100, 1), new AssetClip(101, 200, 1)];
		const project = new Project(
			new ProjectDetail('Sources', ''),
			new ProjectContent(new Timeline([track]))
		);
		project.content.assets = [
			{ id: 1, filePath: 'input.mp4', type: AssetType.Video },
			{ id: 2, filePath: 'unused.mp4', type: AssetType.Video }
		] as typeof project.content.assets;
		expect(mediaPaths(project)).toEqual(['input.mp4']);
		track.hidden = true;
		expect(mediaPaths(project)).toEqual([]);
	});

	it('reserves the banner only when it can be displayed, including keyframes', () => {
		const decorations = new CustomTextTrack();
		const project = new Project(
			new ProjectDetail('Banner', ''),
			new ProjectContent(new Timeline([decorations]))
		);
		const show = new Style({ id: 'show-ayah-container', value: false });
		const always = new Style({ id: 'always-show', value: true });
		const ranges = new Style({ id: 'ayah-container-time-ranges', value: [] });
		const image = new Style({ id: 'ayah-container-image', value: 'banner.png' });
		image.keyframes = [{ time: 100, value: 'second.png' }];
		project.content.videoStyle.styles.push(
			new StylesData('global', [
				new Category({ id: 'video', styles: [show, image, always, ranges] })
			])
		);
		expect(mediaPaths(project)).toEqual([]);
		show.keyframes = [{ time: 100, value: true }];
		expect(mediaPaths(project)).toEqual(['banner.png', 'second.png']);
		always.value = false;
		expect(mediaPaths(project)).toEqual([]);
		ranges.value = [{ startTime: 50, endTime: 150 }];
		expect(mediaPaths(project)).toEqual(['banner.png', 'second.png']);
		decorations.hidden = true;
		expect(mediaPaths(project)).toEqual([]);
		always.keyframes = [{ time: 150, value: true }];
		expect(mediaPaths(project)).toEqual(['banner.png', 'second.png']);
		project.content.layerFlags['ayah-container'] = { hidden: true, locked: false };
		expect(mediaPaths(project)).toEqual([]);
	});

	it('keeps foreground and audio reservations when exporting with transparency', () => {
		const background = new AssetTrack(TrackType.Video);
		background.clips = [new AssetClip(0, 1000, 1)];
		const foreground = new AssetTrack(TrackType.Video);
		foreground.clips = [new AssetClip(0, 1000, 2)];
		const audio = new AssetTrack(TrackType.Audio);
		audio.clips = [new AssetClip(0, 1000, 3)];
		const project = new Project(
			new ProjectDetail('Sources', ''),
			new ProjectContent(new Timeline([background, foreground, audio]))
		);
		project.content.assets = [
			{ id: 1, filePath: 'background.mp4', type: AssetType.Video },
			{ id: 2, filePath: 'foreground.mp4', type: AssetType.Video },
			{ id: 3, filePath: 'audio.mp3', type: AssetType.Audio }
		] as typeof project.content.assets;
		project.content.overlayLayerOrder = [
			'track:' + background.id,
			'overlay',
			'track:' + foreground.id
		];
		expect(mediaPaths(project)).toEqual(['background.mp4', 'foreground.mp4', 'audio.mp3']);
		project.projectEditorState.export.exportWithoutBackground = true;
		expect(mediaPaths(project)).toEqual(['foreground.mp4', 'audio.mp3']);
	});

	it('composes visible video tracks from the background up', () => {
		const first = new AssetTrack(TrackType.Video);
		const plan = new AssetClip(0, 1000, 2);
		plan.adjustments = { chroma: true, color: '#00ff00', opacity: 70, blur: 12, saturation: -50 };
		plan.curves.exposure = [
			{ time: 0, value: -1 },
			{ time: 500, value: 1 }
		];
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
		expect(nativeMedia(project).videos[1].appearance.settings).toMatchObject({
			chroma: true,
			color: [0, 1, 0],
			tolerance: 28,
			softness: 12,
			spill: 60,
			blur: 12,
			saturation: -50,
			exposure: plan.curves.exposure,
			opacity: 70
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
			{ path: 'music.mp3', start: 0.25, appearance: { volume: 30 }, offset: 0.15 },
			{ path: 'voice.mp3', start: 0.5 }
		]);
		music.hidden = true;
		expect(nativeMedia(project).audios.map((sound) => sound.path)).toEqual(['voice.mp3']);
	});

	it('loads visualizer peaks once per source and keeps them when preview audio is muted', async () => {
		const track = new AssetTrack(TrackType.Audio);
		track.clips = [new AssetClip(0, 1000, 1), new AssetClip(1000, 2000, 1)];
		const project = new Project(
			new ProjectDetail('Wave', ''),
			new ProjectContent(new Timeline([track]))
		);
		project.content.assets = [
			{ id: 1, filePath: 'voice.mp3', type: AssetType.Audio }
		] as typeof project.content.assets;
		project.content.videoStyle.styles.push(
			new StylesData('global', loadStyleCategoryDefinitions('global'))
		);
		const peaks = vi.spyOn(WaveformService, 'getPeaks').mockResolvedValue([0, 0.5, 1]);
		await resolveVisualizer(nativeMedia(project));
		expect(peaks).not.toHaveBeenCalled();
		project.content.videoStyle
			.getStylesOfTarget('global')
			.setStyle('audio-visualizer-enable', true);
		const media = nativeMedia(project);
		media.audios = [];
		await resolveVisualizer(media);
		expect(peaks).toHaveBeenCalledTimes(1);
		expect(media.visualizer?.clips).toHaveLength(2);
		expect(media.visualizer?.peaks['voice.mp3']).toBe('AID/');
		track.hidden = true;
		expect(nativeMedia(project).visualizer?.clips).toHaveLength(0);
	});

	it('keeps animated media framing independent across tracks and a crossfade', () => {
		const background = new AssetClip(0, 1000, 1);
		const outgoing = new AssetClip(200, 800, 2);
		const incoming = new AssetClip(800, 1250, 3);
		incoming.sourceStartTime = 500;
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
			type: AssetType.Video,
			metadata: {},
			duration: new Duration(2_000)
		})) as typeof project.content.assets;
		top.transitions = [
			{
				outgoingId: outgoing.id,
				incomingId: incoming.id,
				effect: 'cross-dissolve',
				duration: 400,
				alignment: 'center',
				curve: [1 / 3, 2 / 3],
				settings: {}
			}
		];
		background.adjustments.zoomX = 150;
		outgoing.adjustments = { rotation: 90, fill: true, left: 5, opacity: 70, flipX: true };
		setClipValue(outgoing, 'zoomX', 0, 225, 'toggle');
		setClipValue(outgoing, 'zoomX', 300, 250);
		incoming.adjustments = { x: -50, fadeIn: 200, fadeOut: 100 };
		setClipValue(incoming, 'y', 50, 50, 'toggle');
		const { videos, transitions } = nativeMedia(project, 29.97);
		expect(transitions).toMatchObject([
			{ outgoingId: outgoing.id, incomingId: incoming.id, startMs: 600, endMs: 1_000 }
		]);
		expect(videos.map(({ track, start }) => [track, start])).toEqual([
			[0, 0],
			[1, 0.2],
			[1, 0.8]
		]);
		expect(videos.map((v) => v.appearance)).toMatchObject([
			{ settings: { zoomX: 150, zoomY: 100 } },
			{
				settings: {
					rotation: 90,
					fill: true,
					left: 5,
					opacity: 70,
					flipX: true,
					zoomX: [
						{ time: 0, value: 225 },
						{ time: 300, value: 250 }
					]
				}
			},
			{ fadeIn: 200, fadeOut: 100, settings: { x: -50, y: [{ time: 50, value: 50 }] } }
		]);
		expect(clipValue(outgoing, 'zoomX', 150)).toBe(237.5);
		expect(clipValue(outgoing, 'zoomX', 500)).toBe(250);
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
			vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue(
				[ExportState.Canceled, ExportState.Error, ExportState.Exported].includes(currentState)
					? []
					: globalState.exportations
			);
			expect(Reflect.get(ExportQueue, 'hasActiveVideoExport')()).toBe(busy);
		} finally {
			globalState.exportations = prior;
		}
	});

	it('pauses only the newer video in FIFO mode and preserves manual pauses', async () => {
		const previous = globalState.settings;
		const settings = new Settings();
		globalState.settings = settings;
		const jobs = [4, 3, 2, 1].map(
			(exportId) =>
				({
					exportId,
					exportKind: ExportKind.Video,
					currentState: ExportState.WaitingForRecord
				}) as Exportation
		);
		const queue = ExportQueue as unknown as {
			startExport: (id: string) => Promise<void>;
			processExportQueue: () => Promise<void>;
		};
		const open = vi.spyOn(queue, 'startExport').mockResolvedValue();
		vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
		vi.spyOn(ExportService, 'currentlyExportingProjects').mockImplementation(() =>
			jobs.filter((job) => job.currentState !== ExportState.Exported)
		);
		try {
			await queue.processExportQueue();
			await queue.processExportQueue();
			await queue.processExportQueue();
			expect(open.mock.calls).toEqual([['1'], ['2']]);
			const pause = vi.spyOn(core, 'invoke').mockResolvedValue(true);
			settings.exportSettings.parallelVideoExports = false;
			await queue.processExportQueue();
			expect(pause).toHaveBeenLastCalledWith('set_export_paused', { exportId: '2', paused: true });
			jobs[3].currentState = ExportState.Exported;
			await queue.processExportQueue();
			expect(pause).toHaveBeenLastCalledWith('set_export_paused', { exportId: '2', paused: false });
			expect(open).toHaveBeenCalledTimes(2);
			jobs[2].currentState = ExportState.Exported;
			await queue.processExportQueue();
			await queue.processExportQueue();
			expect(open.mock.calls).toEqual([['1'], ['2'], ['3']]);
			jobs[1].manualPause = true;
			await queue.processExportQueue();
			settings.exportSettings.parallelVideoExports = true;
			await queue.processExportQueue();
			expect(open).toHaveBeenLastCalledWith('4');
			expect(pause).toHaveBeenLastCalledWith('set_export_paused', { exportId: '3', paused: true });
			jobs[1].manualPause = false;
			await queue.processExportQueue();
			expect(pause).toHaveBeenLastCalledWith('set_export_paused', { exportId: '3', paused: false });
		} finally {
			globalState.settings = previous;
		}
	});

	it.each([false, true])(
		'pauses batch renders for individual videos and resumes in order (parallel %s)',
		async (parallel) => {
			const previous = globalState.settings;
			const settings = new Settings();
			settings.exportSettings.parallelVideoExports = parallel;
			globalState.settings = settings;
			const jobs = [5, 4, 3, 2, 1].map(
				(exportId) =>
					({
						exportId,
						exportKind: ExportKind.Video,
						batch: exportId <= 3 ? { runId: 'batch' } : undefined,
						currentState:
							exportId <= (parallel ? 2 : 1)
								? ExportState.CreatingVideo
								: ExportState.WaitingForRecord,
						percentageProgress: 42,
						pausedMs: 0
					}) as Exportation
			);
			const [second, first, pending, other, oldest] = jobs;
			const open = vi
				.spyOn(
					ExportQueue as unknown as { startExport: (id: string) => Promise<void> },
					'startExport'
				)
				.mockResolvedValue();
			const pause = vi.spyOn(core, 'invoke').mockResolvedValue(true);
			vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
			vi.spyOn(ExportService, 'currentlyExportingProjects').mockImplementation(() =>
				jobs.filter((job) => ![ExportState.Error, ExportState.Exported].includes(job.currentState))
			);
			try {
				await ExportQueue.processExportQueue();
				expect(open).toHaveBeenCalledExactlyOnceWith('4');
				expect(pause).toHaveBeenCalledWith('set_export_paused', { exportId: '1', paused: true });
				expect(oldest.percentageProgress).toBe(42);
				if (parallel) expect(other.pausedAt).toBeTypeOf('number');
				await ExportQueue.processExportQueue();
				expect(open).toHaveBeenCalledTimes(parallel ? 2 : 1);
				first.currentState = ExportState.Error;
				await ExportQueue.processExportQueue();
				expect(open.mock.calls).toEqual([['4'], ['5']]);
				expect(oldest.pausedAt).toBeTypeOf('number');
				expect(pending.currentState).toBe(ExportState.WaitingForRecord);
				second.currentState = ExportState.Exported;
				await ExportQueue.processExportQueue();
				expect(oldest.pausedAt).toBeNull();
				expect(oldest.percentageProgress).toBe(42);
				if (parallel) expect(other.pausedAt).toBeNull();
				expect(open).toHaveBeenCalledTimes(2);
			} finally {
				globalState.settings = previous;
			}
		}
	);

	it('waits for batch pause confirmation and keeps manual pauses after cancellation', async () => {
		const [single, batch, manual] = [3, 2, 1].map(
			(exportId) =>
				({
					exportId,
					exportKind: ExportKind.Video,
					currentState: exportId === 3 ? ExportState.WaitingForRecord : ExportState.CreatingVideo,
					batch: exportId === 3 ? undefined : { runId: 'batch' },
					manualPause: exportId === 1,
					pausedAt: exportId === 1 ? Date.now() : null,
					pausedMs: 0
				}) as Exportation
		);
		const jobs = [single, batch, manual];
		vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue(jobs);
		vi.spyOn(ExportService, 'saveExports').mockResolvedValue();
		const open = vi
			.spyOn(
				ExportQueue as unknown as { startExport: (id: string) => Promise<void> },
				'startExport'
			)
			.mockResolvedValue();
		const pause = vi.spyOn(core, 'invoke').mockResolvedValueOnce(false).mockResolvedValue(true);
		await ExportQueue.processExportQueue();
		expect(open).not.toHaveBeenCalled();
		await ExportQueue.processExportQueue();
		expect(open).toHaveBeenCalledExactlyOnceWith('3');
		jobs.shift();
		await ExportQueue.processExportQueue();
		expect(pause).toHaveBeenLastCalledWith('set_export_paused', { exportId: '2', paused: false });
		expect(batch.pausedAt).toBeNull();
		expect(manual.pausedAt).toBeTypeOf('number');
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
				ExportQueue as unknown as { startExport: (id: string) => Promise<void> },
				'startExport'
			)
			.mockResolvedValue();
		vi.spyOn(ExportService, 'saveExports').mockResolvedValue(undefined);
		try {
			globalState.exportations = [item];
			vi.spyOn(ExportService, 'currentlyExportingProjects').mockReturnValue(
				globalState.exportations
			);
			await Promise.all([
				Reflect.get(ExportQueue, 'processExportQueue')(),
				Reflect.get(ExportQueue, 'processExportQueue')()
			]);
			await Reflect.get(ExportQueue, 'processExportQueue')();
			expect(open).toHaveBeenCalledExactlyOnceWith('17');
			expect(globalState.exportations[0].currentState).toBe(ExportState.Initializing);
		} finally {
			globalState.exportations = prior;
		}
	});

	it.each([true, false])(
		'keeps offsets, clip gain, chroma settings and explicit timeline positions (still %s)',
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
			const assets = [
				{ id: 1, filePath: 'clip.mp4', type: AssetType.Video },
				{ id: 2, filePath: 'image.png', type: AssetType.Image }
			];
			globalState.currentProject = {
				content: {
					timeline: new Timeline([video, audio]),
					overlayLayerOrder: [],
					screenEffects: {},
					projectTranslation: { addedTranslationEditions: [] },
					assets,
					getAssetById: (id: number) => assets[id - 1]
				}
			} as unknown as Project;
			try {
				const project = globalState.currentProject;
				globalState.currentProject = null;
				(video.clips[0] as AssetClip).adjustments = { chroma: true, tolerance: 33, spill: 50 };
				const data = nativeMedia(project);
				expect(data).toMatchObject({ duration: 6, playbackDuration: 126, screen: [] });
				expect(data.audios[0]).toMatchObject({
					start: 1,
					end: 6,
					offset: 0.8,
					appearance: { volume: 170 }
				});
				expect(data.videos[0].appearance.settings?.chroma).toBe(true);
				expect(
					data.videos.every(
						(v) => v.appearance.settings?.trackId === video.id && v.appearance.settings.z === -1
					)
				).toBe(true);
				expect(data.videos[0].appearance.settings).toMatchObject({
					color: [0, 1, 0],
					tolerance: 33
				});
				if (still) expect(data.videos[0]).toMatchObject({ start: 0, end: 6, image: true });
				else expect(data.videos[1].start).toBe(3.001);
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

describe('Split video export', () => {
	it('groups verse fragments, preserves repetitions and keeps phrases only for subtitle files', () => {
		const a = new SubtitleClip(100, 200, 1, 7, 0, 1, 'a', [], true, false);
		const b = new SubtitleClip(200, 300, 1, 7, 2, 3, 'b', [], false, true);
		const repeat = new SubtitleClip(400, 500, 1, 7, 0, 3, 'ab', [], true, true);
		const clips = [b, a, repeat, new PredefinedSubtitleClip(500, 600, 'Amin')];
		const selection = [
			{ startTime: 150, endTime: 440 },
			{ startTime: 400, endTime: 550 }
		];
		expect(splitVideoRanges(clips, selection, 'verse')).toEqual([
			{ startTime: 150, endTime: 300 },
			{ startTime: 400, endTime: 500 }
		]);
		expect(splitVideoRanges(clips, selection, 'subtitle')).toEqual([
			{ startTime: 150, endTime: 200 },
			{ startTime: 200, endTime: 300 },
			{ startTime: 400, endTime: 500 },
			{ startTime: 500, endTime: 550 }
		]);
		expect(selection[0].endTime).toBe(440);
	});

	it('limits speech clips to selected excerpts without exporting gaps or empty clips', () => {
		const clips = [
			new SpeechClip(0, 80, 'one'),
			new SpeechClip(90, 90, 'two'),
			new SpeechClip(110, 150, 'three')
		];
		const selection = [
			{ startTime: 10, endTime: 50 },
			{ startTime: 80, endTime: 130 }
		];
		expect(splitVideoRanges(clips, selection, 'subtitle')).toEqual([
			{ startTime: 10, endTime: 50 },
			{ startTime: 110, endTime: 130 }
		]);
		expect(splitVideoRanges(clips, [], 'subtitle')).toEqual([]);
	});

	it('numbers custom names without overwriting files or changing the source selection', async () => {
		initializeClassRegistry();
		const track = new SubtitleTrack();
		track.clips.push(new SubtitleClip(0, 2000, 1, 1, 0, 1, 'a', [], true, true));
		const source = new Project(
			new ProjectDetail('A', ''),
			new ProjectContent(new Timeline([track]))
		);
		const state = source.projectEditorState.export;
		state.customFileName = 'Test.mp4';
		state.videoEndTime = 2000;
		vi.spyOn(ExportService, 'getExportFolder').mockResolvedValue('test');
		vi.spyOn(path, 'join').mockImplementation(async (...parts) => parts.join('/'));
		vi.spyOn(fs, 'exists').mockImplementation(async (file) => file === 'test/Test-001.mp4');
		const enqueue = vi.spyOn(ExportQueue, 'enqueue').mockResolvedValue();
		await Exporter.queueVideoRanges(
			source,
			[
				{ startTime: 0, endTime: 750 },
				{ startTime: 800, endTime: 1900 }
			],
			true
		);
		expect(
			enqueue.mock.calls.map(([p, opts]) => [
				p.projectEditorState.export.videoStartTime,
				p.projectEditorState.export.videoEndTime,
				opts.finalFilePath
			])
		).toEqual([
			[0, 750, 'test/Test-001-1.mp4'],
			[800, 1900, 'test/Test-002.mp4']
		]);
		expect(state.videoEndTime).toBe(2000);
	});
});

describe('Project video export range', () => {
	it('keeps extra time after the last clip but rejects invalid selections', () => {
		expect(resolveProjectVideoExportRange(0, 448_140, 438_140)).toEqual([0, 448_140]);
		expect(resolveProjectVideoExportRange(500, 490_000, 438_140)).toEqual([500, 490_000]);
		for (const [start, end] of [
			[-1, 100],
			[100, 100],
			[100, 50],
			[0, Infinity],
			[1000, 2000]
		]) {
			expect(() => resolveProjectVideoExportRange(start, end, 1000)).toThrow(
				'INVALID_EXPORT_DURATION'
			);
		}
	});

	it('keeps a project-specific range lasting at least one second', () => {
		expect(resolveProjectVideoExportRange(1_250, 5_250, 10_000)).toEqual([1_250, 5_250]);
	});

	it('preserves short ranges and defaults only an unset range to the full duration', () => {
		expect(resolveProjectVideoExportRange(500, 1_400, 10_000)).toEqual([500, 1400]);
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

	it('does nothing when the option is disabled', async () => {
		const disabled = createRandomBackgroundProjectFixture({ addRandomBackground: false });
		const disabledReader = vi.fn(async () => []);
		await prepareRandomBackgroundProject(disabled.project, 'pool', {
			readDirectory: disabledReader
		});
		expect(disabled.videoTrack.clips).toHaveLength(0);
		expect(disabledReader).not.toHaveBeenCalled();
	});

	it.each([AssetType.Video, AssetType.Image])(
		'replaces every visible video only in the export copy using %s',
		async (type) => {
			const { project, videoTrack, addAssetHeadless } = createRandomBackgroundProjectFixture({
				videoClips: [new AssetClip(0, 9000, 4)]
			});
			const timeline = project.content.timeline;
			const second = new AssetTrack(TrackType.Video);
			second.clips = [new AssetClip(0, 2000, 5)];
			timeline.addTrack(second);
			const audio = timeline.tracks.filter((t) => t.type === TrackType.Audio).map((t) => t.id);
			project.content.overlayLayerOrder = ['overlay', 'arabic', 'track:' + second.id];
			addAssetHeadless.mockReturnValue({
				id: 42,
				type,
				exists: true,
				checkExistence: vi.fn(),
				ensureDurationLoaded: vi.fn(),
				hasDurationLoadError: () => false
			});
			await prepareRandomBackgroundProject(project, 'pool', {
				readDirectory: async () => [
					{
						name: type === AssetType.Video ? 'clip.mp4' : 'image.png',
						isFile: true,
						isDirectory: false
					}
				],
				joinPath: async (_, name) => name
			});
			const visible = timeline.tracks.filter((t) => t.type === TrackType.Video && !t.hidden);
			expect(visible).toHaveLength(1);
			expect(visible[0].clips[0]).toMatchObject({
				assetId: 42,
				loopToClipEnd: type === AssetType.Video
			});
			expect(project.content.overlayLayerOrder[0]).toBe('track:' + visible[0].id);
			expect(videoTrack.clips[0]).toMatchObject({ assetId: 4 });
			expect(timeline.getLongestTrackDuration().ms).toBe(9000);
			expect(timeline.tracks.filter((t) => t.type === TrackType.Audio).map((t) => t.id)).toEqual(
				audio
			);
		}
	);

	it('projects just the chosen loop, keeping the source, audio and original video duration', async () => {
		initializeClassRegistry();
		const top = new AssetTrack(TrackType.Video);
		const base = new AssetTrack(TrackType.Video);
		const sound = new AssetTrack(TrackType.Audio);
		top.clips = [new AssetClip(0, 9000, 1)];
		base.clips = [new AssetClip(0, 4000, 2)];
		sound.clips = [new AssetClip(0, 5000, 3)];
		const source = new Project(
			new ProjectDetail('Pool', ''),
			new ProjectContent(new Timeline([top, base, sound, new SubtitleTrack()]))
		);
		source.content.videoStyle.styles.push(new StylesData('global'));
		source.projectEditorState.export.addRandomBackground = true;
		const copy = source.clone();
		const replacement = {
			id: 4,
			filePath: 'loop.mp4',
			type: AssetType.Video,
			exists: true,
			checkExistence: vi.fn(),
			ensureDurationLoaded: vi.fn(),
			hasDurationLoadError: () => false
		};
		copy.content.assets = [
			{ id: 1, filePath: 'top.mp4', type: AssetType.Video },
			{ id: 2, filePath: 'base.mp4', type: AssetType.Video },
			{ id: 3, filePath: 'voice.mp3', type: AssetType.Audio },
			replacement
		] as unknown as typeof copy.content.assets;
		vi.spyOn(copy.content, 'addAssetHeadless').mockReturnValue(copy.content.assets[3]);
		await prepareRandomBackgroundProject(copy, 'pool', {
			readDirectory: async () => [{ name: 'loop.mp4', isFile: true, isDirectory: false }],
			joinPath: async () => 'loop.mp4'
		});
		const media = nativeMedia(copy);
		expect(media.videos).toHaveLength(1);
		expect(media.videos[0]).toMatchObject({ path: 'loop.mp4', repeat: true, start: 0, end: 9 });
		expect(media.audios.map((a) => a.path)).toEqual(['voice.mp3']);
		expect(
			source.content.timeline.tracks.filter((t) => t.type === TrackType.Video && !t.hidden)
		).toHaveLength(2);
	});

	it('keeps the montage exportable when a saved random background has no configured folder', async () => {
		const { project, videoTrack } = createRandomBackgroundProjectFixture({
			videoClips: [new AssetClip(0, 100, 4)]
		});
		const readDirectory = vi.fn(async () => []);
		expect(await prepareRandomBackgroundProject(project, '  ', { readDirectory })).toBe(true);
		expect(readDirectory).not.toHaveBeenCalled();
		expect(project.projectEditorState.export.addRandomBackground).toBe(false);
		expect(videoTrack.clips[0]).toMatchObject({ assetId: 4 });
	});

	it('preserves existing video when the replacement file is unavailable', async () => {
		const { project, videoTrack } = createRandomBackgroundProjectFixture({
			videoClips: [new AssetClip(0, 100, 4)]
		});
		await prepareRandomBackgroundProject(project, 'pool', { readDirectory: async () => [] });
		expect(videoTrack.hidden).toBe(false);
		expect(videoTrack.clips[0]).toMatchObject({ assetId: 4 });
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
			loopToClipEnd: false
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
			loopToClipEnd: true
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
	it('persists independent clip parameters and rejects invalid curves', () => {
		initializeClassRegistry();
		const audio = new AssetTrack(TrackType.Audio);
		const video = new AssetTrack(TrackType.Video);
		const voice = new AssetClip(0, 2000, 1);
		voice.sourceStartTime = 7.75;
		const still = new AssetClip(100.25, 1970.75, 2);
		still.animateImageZoom = true;
		still.imageZoomEnd = 1.75;
		voice.adjustments = { balance: 30, fadeOut: 200 };
		setClipValue(voice, 'volumePercent', 0, 0, 'toggle');
		setClipValue(voice, 'volumePercent', 400, 140);
		still.adjustments = {
			zoomX: 125.5,
			flipY: true,
			chroma: true,
			color: '#123456',
			bottom: 10,
			fadeIn: 350
		};
		audio.clips = [voice];
		video.clips = [still];
		const project = new Project(
			new ProjectDetail('Inspector', ''),
			new ProjectContent(new Timeline([audio, video, new SubtitleTrack(), new CustomTextTrack()]))
		);
		project.content.assets = [
			{ id: 1, filePath: 'voice.mp3', mediaReloadToken: 0, type: AssetType.Audio },
			{ id: 2, filePath: 'still.png', mediaReloadToken: 0, type: AssetType.Image }
		] as typeof project.content.assets;
		project.content.videoStyle.styles.push(new StylesData('global'));
		const file = JSON.parse(JSON.stringify(encodeProject(project)));
		const restored = decodeProject(file);
		expect(nativeMedia(restored)).toEqual(nativeMedia(project));
		const media = nativeMedia(restored);
		expect(media.videos[0]).toMatchObject({
			path: 'still.png',
			start: 0.10025,
			end: 1.97075,
			appearance: { settings: { zoom: 1.75 } }
		});
		expect(media.audios[0].offset).toBeCloseTo(0.00775, 6);
		expect(media.audios[0].appearance).toMatchObject({
			balance: 30,
			volume: [
				{ time: 0, value: 0 },
				{ time: 400, value: 140 }
			],
			fadeOut: 200
		});
		file.content.timeline.tracks.find(
			(t: { type: string }) => t.type === 'Audio'
		).clips[0].curves.volumePercent[1].time = 0;
		expect(() => decodeProject(file)).toThrow('Invalid clip parameters');
	});
});

describe('Subtitle JSON export', () => {
	it('keeps Quran words and translations at their locations after a missing timing', () => {
		const wbw = ['Allah', 'Lord', 'worlds'];
		const clip = new SubtitleClip(1000, 4000, 1, 2, 1, 3, 'لله رب العالمين', wbw, false, true);
		clip.alignmentMetadata = {
			source: 'import',
			segment: 1,
			refFrom: '1:2:2',
			refTo: '1:2:4',
			matchedText: clip.text,
			timeFrom: 1,
			timeTo: 4,
			words: [
				{ location: '1:2:2', word: 'لِلَّهِ', start: 0, end: 1 },
				{ location: '1:2:4', start: 2, end: 3 }
			]
		};
		const track = new SubtitleTrack();
		track.clips = [clip];
		const project = new Project(
			new ProjectDetail('JSON', ''),
			new ProjectContent(new Timeline([track]))
		);

		const [segment] = JSON.parse(generateSubtitlesJson(project).content).segments;
		expect(segment.wordCount).toBe(3);
		expect(segment.words).toMatchObject([
			{ location: '1:2:2', word: 'لِلَّهِ', translation: 'Allah', startTimeMs: 1000 },
			{ location: '1:2:4', word: 'العالمين', translation: 'worlds', startTimeMs: 3000 }
		]);
	});

	it('generates the same project-scoped JSON payload used by individual exports', () => {
		const clip = new SubtitleClip(250, 1250, 1, 2, 0, 1, 'verse', [], true, true);
		const project = {
			detail: { id: 42, name: 'Al-Fatiha', reciter: 'Reciter' },
			content: { timeline: { getSubtitleTrack: () => ({ clips: [clip] }) } }
		} as unknown as Project;

		const generated = generateSubtitlesJson(project);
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

it.each([false, true])(
	'omits skipped chapters and subtracts overlapping cuts once (recitation only %s)',
	async (recitation) => {
		const track = new SubtitleTrack();
		track.clips = [1, 2, 3].map(
			(v) => new SubtitleClip((v - 1) * 10000, v * 10000, 1, v, 0, 0, 'test', [], true, true, {})
		);
		const project = new Project(
			new ProjectDetail('Chapters', ''),
			new ProjectContent(new Timeline([track]))
		);
		const state = project.projectEditorState.export;
		state.videoStartTime = 1000;
		state.videoEndTime = 30000;
		state.skipRanges = [
			{ startTime: 8000, endTime: 16000 },
			{ startTime: 13000, endTime: 22000 }
		];
		vi.spyOn(globalThis, 'fetch').mockResolvedValue({
			ok: true,
			json: async () => ({})
		} as Response);
		vi.spyOn(Quran, 'getVerse').mockResolvedValue(undefined);
		const result = await generateYouTubeChapters(
			project,
			'Each Verse',
			recitation,
			'<timestamp> V<verse-number>'
		);
		expect(result.chapterCount).toBe(2);
		expect(result.content).toContain('0:00 V1');
		expect(result.content).not.toContain('V2');
		expect(result.content).toContain('0:07 V3');
		const intro = await generateYouTubeChapters(
			project,
			'Each Verse',
			recitation,
			'<timestamp> V<verse-number>',
			true
		);
		expect(intro.content).toContain('0:00 V1\n0:10 V3');
	}
);

it('keeps a previous JSON export intact when the same name is reused', async () => {
	const existing = '/exports/discours.json';
	vi.spyOn(path, 'join').mockImplementation(async (...parts) => parts.join('/'));
	vi.spyOn(fs, 'exists').mockImplementation(async (file) => file === existing);
	vi.spyOn(ExportService, 'constrainFilePathLength').mockImplementation(async (file) => file);
	const writes: string[] = [];
	vi.spyOn(core, 'invoke').mockImplementation(async (cmd, args) => {
		if (cmd === 'save_export_file') {
			expect(args).toMatchObject({ overwrite: false, content: '{}' });
			writes.push((args as { location: string }).location);
			if (writes.length === 1) throw 'EXPORT_EXISTS';
		}
		return undefined as never;
	});
	await ExportFileService.saveTextFileToFolder(
		'discours.json',
		'{}',
		'/exports',
		'Subtitle JSON',
		false
	);
	expect(writes).toEqual(['/exports/discours-1.json', '/exports/discours-2.json']);
});

it('checks chapter order, first timestamp, spacing and final duration without editing titles', async () => {
	const { chapterWarning } = await import('$lib/services/export/youtubeChapters');
	const valid = '0:00 A\n0:15 B\n0:25 C';
	expect(chapterWarning(valid, 35000)).toBe(false);
	for (const text of [
		valid.slice(7),
		valid.replace('0:00', '0:01'),
		valid.replace('0:15', '0:26'),
		valid.replace('0:15', '0:16')
	])
		expect(chapterWarning(text, 40000)).toBe(true);
	expect(chapterWarning(valid, 34999)).toBe(true);
});

it('preserves fractional fps and rejects invalid active settings before encoding', async () => {
	const { videoEncoding } = await import('$lib/services/export/videoEncoding');
	const { ExportState } = await import('$lib/classes/project/ProjectEditorState.svelte');
	const opts = new ExportState();
	opts.fps = 29.97;
	expect(videoEncoding(opts).invalid).toBeUndefined();
	for (const keyframes of [1.5, -1, 61, NaN]) {
		opts.keyframes = keyframes;
		expect(videoEncoding(opts).invalid).toBe('keyframes');
	}
	opts.exportWithoutBackground = true;
	expect(videoEncoding(opts).options.keyframes).toBe(0);
	expect(videoEncoding(opts).invalid).toBeUndefined();
});

it('reopens the time selection and sends both intervals and fractional fps to the renderer', async () => {
	initializeClassRegistry();
	const track = new SubtitleTrack();
	track.clips = [new SubtitleClip(0, 10000, 1, 1, 0, 0, 'A', [], true, true)];
	const project = new Project(
		new ProjectDetail('Range', ''),
		new ProjectContent(
			new Timeline([
				track,
				new AssetTrack(TrackType.Audio),
				new AssetTrack(TrackType.Video),
				new CustomTextTrack()
			])
		)
	);
	project.content.videoStyle.styles.push(
		new StylesData('arabic', []),
		new StylesData('global', [
			new Category({
				id: 'dimensions',
				styles: [new Style({ id: 'video-dimension', value: { width: 1920, height: 1080 } })]
			})
		])
	);
	Object.assign(project.projectEditorState.export, {
		rangeInitialized: true,
		videoStartTime: 2000,
		videoEndTime: 8000,
		skipRanges: [{ startTime: 4000, endTime: 5000 }],
		fps: 29.97,
		encoder: 'software',
		crf: 18,
		keyframes: 2,
		audioKbps: 128
	});
	const restored = decodeProject(encodeProject(project));
	const state = restored.projectEditorState.export;
	expect(state.rangeInitialized).toBe(true);
	const { prepareRender } = await import('$lib/services/export/prepareRender');
	const captions = await import('$lib/render/nativeCaptions');
	const resources = await import('$lib/services/translations/translationCatalog.svelte');
	const installPack = vi.spyOn(resources, 'installResource').mockResolvedValue(undefined);
	const gallery: ReturnType<typeof captions.nativeCaptions>[number] = {
		start: 4000,
		end: 5000,
		size: [1920, 1080],
		output: [1920, 1080],
		fps: 30000,
		fpsDenominator: 1001,
		rows: [
			{
				id: 'reciter-name:arabic',
				z: 0,
				styles: {},
				runs: [{ text: String.fromCharCode(0xe001), font: 'qc-elgharib' }]
			}
		]
	};
	const native = vi.spyOn(captions, 'nativeCaptions').mockReturnValue([gallery]);
	const { output, totalDuration } = await prepareRender(
		restored,
		{ ...state, exportKind: ExportKind.Video } as unknown as Exportation,
		'range.mp4'
	);
	expect(output).toMatchObject({
		fps: 30000,
		fpsDenominator: 1001,
		encoder: 'software',
		crf: 18,
		keyframes: 2,
		audioKbps: 128,
		ranges: [
			{ start: 2000, end: 4000 },
			{ start: 5000, end: 8000 }
		]
	});
	expect(totalDuration).toBe(5000);
	expect(installPack).not.toHaveBeenCalled();

	native.mockReturnValue([{ ...gallery, start: 5000, end: 6000 }]);
	await prepareRender(
		restored,
		{ ...state, exportKind: ExportKind.Video } as unknown as Exportation,
		'range.mp4'
	);
	expect(installPack).toHaveBeenCalledExactlyOnceWith('calligraphy');
});

it('limits multilingual preview generation to the page and keeps all cues for the file', async () => {
	initializeClassRegistry();
	const { generateSubtitles } = await import('$lib/services/export/subtitleContent');
	const track = new SubtitleTrack();
	const project = new Project(
		new ProjectDetail('Pages', ''),
		new ProjectContent(new Timeline([track]))
	);
	const options = new Settings().subtitleExportSettings;
	options.includedTarget = { fr: true, en: true, id: true };
	project.content.videoStyle.styles.push(new StylesData('arabic', []));
	for (const name of Object.keys(options.includedTarget)) {
		project.content.projectTranslation.addedTranslationEditions.push(
			new Edition(name, name, '', name, 'ltr', '', '', '', '')
		);
		project.content.videoStyle.styles.push(new StylesData(name, []));
	}
	track.clips = Array.from({ length: 101 }, (_, i) => {
		const clip = new SubtitleClip(i * 1000, i * 1000 + 1000, 1, 1, 0, 0, 'A', [], true, true);
		for (const name of Object.keys(options.includedTarget))
			clip.translations[name] = new VerseTranslation(name + i, 'reviewed');
		return clip;
	});
	const result = await generateSubtitles(project, options, { start: 50, size: 50 });
	const full = await generateSubtitles(project, options);
	expect(result.subtitles).toEqual(full.subtitles.slice(50, 100));
	expect(full.fileContent).toContain('id100');
	expect(track.clips).toHaveLength(101);
});

it.each(['SRT', 'VTT'] as const)(
	'keeps every translation inside its %s cue when another one is empty',
	async (format) => {
		initializeClassRegistry();
		const { generateSubtitles } = await import('$lib/services/export/subtitleContent');
		const track = new SubtitleTrack();
		const project = new Project(
			new ProjectDetail('Blank lines', ''),
			new ProjectContent(new Timeline([track]))
		);
		const options = new Settings().subtitleExportSettings;
		options.subtitleFormat = format;
		options.includedTarget = { fr: true, en: true, id: true };
		project.content.videoStyle.styles.push(new StylesData('arabic', []));
		for (const name of Object.keys(options.includedTarget)) {
			project.content.projectTranslation.addedTranslationEditions.push(
				new Edition(name, name, '', name, 'ltr', '', '', '', '')
			);
			project.content.videoStyle.styles.push(new StylesData(name, []));
		}
		const texts = [
			{ fr: 'fr0', en: '', id: 'id0' },
			{ fr: 'fr1', en: 'en1\n\nen1 bis', id: 'id1' }
		];
		track.clips = texts.map((translations, i) => {
			const clip = new SubtitleClip(i * 1000, i * 1000 + 1000, 1, 1, 0, 0, 'A', [], true, true);
			for (const [name, text] of Object.entries(translations))
				clip.translations[name] = new VerseTranslation(text, text ? 'reviewed' : 'to translate');
			return clip;
		});

		const { fileContent } = await generateSubtitles(project, options);

		// Une ligne vide termine un cue : chaque bloc doit donc contenir son propre horodatage.
		const cues = fileContent.replace(/^WEBVTT\n\n/, '').split('\n\n');
		expect(cues.map((cue) => cue.slice(cue.indexOf('-->')).split('\n').slice(1))).toEqual([
			['fr0', 'id0'],
			['fr1', 'en1', 'en1 bis', 'id1']
		]);
	}
);
