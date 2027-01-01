import * as presets from '$lib/services/styles/StylePresetApplicationService';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { AssetTrack } from '$lib/classes/timeline/tracks';
import { describe, expect, it, vi } from 'vitest';
import {
	Batch,
	createDefaultBatchExportState,
	createDefaultBatchSegmentationState,
	createDefaultBatchStyleState,
	type BatchProjectItem
} from '$lib/classes/project/Batch';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType, AssetType } from '$lib/classes/enums';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	BATCH_STYLE_CONCURRENCY,
	BatchStyleService,
	setBatchBackground
} from '$lib/services/batch/BatchStyleService';

/**
 * Crée une ligne Batch minimale pour tester la queue de style.
 * @param {number} order Ordre du projet.
 * @returns {BatchProjectItem} Ligne initialisée.
 */
function createItem(order: number): BatchProjectItem {
	return {
		order,
		projectId: order,
		projectName: `Project ${order}`,
		reciter: 'Reciter',
		source: { kind: 'url', value: `https://example.com/${order}` },
		media: {
			status: 'pending',
			progress: 0,
			error: null,
			resolvedAssetPath: null,
			mode: null,
			assetId: null
		},
		segmentation: createDefaultBatchSegmentationState(),
		translations: {},
		style: createDefaultBatchStyleState(),
		export: createDefaultBatchExportState()
	};
}

const preset = {
	id: 42,
	name: 'Preset',
	createdAt: new Date().toISOString(),
	updatedAt: new Date().toISOString(),
	resolution: { width: 1920, height: 1080 },
	data: {
		product: 'quran-caption-v4',
		key: 'test',
		duration: 0,
		groups: [],
		translations: [],
		resources: [],
		videoStyle: {},
		customClips: []
	}
} satisfies SavedVideoStylePreset;

describe('BatchStyleService', () => {
	it('stages the background off-document and does not replace a concurrent edit', async () => {
		const track = new AssetTrack(TrackType.Video);
		const project = new Project(
			new ProjectDetail('Background', ''),
			new ProjectContent(new Timeline([track]))
		);
		const { history } = getProjectSession(project);
		const pending = setBatchBackground(project, 'picture.png', AssetType.Image);
		expect(history.inTransaction).toBe(false);
		expect(project.content.assets).toHaveLength(0);
		project.detail.name = 'Edited';
		expect(await pending).toBe(false);
		expect(project.content.assets).toHaveLength(0);
		expect(track.clips).toHaveLength(0);
		expect(await setBatchBackground(project, 'picture.png', AssetType.Image)).toBe(true);
		expect(track.clips).toHaveLength(1);
		expect(project.content.assets).toHaveLength(1);
		expect(history.undo()).toBe(true);
		expect(track.clips).toHaveLength(0);
		expect(project.content.assets).toHaveLength(0);
		expect(history.undo()).toBe(false);
	});
	it('protects the primary video even after unlinking its audio', async () => {
		const track = new AssetTrack(TrackType.Video);
		const asset = new Asset('primary.mp4');
		asset.metadata.batchPrimaryMedia = true;
		track.clips = [new AssetClip(0, 1000, asset.id)];
		const project = new Project(
			new ProjectDetail('Primary', ''),
			new ProjectContent(new Timeline([track]))
		);
		project.content.addAssetHeadless(asset);
		expect(await setBatchBackground(project, 'picture.png', AssetType.Image)).toBe(false);
		expect(track.clips).toMatchObject([{ assetId: asset.id }]);
	});
	it('replaces a background lane and restores its transitions on undo', async () => {
		const track = new AssetTrack(TrackType.Video);
		const first = new AssetClip(0, 1000, 1);
		const second = new AssetClip(1000, 2000, 1);
		track.clips = [first, second];
		track.transitions = [
			{
				outgoingId: first.id,
				incomingId: second.id,
				effect: 'cross-dissolve',
				duration: 500,
				alignment: 'center',
				curve: [1 / 3, 2 / 3],
				settings: {}
			}
		];
		const project = new Project(
			new ProjectDetail('Background', ''),
			new ProjectContent(new Timeline([track]))
		);
		const { history } = getProjectSession(project);
		expect(await setBatchBackground(project, 'picture.png', AssetType.Image)).toBe(true);
		expect(track.transitions).toEqual([]);
		expect(history.undo()).toBe(true);
		expect(track.transitions).toMatchObject([
			{ outgoingId: first.id, incomingId: second.id, duration: 500 }
		]);
	});
	it('passes the loaded project to the existing preset importer', async () => {
		const item = createItem(1);
		const importStyles = vi.spyOn(presets, 'importStylePreset').mockResolvedValue(true);
		const project = { detail: { id: 1 } } as Project;
		const saveProject = vi.fn(async () => undefined);
		const service = new BatchStyleService({
			loadProject: async () => project,
			saveProject,
			saveBatch: async () => undefined
		});

		await service.run(new Batch('Batch', [item]), [item], preset);
		expect(importStyles).toHaveBeenCalledWith(project, preset.data);
		importStyles.mockRestore();
		expect(saveProject).toHaveBeenCalledWith(project);
	});

	it('uses at most three workers, saves each project and continues after a failure', async () => {
		const items = [createItem(5), createItem(1), createItem(4), createItem(2), createItem(3)];
		let active = 0;
		let maximumActive = 0;
		const started: number[] = [];
		const saved: number[] = [];
		const visibleProject = { detail: { id: 999 } } as Project;
		globalState.currentProject = visibleProject;
		const service = new BatchStyleService({
			loadProject: async (projectId) => ({ detail: { id: projectId } }) as Project,
			applyPreset: async (project) => {
				started.push(project.detail.id);
				active++;
				maximumActive = Math.max(maximumActive, active);
				await Promise.resolve();
				active--;
				if (project.detail.id === 2) throw new Error('Invalid project');
			},
			saveProject: async (project) => {
				saved.push(project.detail.id);
			},
			saveBatch: async () => undefined
		});

		try {
			const result = await service.run(new Batch('Batch', items), items, preset);
			expect(maximumActive).toBeLessThanOrEqual(BATCH_STYLE_CONCURRENCY);
			expect(started).toEqual([1, 2, 3, 4, 5]);
			expect(saved.sort((left, right) => left - right)).toEqual([1, 3, 4, 5]);
			expect(result).toMatchObject({ completed: 4, failed: 1 });
			expect(items.find((item) => item.projectId === 2)?.style.status).toBe('failed');
			expect(items.find((item) => item.projectId === 5)?.style.presetId).toBe(preset.id);
			expect(globalState.currentProject).toBe(visibleProject);
		} finally {
			globalState.currentProject = null;
		}
	});

	it('persists both applied styles after one transient manifest write failure', async () => {
		const items = [createItem(1), createItem(2)];
		const failed = Promise.withResolvers<void>();
		let saved: string[] = [];
		const service = new BatchStyleService({
			loadProject: async (id) => ({ detail: { id } }) as Project,
			applyPreset: async () => undefined,
			saveProject: async (project) => {
				if (project.detail.id === 2) await failed.promise;
			},
			saveBatch: async () => {
				if (items[0].style.status === 'completed' && items[1].style.status === 'processing') {
					failed.resolve();
					throw new Error('manifest locked');
				}
				saved = items.map((item) => item.style.status);
			}
		});
		await expect(service.run(new Batch('Batch', items), items, preset)).rejects.toThrow(
			'manifest locked'
		);
		expect(saved).toEqual(['completed', 'completed']);
	});

	it('leaves unselected project style states untouched', async () => {
		const selected = createItem(1);
		const ignored = createItem(2);
		const applied: number[] = [];
		const service = new BatchStyleService({
			loadProject: async (projectId) => ({ detail: { id: projectId } }) as Project,
			applyPreset: async (project) => {
				applied.push(project.detail.id);
			},
			saveProject: async () => undefined,
			saveBatch: async () => undefined
		});

		await service.run(new Batch('Batch', [selected, ignored]), [selected], preset);

		expect(applied).toEqual([selected.projectId]);
		expect(ignored.style).toEqual(createDefaultBatchStyleState());
	});
});
