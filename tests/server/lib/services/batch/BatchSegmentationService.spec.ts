import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

import {
	Batch,
	createDefaultBatchSegmentationState,
	createDefaultBatchExportState,
	createDefaultBatchStyleState,
	type BatchProjectItem
} from '$lib/classes/project/Batch';
import { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import type { Project } from '$lib/classes/project/Project';
import { globalState } from '$lib/runes/globalState.svelte';
import { AutoSegmentationExecutionCoordinator } from '$lib/services/segmentation/AutoSegmentationExecutionCoordinator';
import {
	BatchSegmentationService,
	reconcileBatchSegmentations,
	type BatchSegmentationQueueProgress
} from '$lib/services/batch/BatchSegmentationService';
import type { BatchSegmentationRunConfiguration } from '$lib/services/batch/BatchSegmentationSettings';
import { BatchService } from '$lib/services/batch/BatchService';
import { BatchWorkspaceWorkflow } from '$lib/services/batch/BatchWorkspaceWorkflow.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';

interface Deferred<T> {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (reason: Error) => void;
}

/**
 * Crée une promesse contrôlée sans délai arbitraire.
 * @returns {Deferred<T>} Promesse et contrôleurs.
 */
function deferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (reason: Error) => void;
	const promise = new Promise<T>((promiseResolve, promiseReject) => {
		resolve = promiseResolve;
		reject = promiseReject;
	});
	return { promise, resolve, reject };
}

/**
 * Construit un projet Batch prêt pour la segmentation.
 * @param {number} order Ordre du projet.
 * @returns {BatchProjectItem} Ligne Batch minimale.
 */
function createItem(order: number): BatchProjectItem {
	return {
		order,
		projectId: order,
		projectName: `Project ${order}`,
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

const configuration = {
	snapshot: Object.freeze({
		mode: 'api',
		model: 'Base',
		device: 'GPU',
		includeWbwTimestamps: true,
		padLeftMs: 30,
		padRightMs: 200,
		riwayah: 'hafs'
	}),
	mode: 'api',
	options: Object.freeze({})
} satisfies BatchSegmentationRunConfiguration;

const localConfiguration = {
	...configuration,
	snapshot: Object.freeze({
		...configuration.snapshot,
		mode: 'local',
		model: 'QuranReciteToText',
		device: 'CPU'
	}),
	mode: 'local'
} satisfies BatchSegmentationRunConfiguration;

describe('BatchSegmentationService', () => {
	it.each([localConfiguration, configuration])(
		'traite les médias disponibles avant les lignes en attente en mode $mode',
		async (config) => {
			const items = [createItem(1), createItem(2)];
			const batch = new Batch('Batch', items);
			const flow = new BatchWorkspaceWorkflow(batch);
			flow.begin('media', [1]);
			flow.begin('segmentation', [1, 2]);
			const started: number[] = [];
			const service = new BatchSegmentationService({
				listenStatus: async () => () => {},
				createCloudBatch: async () => ({ batchId: 'test' }),
				saveBatch: async () => {},
				processItem: async (item) => {
					started.push(item.projectId);
					return { segmentsApplied: 1, review: item.segmentation.review };
				},
				onUpdate: (item, activity) => {
					if (activity === 'completed') flow.release('segmentation', item.projectId);
				}
			});
			const run = service.run(batch, items, config, false);
			try {
				await vi.waitFor(() => expect(flow.canOpen(2)).toBe(true));
				expect(flow.canOpen(1)).toBe(false);
				expect(items[0].segmentation.status).toBe('not_started');
				expect(started).toEqual([2]);
			} finally {
				flow.finish('media');
				await run;
				flow.finish('segmentation');
			}
			expect(started).toEqual([2, 1]);
		}
	);

	it('runs sequentially, continues after failure and always releases its listener and lock', async () => {
		const items = [createItem(2), createItem(1), createItem(3)];
		const controls = new Map(items.map((item) => [item.projectId, deferred<void>()]));
		const started: number[] = [];
		let active = 0;
		let maximumActive = 0;
		const saves: string[] = [];
		let latestProgress: BatchSegmentationQueueProgress | null = null;
		const unlisten = vi.fn();
		const service = new BatchSegmentationService({
			listenStatus: async () => unlisten,
			onUpdate: (_item, _activity, progress) => {
				latestProgress = progress;
			},
			saveBatch: async (batch) => {
				saves.push(batch.projects.map((item) => item.segmentation.status).join(','));
			},
			processItem: async (item) => {
				started.push(item.projectId);
				active += 1;
				maximumActive = Math.max(maximumActive, active);
				try {
					await controls.get(item.projectId)!.promise;
				} finally {
					active -= 1;
				}
				return {
					segmentsApplied: 1,
					review: {
						total: 0,
						pending: 0,
						lowConfidence: 0,
						coverage: 0,
						long: 0
					}
				};
			}
		});
		const batch = new Batch('Batch', items);
		const run = service.run(batch, items, localConfiguration, false);

		await vi.waitFor(() => expect(started).toEqual([1]));
		service.handleStatus({ message: 'Running', progress: 150 });
		expect(items.find((item) => item.projectId === 1)!.segmentation.progress).toBe(90);
		controls.get(1)!.reject(new Error('First failed'));
		await vi.waitFor(() => expect(started).toEqual([1, 2]));
		controls.get(2)!.resolve();
		await vi.waitFor(() => expect(started).toEqual([1, 2, 3]));
		controls.get(3)!.resolve();
		await run;

		expect(maximumActive).toBe(1);
		expect(items.find((item) => item.projectId === 1)!.segmentation.status).toBe('failed');
		expect(items.find((item) => item.projectId === 2)!.segmentation.status).toBe('auto_verified');
		expect(items.find((item) => item.projectId === 3)!.segmentation.status).toBe('auto_verified');
		expect(
			items.every((item) => item.segmentation.settingsSnapshot === localConfiguration.snapshot)
		).toBe(true);
		expect(saves.length).toBeGreaterThan(5);
		expect(unlisten).toHaveBeenCalledOnce();
		expect(AutoSegmentationExecutionCoordinator.activeSource).toBeNull();
		expect(latestProgress).toMatchObject({ progress: 100, total: 3 });
		const finishedProgress = items[2].segmentation.progress;
		service.handleStatus({ progress: 5 });
		expect(items[2].segmentation.progress).toBe(finishedProgress);
	});

	it('creates one global cloud batch and uses its bounded parallel pipeline', async () => {
		const items = Array.from({ length: 7 }, (_, index) => createItem(index + 1));
		const controls = items.map(() => deferred<void>());
		const started: number[] = [];
		const receivedBatchIds: string[] = [];
		let active = 0;
		let maximumActive = 0;
		const liveMessages = new Map<number, string | null>();
		const createCloudBatch = vi.fn(async () => ({ batchId: 'b'.repeat(32) }));
		const service = new BatchSegmentationService({
			listenStatus: async () => () => undefined,
			saveBatch: async () => undefined,
			onUpdate: (item, _activity, _queue, live) => liveMessages.set(item.projectId, live.message),
			createCloudBatch,
			processItem: async (item, _configuration, _overwrite, _report, cloudBatch) => {
				started.push(item.projectId);
				receivedBatchIds.push(cloudBatch?.batchId ?? 'missing');
				active += 1;
				maximumActive = Math.max(maximumActive, active);
				try {
					await controls[item.projectId - 1].promise;
				} finally {
					active -= 1;
				}
				return {
					segmentsApplied: 1,
					review: {
						total: 0,
						pending: 0,
						lowConfidence: 0,
						coverage: 0,
						long: 0
					}
				};
			}
		});

		const run = service.run(new Batch('Batch', items), items, configuration, false);
		await vi.waitFor(() => expect(started).toEqual([1, 2, 3, 4, 5, 6]));
		expect(maximumActive).toBe(6);
		expect(createCloudBatch).toHaveBeenCalledOnce();
		expect(receivedBatchIds).toEqual(Array(6).fill('b'.repeat(32)));
		service.handleStatus({ itemId: '2', message: 'queued_timing', progress: 9 });
		expect(items[1].segmentation.progress).toBe(78);
		expect(items[0].segmentation.progress).toBe(0);
		expect(liveMessages.get(2)).toBe('queued_timing');

		controls[0].resolve();
		await vi.waitFor(() => expect(started).toEqual([1, 2, 3, 4, 5, 6, 7]));
		controls.slice(1).forEach((control) => control.resolve());
		await run;
		expect(receivedBatchIds).toEqual(Array(7).fill('b'.repeat(32)));
	});

	it('waits before retrying batch registration and slows down after GPU fallback', async () => {
		vi.useFakeTimers({ now: 10_000 });
		try {
			const items = Array.from({ length: 7 }, (_, i) => createItem(i + 1));
			const createCloudBatch = vi
				.fn()
				.mockRejectedValueOnce('batch creation (429) [retry-after: 3]')
				.mockResolvedValue({ batchId: 'batch' });
			const processItem = vi.fn(async (item: BatchProjectItem) => ({
				segmentsApplied: 1,
				review: item.segmentation.review,
				cloudGpuFallbackToCpu: true
			}));
			const service = new BatchSegmentationService({
				listenStatus: async () => () => undefined,
				saveBatch: async () => undefined,
				createCloudBatch,
				processItem
			});
			const run = service.run(new Batch('Batch', items), items, configuration, false);
			await vi.advanceTimersByTimeAsync(2999);
			expect(createCloudBatch).toHaveBeenCalledOnce();
			await vi.advanceTimersByTimeAsync(900_000);
			expect(processItem).toHaveBeenCalledTimes(6);
			await vi.advanceTimersByTimeAsync(1);
			await run;
			expect(processItem).toHaveBeenCalledTimes(7);
		} finally {
			vi.useRealTimers();
		}
	});

	it('retries a throttled cloud item once after Retry-After', async () => {
		vi.useFakeTimers({ now: 1_000_000 });
		try {
			const items = [createItem(1)];
			const processItem = vi
				.fn()
				.mockRejectedValue(new Error('batch item request (429) [retry-after: 8]'));
			const service = new BatchSegmentationService({
				listenStatus: async () => () => undefined,
				saveBatch: async () => undefined,
				createCloudBatch: async () => ({ batchId: 'batch' }),
				processItem
			});
			const run = service.run(new Batch('Batch', items), items, configuration, false);
			await vi.advanceTimersByTimeAsync(7999);
			expect(processItem).toHaveBeenCalledTimes(1);
			await vi.advanceTimersByTimeAsync(8001);
			await run;
			expect(processItem).toHaveBeenCalledTimes(2);
			expect(items[0].segmentation.status).toBe('failed');
		} finally {
			vi.useRealTimers();
		}
	});

	it('limits cloud CPU to four jobs per rolling fifteen minutes without delaying local work', async () => {
		vi.useFakeTimers();
		try {
			vi.setSystemTime(2_000_000);
			const items = Array.from({ length: 5 }, (_, i) => createItem(i + 1));
			const processItem = vi.fn(async (item: BatchProjectItem) => ({
				segmentsApplied: 1,
				review: item.segmentation.review
			}));
			const service = new BatchSegmentationService({
				listenStatus: async () => () => undefined,
				saveBatch: async () => undefined,
				createCloudBatch: async () => ({ batchId: 'batch' }),
				processItem
			});
			const batch = new Batch('Batch', items);
			const run = service.run(
				batch,
				items,
				{
					...configuration,
					snapshot: { ...configuration.snapshot, device: 'CPU' },
					options: { device: 'CPU' }
				},
				false
			);
			await vi.advanceTimersByTimeAsync(899_999);
			expect(processItem).toHaveBeenCalledTimes(4);
			await vi.advanceTimersByTimeAsync(1);
			await run;
			expect(processItem).toHaveBeenCalledTimes(5);
			await service.run(batch, items, localConfiguration, false);
			expect(processItem).toHaveBeenCalledTimes(10);
		} finally {
			vi.useRealTimers();
		}
	});

	it('recovers a completed segmentation from existing subtitles', async () => {
		const item = createItem(1);
		item.segmentation.status = 'failed';
		item.segmentation.progress = 90;
		item.segmentation.error = 'Cloud segmentation stream error';
		const updatedAt = new Date('2026-07-18T20:00:00.000Z');
		const subtitleTrack = {
			clips: [
				{ type: 'Subtitle', needsReview: false },
				{ type: 'Pre-defined Subtitle', needsReview: false }
			]
		};
		const project = {
			detail: {
				updatedAt,
				percentageCaptioned: 100
			},
			content: {
				timeline: {
					getRecitationTrack: () => subtitleTrack,
					getMediaTrack: () => ({ clips: [] })
				}
			}
		} as unknown as Project;
		const loadProject = vi.spyOn(ProjectService, 'load').mockResolvedValue(project);
		const saveBatch = vi.spyOn(BatchService, 'save').mockResolvedValue();
		const batch = new Batch('Batch', [item]);

		try {
			expect(await reconcileBatchSegmentations(batch)).toBe(true);
			expect(item.segmentation.status).toBe('auto_verified');
			expect(item.segmentation.progress).toBe(100);
			expect(item.segmentation.error).toBeNull();
			expect(item.segmentation.segmentsApplied).toBe(2);
			expect(item.segmentation.completedAt).toEqual(updatedAt);
			expect(saveBatch).toHaveBeenCalledWith(batch);
		} finally {
			loadProject.mockRestore();
			saveBatch.mockRestore();
		}
	});

	it('keeps a project not started when it has no subtitle', async () => {
		const item = createItem(1);
		const project = {
			content: {
				timeline: {
					getRecitationTrack: () => ({ clips: [] }),
					getMediaTrack: () => ({ clips: [] })
				}
			}
		} as unknown as Project;
		const loadProject = vi.spyOn(ProjectService, 'load').mockResolvedValue(project);
		const saveBatch = vi.spyOn(BatchService, 'save').mockResolvedValue();

		try {
			expect(await reconcileBatchSegmentations(new Batch('Batch', [item]))).toBe(false);
			expect(item.segmentation.status).toBe('not_started');
			expect(saveBatch).not.toHaveBeenCalled();
		} finally {
			loadProject.mockRestore();
			saveBatch.mockRestore();
		}
	});

	it('clears a recovered coverage review when no subtitle has a real flag', async () => {
		const item = createItem(1);
		item.segmentation.status = 'needs_review';
		item.segmentation.review = {
			total: 1,
			pending: 1,
			lowConfidence: 0,
			coverage: 1,
			long: 0
		};
		const project = {
			content: {
				timeline: {
					getRecitationTrack: () => ({ clips: [{ type: 'Subtitle' }] })
				}
			}
		} as unknown as Project;
		const loadProject = vi.spyOn(ProjectService, 'load').mockResolvedValue(project);
		const saveBatch = vi.spyOn(BatchService, 'save').mockResolvedValue();

		try {
			expect(await reconcileBatchSegmentations(new Batch('Batch', [item]))).toBe(true);
			expect(item.segmentation.status).toBe('auto_verified');
			expect(item.segmentation.review).toEqual({
				total: 0,
				pending: 0,
				lowConfidence: 0,
				coverage: 0,
				long: 0
			});
		} finally {
			loadProject.mockRestore();
			saveBatch.mockRestore();
		}
	});

	it('loads and saves the explicit project without replacing the global project', async () => {
		const item = createItem(1);
		const visibleProject = { detail: { id: 999 } } as Project;
		const childProject = {
			detail: { updateTimestamp: vi.fn() },
			content: { segmentationContext: null }
		} as unknown as Project;
		const savedProjects: Project[] = [];
		globalState.currentProject = visibleProject;
		const service = new BatchSegmentationService({
			listenStatus: async () => () => undefined,
			saveBatch: async () => undefined,
			createCloudBatch: async () => ({ batchId: 'b'.repeat(32) }),
			loadProject: async (projectId) => {
				expect(projectId).toBe(item.projectId);
				return childProject;
			},
			runForProject: async (project, receivedConfiguration, overwrite, onApplying) => {
				expect(project).toBe(childProject);
				expect(receivedConfiguration).toBe(configuration);
				expect(overwrite).toBe(false);
				onApplying();
				project.content.segmentationContext = {
					audioId: 'child',
					source: 'api',
					effectiveMode: 'api',
					modelName: 'Base',
					device: null,
					riwayah: null,
					includeWbwTimestamps: false,
					alignedSegments: []
				};
				return {
					status: 'completed',
					segmentsApplied: 2,
					lowConfidenceSegments: 0,
					coverageGapSegments: 0,
					verseRange: new VerseRange()
				};
			},
			getReview: () => ({
				total: 0,
				pending: 0,
				lowConfidence: 0,
				coverage: 0,
				long: 0
			}),
			saveProject: async (project) => {
				savedProjects.push(project);
			}
		});

		try {
			await service.run(new Batch('Batch', [item]), [item], configuration, false);
			expect(globalState.currentProject).toBe(visibleProject);
			expect(savedProjects).toEqual([childProject]);
			expect(childProject.content.segmentationContext?.audioId).toBe('child');
		} finally {
			globalState.currentProject = null;
		}
	});
});
