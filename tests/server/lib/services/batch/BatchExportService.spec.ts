import { describe, expect, it, vi } from 'vitest';
import * as fs from '@tauri-apps/plugin-fs';

vi.mock('@tauri-apps/api/path', () => ({
	join: vi.fn(async (...parts: string[]) => parts.join('/'))
}));
vi.mock('@tauri-apps/plugin-fs', { spy: true });

import {
	Batch,
	createDefaultBatchExportState,
	createDefaultBatchSegmentationState,
	createDefaultBatchStyleState,
	type BatchProjectItem
} from '$lib/classes/project/Batch';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { SubtitleClip, AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetType, TrackType } from '$lib/classes/enums';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import {
	BatchExportService,
	inspectBatchExportEligibility,
	sanitizeBatchExportFileName,
	type BatchExportEligibility
} from '$lib/services/batch/BatchExportService';
import * as subtitles from '$lib/services/export/subtitleContent';
import * as chapters from '$lib/services/export/youtubeChapters';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { AssetTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { Quran } from '$lib/classes/quran/Quran';
import ExportService from '$lib/services/export/ExportService';
import { BatchWorkspaceWorkflow } from '$lib/services/batch/BatchWorkspaceWorkflow.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';
import { globalState } from '$lib/runes/globalState.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';

vi.spyOn(Quran, 'getSurahsNames').mockReturnValue([{ id: 1, transliteration: 'Al-Fatiha' }]);

/**
 * Crée une ligne Batch exportable.
 * @param {number} order Ordre du projet.
 * @param {string} name Nom utilisé pour le fichier.
 * @returns {BatchProjectItem} Ligne initialisée.
 */
function createItem(order: number, name: string = 'Same'): BatchProjectItem {
	return {
		order,
		projectId: order,
		projectName: name,
		reciter: 'Reciter',
		source: { kind: 'url', value: `https://example.com/${order}` },
		media: {
			status: 'completed',
			progress: 100,
			error: null,
			resolvedAssetPath: `/audio/${order}.mp3`,
			mode: 'audio_only',
			assetId: order
		},
		segmentation: createDefaultBatchSegmentationState(),
		translations: {},
		style: createDefaultBatchStyleState(),
		export: createDefaultBatchExportState()
	};
}

/**
 * Crée un projet minimal portant des réglages vidéo sauvegardés.
 * @param {BatchProjectItem} item Ligne correspondante.
 * @returns {Project} Projet simulé.
 */
function createProject(item: BatchProjectItem): Project {
	const subtitleTrack = new SubtitleTrack();
	subtitleTrack.clips = [new SubtitleClip(0, 1000, 1, 1, 0, 0, 'verse', [], true, true)];
	const project = {
		detail: new ProjectDetail(item.projectName, item.reciter),
		content: {
			timeline: new Timeline([subtitleTrack])
		},
		projectEditorState: {
			export: {
				exportOnlyRecitation: false,
				recitationCutMarginMs: 25,
				recitationMinimumSilenceMs: 500,
				customFileName: '',
				videoStartTime: 0,
				videoEndTime: 0,
				exportWithoutBackground: false,
				transparentExportFormat: 'mov_prores_4444'
			}
		}
	} as unknown as Project;
	project.detail.id = item.projectId;
	(project as unknown as { clone: () => Project }).clone = vi.fn(
		() =>
			({
				...project,
				projectEditorState: {
					export: { ...project.projectEditorState.export }
				}
			}) as Project
	);
	return project;
}

describe('BatchExportService', () => {
	it('checks missing assets only on tracks included in the exported video', async () => {
		const previous = globalState.settings;
		const item = createItem(1, 'Transparent export');
		const background = new AssetTrack(TrackType.Video);
		background.clips = [new AssetClip(0, 1000, 1)];
		const audio = new AssetTrack(TrackType.Audio);
		audio.clips = [new AssetClip(0, 1000, 2)];
		const subtitles = new SubtitleTrack();
		subtitles.clips = [new SubtitleClip(0, 1000, 1, 1, 0, 0, 'verse', [], true, true)];
		const project = new Project(
			new ProjectDetail(item.projectName, item.reciter),
			new ProjectContent(new Timeline([background, audio, subtitles]))
		);
		project.content.assets = [
			{ id: 1, filePath: '/video/missing.mp4', type: AssetType.Video },
			{ id: 2, filePath: '/audio/available.mp3', type: AssetType.Audio }
		] as typeof project.content.assets;
		const load = vi.spyOn(ProjectService, 'load').mockResolvedValue(project);
		const exists = vi
			.spyOn(fs, 'exists')
			.mockImplementation(async (path) => path === '/audio/available.mp3');
		try {
			expect((await inspectBatchExportEligibility([item]))[0].reason).toBe('ASSET_MISSING');
			project.projectEditorState.export.exportWithoutBackground = true;
			expect((await inspectBatchExportEligibility([item]))[0].reason).toBeNull();
			project.projectEditorState.export.exportWithoutBackground = false;
			globalState.settings = new Settings();
			project.projectEditorState.export.addRandomBackground = true;
			globalState.settings.exportSettings.randomBackgroundFolder = ' ';
			expect((await inspectBatchExportEligibility([item]))[0].reason).toBe('ASSET_MISSING');
			globalState.settings.exportSettings.randomBackgroundFolder = '/pool';
			expect((await inspectBatchExportEligibility([item]))[0].reason).toBeNull();
			project.projectEditorState.export.addRandomBackground = false;
			background.hidden = true;
			expect((await inspectBatchExportEligibility([item]))[0].reason).toBeNull();
			exists.mockResolvedValue(false);
			expect((await inspectBatchExportEligibility([item]))[0].reason).toBe('ASSET_MISSING');
		} finally {
			globalState.settings = previous;
			load.mockRestore();
			exists.mockRestore();
		}
	});

	it('uses the full audio duration when the saved export range is uninitialized', async () => {
		const item = createItem(1, 'Uninitialized range');
		const first = new AssetTrack(TrackType.Audio);
		const audioTrack = new AssetTrack(TrackType.Audio);
		audioTrack.clips.push(new AssetClip(0, 5000, 1));
		const subtitleTrack = new SubtitleTrack();
		subtitleTrack.clips.push(new SubtitleClip(0, 1000, 1, 1, 0, 0, 'verse', [], true, true));
		const project = {
			content: {
				assets: [],
				timeline: new Timeline([first, audioTrack, subtitleTrack])
			},
			projectEditorState: {
				export: { fps: 30, videoStartTime: 0, videoEndTime: 0 }
			}
		} as unknown as Project;
		const load = vi.spyOn(ProjectService, 'load').mockResolvedValue(project);
		globalState.exportations = [];

		const [inspection] = await inspectBatchExportEligibility([item]);

		expect(inspection.reason).toBeNull();
		expect(project.projectEditorState.export.videoStartTime).toBe(0);
		expect(project.projectEditorState.export.videoEndTime).toBe(5000);
		first.clips.push(new AssetClip(0, 3000, 2));
		const [multitrack] = await inspectBatchExportEligibility([item]);
		expect(multitrack.reason).toBeNull();
		expect(multitrack.project).toBe(project);
		globalState.exportations = [
			{
				sourceProjectId: item.projectId,
				batch: { runId: 'variants' },
				isOnGoing: () => true
			} as (typeof globalState.exportations)[number]
		];
		try {
			expect((await inspectBatchExportEligibility([item], false, 'variants'))[0].reason).toBeNull();
			expect((await inspectBatchExportEligibility([item], false, 'other'))[0].reason).toBe(
				'EXPORT_ACTIVE'
			);
			expect((await inspectBatchExportEligibility([item]))[0].reason).toBe('EXPORT_ACTIVE');
		} finally {
			load.mockRestore();
			globalState.exportations = [];
		}
	});

	it.each([1, 2])('keeps order and unique paths with a limit of %i videos', async (limit) => {
		const previous = globalState.settings;
		globalState.settings = new Settings();
		globalState.settings.exportSettings.parallelVideoExports = limit === 2;
		try {
			const items = [createItem(2), createItem(1), createItem(3)];
			const inspection: BatchExportEligibility[] = items.map((item) => ({
				item,
				project: createProject(item),
				reason: null
			}));
			const queued: Array<{ id: number; path: string }> = [];
			let active = 0;
			let maximumActive = 0;
			const service = new BatchExportService({
				saveProject: async () => undefined,
				saveBatch: async () => undefined,
				pathExists: async (path) => path === '/out/Same.mp4',
				queueProject: async (project, outputPath) => {
					queued.push({ id: project.detail.id, path: outputPath });
					return project.detail.id;
				},
				waitForExport: async (exportId, report) => {
					active++;
					maximumActive = Math.max(maximumActive, active);
					report(55);
					await new Promise((resolve) => setTimeout(resolve, exportId === 1 ? 30 : 1));
					active--;
					if (exportId === 2) throw new Error('Encoding failed');
				}
			});

			const result = await service.run(new Batch('Batch', items), inspection, '/out');
			expect(maximumActive).toBe(limit);
			expect(queued.map((entry) => entry.id)).toEqual([1, 2, 3]);
			expect(queued.map((entry) => entry.path)).toEqual([
				'/out/Same (Reciter) - Al-Fatiha 1.mp4',
				'/out/Same (Reciter) - Al-Fatiha 1-1.mp4',
				'/out/Same (Reciter) - Al-Fatiha 1-2.mp4'
			]);
			expect(result).toMatchObject({ completed: 2, failed: 1 });
			expect(items.find((item) => item.projectId === 2)?.export.status).toBe('failed');
			expect(items.find((item) => item.projectId === 3)?.export.status).toBe('completed');
		} finally {
			globalState.settings = previous;
		}
	});

	it('persists both parallel exports after one transient manifest write failure', async () => {
		const previous = globalState.settings;
		globalState.settings = new Settings();
		globalState.settings.exportSettings.parallelVideoExports = true;
		try {
			const items = [createItem(1), createItem(2)];
			const inspection = items.map((item) => ({
				item,
				project: createProject(item),
				reason: null
			}));
			const secondStarted = Promise.withResolvers<void>();
			const failed = Promise.withResolvers<void>();
			let saved: string[] = [];
			const service = new BatchExportService({
				pathExists: async () => false,
				queueProject: async (project) => project.detail.id,
				waitForExport: async (id) => {
					if (id === 1) return secondStarted.promise;
					secondStarted.resolve();
					await failed.promise;
				},
				saveBatch: async () => {
					if (items[0].export.status === 'completed' && items[1].export.status === 'processing') {
						failed.resolve();
						throw new Error('manifest locked');
					}
					saved = items.map((item) => item.export.status);
				}
			});
			await expect(service.run(new Batch('Batch', items), inspection, '/out')).rejects.toThrow(
				'manifest locked'
			);
			expect(saved).toEqual(['completed', 'completed']);
		} finally {
			globalState.settings = previous;
		}
	});

	it('captures the default file name, codec and background folder before saving the batch', async () => {
		const previousSettings = globalState.settings;
		globalState.settings = new Settings();
		globalState.settings.defaultValuesSettings.exportFileNameFormat =
			'{project_name} - {surah} {verse_range}';
		globalState.settings.exportSettings.videoCodec = 'h265';
		globalState.settings.exportSettings.randomBackgroundFolder = '/source';
		const item = createItem(1, 'Project name');
		const project = createProject(item);
		const queued: string[] = [];
		const service = new BatchExportService({
			saveProject: async () => undefined,
			saveBatch: async () => {
				globalState.settings!.defaultValuesSettings.exportFileNameFormat = '{surah}';
				globalState.settings!.exportSettings.videoCodec = 'h264';
				globalState.settings!.exportSettings.randomBackgroundFolder = '/edited';
			},
			pathExists: async () => false,
			queueProject: async (_project, outputPath, options) => {
				expect(options?.preferences?.videoCodec).toBe('h265');
				expect(options?.randomBackgroundFolder).toBe('/source');
				queued.push(outputPath);
				return 1;
			},
			waitForExport: async () => undefined
		});

		try {
			await service.run(new Batch('Batch', [item]), [{ item, project, reason: null }], '/out');
		} finally {
			globalState.settings = previousSettings;
		}

		expect(queued).toEqual(['/out/Project name - Al-Fatiha Al-Fatiha 1.mp4']);
	});

	it('queues loadable non-ready projects only when explicitly enabled', async () => {
		const ready = createItem(1, 'Ready');
		const nonReady = createItem(2, 'Non-ready');
		const active = createItem(3, 'Active');
		const missing = createItem(4, 'Missing');
		const queued: number[] = [];
		const inspection: BatchExportEligibility[] = [
			{ item: ready, project: createProject(ready), reason: null },
			{ item: nonReady, project: createProject(nonReady), reason: 'SUBTITLES_MISSING' },
			{ item: active, project: createProject(active), reason: 'EXPORT_ACTIVE' },
			{ item: missing, project: null, reason: 'PROJECT_MISSING' }
		];
		const service = new BatchExportService({
			saveProject: async () => undefined,
			saveBatch: async () => undefined,
			pathExists: async () => false,
			queueProject: async (project) => {
				queued.push(project.detail.id);
				return project.detail.id;
			},
			waitForExport: async () => undefined
		});

		const result = await service.run(
			new Batch('Batch', [ready, nonReady, active, missing]),
			inspection,
			'/out',
			true
		);
		expect(queued).toEqual([1, 2]);
		expect(result).toMatchObject({ completed: 2, failed: 0, total: 2 });
		expect(nonReady.export.status).toBe('completed');
		expect(active.export.status).toBe('failed');
		expect(missing.export.status).toBe('failed');
	});

	it('forces default recitation-only settings on export copies without changing projects', async () => {
		const item = createItem(1, 'Recitation');
		const project = createProject(item);
		const queuedSettings: Array<Project['projectEditorState']['export']> = [];
		const service = new BatchExportService({
			saveProject: async () => undefined,
			saveBatch: async () => undefined,
			pathExists: async () => false,
			queueProject: async (queuedProject) => {
				queuedSettings.push(queuedProject.projectEditorState.export);
				return queuedProject.detail.id;
			},
			waitForExport: async () => undefined
		});

		await service.run(
			new Batch('Batch', [item]),
			[{ item, project, reason: null }],
			'/out',
			false,
			true
		);

		expect(queuedSettings[0]).toMatchObject({
			exportOnlyRecitation: true,
			recitationCutMarginMs: 350,
			recitationMinimumSilenceMs: 3000
		});
		expect(project.projectEditorState.export).toMatchObject({
			exportOnlyRecitation: false,
			recitationCutMarginMs: 25,
			recitationMinimumSilenceMs: 500
		});
	});

	it('exports one YouTube chapters file per project with the selected options', async () => {
		const items = [createItem(2, '002: Al/Baqara'), createItem(1, '001: Al/Fatiha')];
		const inspection = items.map((item) => ({
			item,
			project: createProject(item),
			reason: null
		}));
		inspection[0].project.content.timeline
			.getRecitationTrack()
			.clips.push(new SubtitleClip(1000, 2000, 2, 1, 0, 0, 'verse', [], true, true));
		const generated: Array<{
			id: number;
			choice: string;
			recitationOnly: boolean;
			format: string | null;
		}> = [];
		vi.spyOn(chapters, 'generateYouTubeChapters').mockImplementation(
			async (project, choice, recitationOnly, format) => {
				generated.push({
					id: project.detail.id,
					choice,
					recitationOnly: recitationOnly ?? false,
					format: format ?? null
				});
				return {
					content: `chapters-${project.detail.id}`,
					chapterCount: 1,
					durationMs: 0,
					exportStart: 0,
					exportEnd: 0
				};
			}
		);
		const saved: Array<{ fileName: string; content: string; tracked: boolean }> = [];
		const service = new BatchExportService({
			pathExists: async () => false,
			saveTextFile: async (fileName, content, _folder, _label, tracked) => {
				saved.push({ fileName, content, tracked });
				return `/out/${fileName}`;
			}
		});

		const result = await service.runYouTubeChapters(inspection, '/out', 'Each Verse', true);

		expect(generated).toEqual([
			{
				id: 1,
				choice: 'Each Verse',
				recitationOnly: true,
				format: '<timestamp> Verse <verse-number>'
			},
			{
				id: 2,
				choice: 'Each Verse',
				recitationOnly: true,
				format: '<timestamp> Surah <surah-number>, Verse <verse-number>'
			}
		]);
		expect(saved).toEqual([
			{
				fileName: 'qurancaption_chapters_001_ Al_Fatiha.txt',
				content: 'chapters-1',
				tracked: false
			},
			{
				fileName: 'qurancaption_chapters_002_ Al_Baqara.txt',
				content: 'chapters-2',
				tracked: false
			}
		]);
		expect(result).toMatchObject({ completed: 2, failed: 0, total: 2 });
	});

	it('charge le projet pour l’export JSON seulement après la sauvegarde précédente', async () => {
		const item = createItem(1, 'Fatiha');
		const batch = new Batch('Batch', [item]);
		const flow = new BatchWorkspaceWorkflow(batch);
		flow.begin('style', [1]);
		flow.begin('export', [1]);
		const project = new Project(
			new ProjectDetail(item.projectName, item.reciter),
			new ProjectContent(new Timeline([new SubtitleTrack()]))
		);
		project.detail.batchId = batch.id;
		const load = vi.spyOn(ProjectService, 'load').mockResolvedValue(project);
		const generate = vi
			.spyOn(subtitles, 'generateSubtitlesJson')
			.mockReturnValue({ content: '[]', segmentCount: 1 });
		const service = new BatchExportService({
			pathExists: async () => false,
			saveTextFile: async () => '/out/file.json'
		});
		try {
			const run = service.runSubtitlesJson(
				[{ item, project: null, reason: null, deferredBatchId: batch.id }],
				'/out'
			);
			await Promise.resolve();
			expect(load).not.toHaveBeenCalled();
			flow.release('style', 1);
			expect(await run).toMatchObject({ completed: 1, failed: 0 });
			expect(generate).toHaveBeenCalledWith(project);
		} finally {
			flow.finish('style');
			flow.finish('export');
			load.mockRestore();
			generate.mockRestore();
		}
	});

	it('exports one subtitles JSON file per project in Batch order', async () => {
		const items = [createItem(2, '002: Al/Baqara'), createItem(1, '001: Al/Fatiha')];
		const inspection = items.map((item) => ({
			item,
			project: createProject(item),
			reason: null
		}));
		const generated: number[] = [];
		vi.spyOn(subtitles, 'generateSubtitlesJson').mockImplementation((project) => {
			generated.push(project.detail.id);
			return { content: `subtitles-${project.detail.id}`, segmentCount: 1 };
		});
		const saved: Array<{ fileName: string; content: string; tracked: boolean }> = [];
		const service = new BatchExportService({
			pathExists: async () => false,
			saveTextFile: async (fileName, content, _folder, _label, tracked) => {
				saved.push({ fileName, content, tracked });
				return `/out/${fileName}`;
			}
		});

		const result = await service.runSubtitlesJson(inspection, '/out');

		expect(generated).toEqual([1, 2]);
		expect(saved).toEqual([
			{
				fileName: 'qurancaption_subtitles_data_001_ Al_Fatiha.json',
				content: 'subtitles-1',
				tracked: false
			},
			{
				fileName: 'qurancaption_subtitles_data_002_ Al_Baqara.json',
				content: 'subtitles-2',
				tracked: false
			}
		]);
		expect(result).toMatchObject({ completed: 2, failed: 0, total: 2 });
	});

	it('sanitizes forbidden filesystem characters without producing an empty name', () => {
		expect(sanitizeBatchExportFileName('  001: Al/Fatiha. ')).toBe('001_ Al_Fatiha');
		expect(sanitizeBatchExportFileName('...')).toBe('project');
		expect(sanitizeBatchExportFileName('CON')).toBe('_CON');
	});

	it('shortens long export paths while preserving the file extension', async () => {
		const filePath = await ExportService.constrainFilePathLength(`/out/${'P'.repeat(200)}.json`);
		const unicodeFilePath = await ExportService.constrainFilePathLength(
			`/out/${'مشروع'.repeat(30)}.json`
		);

		expect(filePath.length).toBeLessThanOrEqual(220 - 48);
		expect(filePath).toMatch(/^\/out\/….*\.json$/);
		expect(new TextEncoder().encode(unicodeFilePath.split('/').at(-1)!).length).toBeLessThanOrEqual(
			255 - 48
		);
		expect(unicodeFilePath).toMatch(/\.json$/);
	});

	it.each(['mp4', 'mov', 'webm'])(
		'keeps shortened macOS video filenames visible in Finder (%s)',
		async (extension) => {
			const folder = '/Users/mac/Documents';
			const filePath = await ExportService.constrainFilePathLength(
				`${folder}/${'An-Naba 1-40, النازعات, 🌙 '.repeat(30)}.${extension}`
			);
			const fileName = filePath.split('/').at(-1)!;

			expect(filePath.startsWith(`${folder}/`)).toBe(true);
			expect(fileName.startsWith('.')).toBe(false);
			expect(fileName.endsWith(`.${extension}`)).toBe(true);
			expect(filePath.length).toBeLessThanOrEqual(220 - 48);
			expect(new TextEncoder().encode(fileName).length).toBeLessThanOrEqual(255 - 48);
			expect(fileName).not.toMatch(/[\uD800-\uDFFF]/u);
		}
	);

	it('leaves a short export path unchanged', async () => {
		const filePath = '/Users/mac/Documents/An-Naba 1-40.mp4';
		expect(await ExportService.constrainFilePathLength(filePath)).toBe(filePath);
	});

	it('routes a typed operation through the unified export interface', async () => {
		const service = new BatchExportService();
		const runSubtitlesJson = vi.spyOn(service, 'runSubtitlesJson').mockResolvedValue({
			activeProjectName: null,
			completed: 0,
			failed: 0,
			remaining: 0,
			total: 0
		});

		await service.runOperation({ kind: 'subtitles', inspection: [], outputFolder: '/out' });

		expect(runSubtitlesJson).toHaveBeenCalledWith([], '/out');
	});
});
