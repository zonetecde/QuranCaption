import { BatchWorkspaceWorkflow } from '$lib/services/batch/BatchWorkspaceWorkflow.svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';

const batchMocks = vi.hoisted(() => ({
	load: vi.fn(),
	save: vi.fn(async () => undefined),
	deleteProjects: vi.fn(async (batch: Batch, projectIds: number[]) => {
		const selectedIds = new Set(projectIds);
		batch.projects = batch.projects.filter((project) => !selectedIds.has(project.projectId));
	}),
	loadUserBatchesDetails: vi.fn(async () => [])
}));
const projectMocks = vi.hoisted(() => ({
	needsReload: () => false,
	load: vi.fn(),
	saveAndIndex: vi.fn(async (_project: Project) => undefined)
}));
const reviewMocks = vi.hoisted(() => ({ reconcile: vi.fn() }));

vi.mock('$lib/services/batch/BatchService', () => ({ BatchService: batchMocks }));
vi.mock('$lib/services/project/ProjectService', () => ({ ProjectService: projectMocks }));
vi.mock('$lib/services/batch/BatchSegmentationService', () => ({
	reconcileBatchProjectSegmentation: reviewMocks.reconcile
}));
vi.mock('svelte-5-french-toast', () => ({
	default: { success: vi.fn(), error: vi.fn() }
}));

import {
	deleteCurrentBatchReviewProject,
	leaveBatchReview,
	navigateBatchReview,
	openBatchReviewProject,
	openBatchTranslationReviewProject,
	startBatchReview,
	stopBatchReview
} from '$lib/services/batch/BatchReviewNavigationService';
import {
	Batch,
	createDefaultBatchSegmentationState,
	createDefaultBatchExportState,
	createDefaultBatchStyleState,
	createDefaultBatchTranslationState,
	type BatchProjectItem
} from '$lib/classes/project/Batch';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { type Project } from '$lib/classes/project/Project';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import tutorial from '../../../../fixtures/projects/1774428451900961.json';
import { openProject } from '$lib/editor/session/openProject';
import { globalState } from '$lib/runes/globalState.svelte';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';

/**
 * Construit une ligne Batch signalée.
 * @param {number} id Identifiant du projet.
 * @param {number} order Position dans le Batch.
 * @returns {BatchProjectItem} Ligne prête à naviguer.
 */
function createItem(id: number, order: number): BatchProjectItem {
	const item: BatchProjectItem = {
		order,
		projectId: id,
		projectName: `Project ${id}`,
		reciter: 'Reciter',
		source: { kind: 'url', value: `https://example.com/${id}` },
		media: {
			status: 'completed',
			progress: 100,
			error: null,
			resolvedAssetPath: null,
			mode: 'audio_only',
			assetId: null
		},
		segmentation: createDefaultBatchSegmentationState(),
		translations: {},
		style: createDefaultBatchStyleState(),
		export: createDefaultBatchExportState()
	};
	item.segmentation.status = 'needs_review';
	return item;
}

/**
 * Construit un projet minimal sauvegardable.
 * @param {number} id Identifiant du projet.
 * @param {number} batchId Identifiant du Batch parent.
 * @returns {Project} Projet structurel utilisable par le service.
 */
function createProject(id: number, batchId: number): Project {
	return {
		kind: 'recitation',
		detail: { id, batchId, name: `Project ${id}` },
		content: {
			videoStyle: {},
			timeline: { getRecitationTrack: () => ({ clips: [] }) },
			projectTranslation: { addedTranslationEditions: [] }
		},
		projectEditorState: { currentTab: ProjectEditorTabs.VideoEditor },
		save: vi.fn(async () => undefined)
	} as unknown as Project;
}

describe('Batch review navigation', () => {
	afterEach(() => {
		stopBatchReview();
		globalState.currentBatchId = null;
		globalState.currentProject = null;
		globalState.currentPage = 'home';
		vi.clearAllMocks();
		vi.unstubAllGlobals();
	});

	it('opens the same partial document from home, batch and review without saving or creating undo entries', async () => {
		initializeClassRegistry();
		const initial = decodeProject(tutorial);
		initial.detail.batchId = 10;
		initial.content.overlayLayerOrder = [];
		initial.content.videoStyle.getStylesOfTarget('global').categories = [];
		const file = encodeProject(initial);
		const id = initial.detail.id;
		batchMocks.load.mockResolvedValue(new Batch('Batch', [createItem(id, 1)], 10));
		projectMocks.load.mockImplementation(async () => decodeProject(structuredClone(file)));
		const documents = [];
		for (const source of ['home', 'batch', 'review']) {
			globalState.currentProject = null;
			globalState.currentPage = source === 'home' ? 'home' : 'batch-workspace';
			globalState.currentBatchId = source === 'home' ? null : 10;
			expect(await (source === 'review' ? openBatchReviewProject(10, id) : openProject(id))).toBe(
				true
			);
			const opened = globalState.currentProject as Project | null;
			if (!opened) throw new Error('Missing opened project');
			expect(
				opened.content.videoStyle.getStylesOfTarget('global').findStyle('surah-size')?.valueMax
			).toBe(40);
			expect(opened.content.overlayLayerOrder).toEqual(initial.content.overlayLayerOrder);
			const { history } = getProjectSession(opened);
			expect(history.dirty).toBe(false);
			expect(history.undo()).toBe(false);
			documents.push(encodeProject(opened).content);
		}
		expect(documents[1]).toEqual(documents[0]);
		expect(documents[2]).toEqual(documents[0]);
		expect(projectMocks.saveAndIndex).not.toHaveBeenCalled();
	});

	it('discards a delayed load when a newer opening fails', async () => {
		const first = createProject(1, 10);
		let finish!: () => void;
		const pending = new Promise<void>((resolve) => {
			finish = resolve;
		});
		projectMocks.load
			.mockReturnValueOnce(pending.then(() => first))
			.mockRejectedValueOnce(new Error('read failure'));
		const opening = openProject(1);
		expect(await openProject(2)).toBe(false);
		finish();
		expect(await opening).toBe(false);
		expect(globalState.currentProject).toBeNull();
		expect(projectMocks.saveAndIndex).not.toHaveBeenCalled();
	});

	it.each(['resolve', 'reject'])(
		'keeps the newest opening when an earlier batch lookup finishes late (%s)',
		async (mode) => {
			const batch = new Batch('Batch', [createItem(1, 1), createItem(2, 2)], 10);
			let finish!: () => void;
			batchMocks.load
				.mockReturnValueOnce(
					new Promise<Batch>((resolve, reject) => {
						finish = () =>
							mode === 'resolve' ? resolve(batch) : reject(new Error('read failure'));
					})
				)
				.mockResolvedValue(batch);
			projectMocks.load.mockImplementation(async (id: number) => createProject(id, 10));
			const first = openBatchReviewProject(10, 1);
			expect(await openBatchReviewProject(10, 2)).toBe(true);
			finish();
			expect(await first).toBe(false);
			expect(globalState.currentProject?.detail.id).toBe(2);
			expect(globalState.shared.batchReview.currentProjectId).toBe(2);
		}
	);

	it('starts on the requested flagged project and forces the subtitles editor', async () => {
		const item = createItem(4, 2);
		const batch = new Batch('Batch', [createItem(1, 1), item], 10);
		const project = createProject(4, 10);
		batchMocks.load.mockResolvedValue(batch);
		projectMocks.load.mockResolvedValue(project);

		expect(await openBatchReviewProject(10, 4)).toBe(true);

		expect(globalState.shared.batchReview).toMatchObject({
			active: true,
			batchId: 10,
			currentProjectId: 4,
			isNavigating: false
		});
		expect(globalState.currentBatchId).toBe(10);
		expect(globalState.currentProject).toBe(project);
		expect(project.projectEditorState.currentTab).toBe(ProjectEditorTabs.SubtitlesEditor);
	});

	it('starts an edition-scoped translation review on the first incomplete clip', async () => {
		const item = createItem(4, 1);
		item.translations.edition = {
			...createDefaultBatchTranslationState({
				editionName: 'edition',
				editionAuthor: 'Author',
				editionLanguage: 'English'
			}),
			status: 'needs_review'
		};
		const clip = new SubtitleClip(0, 1000, 1, 1, 0, 0, 'Text', [], false, true);
		clip.translations.edition = new VerseTranslation('Pending', 'to review');
		const project = createProject(4, 10);
		(
			project as unknown as {
				content: { timeline: { getRecitationTrack: () => { clips: SubtitleClip[] } } };
			}
		).content = { ...project.content, timeline: { getRecitationTrack: () => ({ clips: [clip] }) } };
		project.projectEditorState.translationsEditor = {
			checkOnlyFilters: vi.fn(),
			searchQuery: 'old',
			onlyShowOverlappingSubtitles: true
		} as never;
		batchMocks.load.mockResolvedValue(new Batch('Batch', [item], 10));
		projectMocks.load.mockResolvedValue(project);

		expect(await openBatchTranslationReviewProject(10, 4, 'edition')).toBe(true);

		expect(project.projectEditorState.currentTab).toBe(ProjectEditorTabs.Translations);
		expect(globalState.shared.batchReview).toMatchObject({
			active: true,
			kind: 'translation',
			editionName: 'edition',
			currentProjectId: 4
		});
		expect(globalState.shared.translationScrollTargetClipId).toBe(clip.id);
	});

	it('marks a completed translation review as manually verified before leaving', async () => {
		const item = createItem(1, 1);
		item.translations.edition = {
			...createDefaultBatchTranslationState({
				editionName: 'edition',
				editionAuthor: 'Author',
				editionLanguage: 'English'
			}),
			status: 'needs_review'
		};
		const clip = new SubtitleClip(0, 1000, 1, 1, 0, 0, 'Text', [], false, true);
		clip.translations.edition = new VerseTranslation('Reviewed', 'reviewed');
		const project = createProject(1, 10);
		(
			project as unknown as {
				content: { timeline: { getRecitationTrack: () => { clips: SubtitleClip[] } } };
			}
		).content = { ...project.content, timeline: { getRecitationTrack: () => ({ clips: [clip] }) } };
		const batch = new Batch('Batch', [item], 10);
		batchMocks.load.mockResolvedValue(batch);
		globalState.currentBatchId = 10;
		globalState.currentProject = project;
		startBatchReview(10, 1, 'translation', 'edition');

		await navigateBatchReview('next');

		expect(item.translations.edition.status).toBe('manually_verified');
		expect(globalState.shared.batchReview.active).toBe(false);
		expect(globalState.currentPage).toBe('batch-workspace');
	});

	it.each(['next', 'leave'])('retains the current review on write failure (%s)', async (mode) => {
		const current = createProject(1, 10);
		globalState.currentBatchId = 10;
		globalState.currentProject = current;
		startBatchReview(10, 1);
		projectMocks.saveAndIndex.mockRejectedValueOnce(new Error('disk'));
		if (mode === 'next') await navigateBatchReview('next');
		else await leaveBatchReview('batch');
		expect(projectMocks.saveAndIndex).toHaveBeenCalledExactlyOnceWith(current);
		expect(globalState.currentProject).toBe(current);
		expect(globalState.shared.batchReview.active).toBe(true);
		expect(globalState.shared.batchReview.isNavigating).toBe(false);
	});

	it.each(['next', 'manifest', 'leave'])(
		'keeps new edits when review navigation fails (%s)',
		async (step) => {
			const current = createProject(1, 10);
			batchMocks.load.mockResolvedValue(
				new Batch('Batch', [createItem(1, 1), createItem(2, 2)], 10)
			);
			reviewMocks.reconcile.mockResolvedValue(false);
			globalState.currentBatchId = 10;
			globalState.currentProject = current;
			startBatchReview(10, 1);
			const { history } = getProjectSession(current);
			const read =
				step === 'next'
					? projectMocks.load
					: step === 'manifest'
						? batchMocks.load
						: batchMocks.loadUserBatchesDetails;
			read.mockImplementationOnce(async () => {
				history.track('edit', () => (current.detail.name = 'Edited while loading'));
				throw new Error('read failure');
			});

			if (step === 'leave') await leaveBatchReview('batch');
			else await navigateBatchReview('next');

			expect(read).toHaveBeenCalled();
			expect(globalState.currentProject).toBe(current);
			expect(history.dirty).toBe(true);
			expect(globalState.shared.batchReview).toMatchObject({
				active: true,
				currentProjectId: 1,
				isNavigating: false
			});
		}
	);

	it.each([
		['next', false],
		['next', true],
		['manifest', true],
		['leave', false],
		['leave', true]
	] as const)(
		'keeps a word timing draft opened during review navigation (%s, fails: %s)',
		async (step, fails) => {
			const current = createProject(1, 10);
			const next = createProject(2, 10);
			const batch = new Batch('Batch', [createItem(1, 1), createItem(2, 2)], 10);
			batchMocks.load.mockResolvedValue(batch);
			reviewMocks.reconcile.mockResolvedValue(false);
			globalState.currentBatchId = 10;
			globalState.currentProject = current;
			startBatchReview(10, 1);
			const requestClose = vi.fn(async () => false);
			const waiting = Promise.withResolvers<void>();
			const read =
				step === 'next'
					? projectMocks.load
					: step === 'manifest'
						? batchMocks.load
						: batchMocks.loadUserBatchesDetails;
			if (step === 'next') projectMocks.load.mockReturnValueOnce(waiting.promise.then(() => next));
			else if (step === 'manifest')
				batchMocks.load.mockReturnValueOnce(waiting.promise.then(() => batch));
			else batchMocks.loadUserBatchesDetails.mockReturnValueOnce(waiting.promise.then(() => []));

			const navigation = step === 'leave' ? leaveBatchReview('batch') : navigateBatchReview('next');
			await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
			expect(projectMocks.saveAndIndex).toHaveBeenCalledExactlyOnceWith(current);
			Object.assign(globalState.shared.wbwEdit, { active: true, requestClose });
			if (fails) waiting.reject(new Error('read failure'));
			else waiting.resolve();
			await navigation;

			expect(globalState.currentProject).toBe(current);
			expect(globalState.shared.wbwEdit.requestClose).toBe(requestClose);
			expect(requestClose).not.toHaveBeenCalled();
			expect(globalState.shared.batchReview).toMatchObject({
				active: true,
				currentProjectId: 1,
				isNavigating: false
			});
		}
	);

	it('leaves a review after an already open word timing panel agrees to close', async () => {
		const current = createProject(1, 10);
		batchMocks.load.mockResolvedValue(new Batch('Batch', [createItem(1, 1)], 10));
		reviewMocks.reconcile.mockResolvedValue(false);
		globalState.currentBatchId = 10;
		globalState.currentProject = current;
		startBatchReview(10, 1);
		const requestClose = vi.fn(async () => {
			Object.assign(globalState.shared.wbwEdit, { active: false, requestClose: null });
			return true;
		});
		Object.assign(globalState.shared.wbwEdit, { active: true, requestClose });

		await leaveBatchReview('batch');

		expect(requestClose).toHaveBeenCalledOnce();
		expect(projectMocks.saveAndIndex).toHaveBeenCalledExactlyOnceWith(current);
		expect(globalState.currentProject).toBeNull();
		expect(globalState.currentPage).toBe('batch-workspace');
	});

	it('manually verifies a resolved project before opening the next flagged one', async () => {
		const first = createItem(1, 1);
		const second = createItem(4, 2);
		const batch = new Batch('Batch', [first, second], 10);
		const current = createProject(1, 10);
		const next = createProject(4, 10);
		batchMocks.load.mockResolvedValue(batch);
		projectMocks.load.mockResolvedValue(next);
		reviewMocks.reconcile.mockImplementation(async (_batch, item: BatchProjectItem) => {
			item.segmentation.status = 'manually_verified';
			return true;
		});
		globalState.currentBatchId = 10;
		globalState.currentProject = current;
		current.projectEditorState.currentTab = ProjectEditorTabs.Style;
		startBatchReview(10, 1);

		await navigateBatchReview('next');

		expect(projectMocks.saveAndIndex).toHaveBeenCalledExactlyOnceWith(current);
		expect(reviewMocks.reconcile).toHaveBeenCalledWith(batch, first, current);
		expect(batchMocks.save).toHaveBeenCalledWith(batch);
		expect(globalState.currentProject).toBe(next);
		expect(next.projectEditorState.currentTab).toBe(ProjectEditorTabs.SubtitlesEditor);
		expect(globalState.shared.batchReview.currentProjectId).toBe(4);
	});

	it('skips busy projects in both directions until their last operation finishes', async () => {
		const batch = new Batch('Batch', [createItem(1, 1), createItem(2, 2), createItem(3, 3)], 10);
		const flow = new BatchWorkspaceWorkflow(batch);
		flow.begin('segmentation', [2]);
		flow.begin('addEdition', [2]);
		batchMocks.load.mockResolvedValue(batch);
		projectMocks.load.mockImplementation(async (id: number) => createProject(id, 10));
		reviewMocks.reconcile.mockResolvedValue(false);
		globalState.currentBatchId = 10;
		globalState.currentProject = createProject(1, 10);
		startBatchReview(10, 1);
		globalState.shared.batchReview.reviewIds = [1, 2, 3];
		try {
			await navigateBatchReview('next');
			expect(globalState.shared.batchReview.currentProjectId).toBe(3);
			flow.release('segmentation', 2);
			await navigateBatchReview('previous');
			expect(globalState.shared.batchReview.currentProjectId).toBe(1);
			flow.release('addEdition', 2);
			await navigateBatchReview('next');
			expect(globalState.shared.batchReview.currentProjectId).toBe(2);
		} finally {
			flow.finish('segmentation');
			flow.finish('addEdition');
		}
	});

	it('keeps an unresolved project flagged while still allowing next navigation', async () => {
		const first = createItem(1, 1);
		const second = createItem(4, 2);
		const batch = new Batch('Batch', [first, second], 10);
		const current = createProject(1, 10);
		const next = createProject(4, 10);
		batchMocks.load.mockResolvedValue(batch);
		projectMocks.load.mockResolvedValue(next);
		reviewMocks.reconcile.mockResolvedValue(false);
		globalState.currentBatchId = 10;
		globalState.currentProject = current;
		startBatchReview(10, 1);

		await navigateBatchReview('next');

		expect(first.segmentation.status).toBe('needs_review');
		expect(globalState.currentProject).toBe(next);
	});

	it('navigates through every project when the current stage is fully reviewed', async () => {
		const first = createItem(1, 1);
		const second = createItem(4, 2);
		first.segmentation.status = 'manually_verified';
		second.segmentation.status = 'manually_verified';
		const batch = new Batch('Batch', [first, second], 10);
		const current = createProject(1, 10);
		const next = createProject(4, 10);
		batchMocks.load.mockResolvedValue(batch);
		projectMocks.load.mockResolvedValue(next);
		globalState.currentBatchId = 10;
		globalState.currentProject = current;
		startBatchReview(10, 1, 'segmentation', null, 'batch');

		await navigateBatchReview('next');

		expect(globalState.shared.batchReview.active).toBe(true);
		expect(globalState.shared.batchReview.scope).toBe('batch');
		expect(globalState.shared.batchReview.currentProjectId).toBe(4);
		expect(globalState.currentProject).toBe(next);
	});

	it('keeps normal translation filters while navigating a fully reviewed edition', async () => {
		const first = createItem(1, 1);
		const second = createItem(4, 2);
		for (const item of [first, second]) {
			item.translations.edition = {
				...createDefaultBatchTranslationState({
					editionName: 'edition',
					editionAuthor: 'Author',
					editionLanguage: 'English'
				}),
				status: 'manually_verified'
			};
		}
		/**
		 * Construit un projet dont l'édition est entièrement relue.
		 * @param {number} id Identifiant du projet.
		 * @returns {Project} Projet prêt pour la navigation complète.
		 */
		const createReviewedTranslationProject = (id: number): Project => {
			const project = createProject(id, 10);
			const clip = new SubtitleClip(0, 1000, 1, 1, 0, 0, 'Text', [], false, true);
			clip.translations.edition = new VerseTranslation('Reviewed', 'reviewed');
			(
				project as unknown as {
					content: { timeline: { getRecitationTrack: () => { clips: SubtitleClip[] } } };
				}
			).content = {
				...project.content,
				timeline: { getRecitationTrack: () => ({ clips: [clip] }) }
			};
			project.projectEditorState.translationsEditor = {
				checkOnlyFilters: vi.fn(),
				searchQuery: '',
				onlyShowOverlappingSubtitles: false
			} as never;
			return project;
		};
		const current = createReviewedTranslationProject(1);
		const next = createReviewedTranslationProject(4);
		batchMocks.load.mockResolvedValue(new Batch('Batch', [first, second], 10));
		projectMocks.load.mockResolvedValue(next);
		globalState.currentBatchId = 10;
		globalState.currentProject = current;
		startBatchReview(10, 1, 'translation', 'edition', 'batch');

		await navigateBatchReview('next');

		expect(next.projectEditorState.translationsEditor.checkOnlyFilters).not.toHaveBeenCalled();
		expect(globalState.currentProject).toBe(next);
	});

	it('returns to the batch workspace after resolving the final flagged project', async () => {
		const item = createItem(1, 1);
		const batch = new Batch('Batch', [item], 10);
		const current = createProject(1, 10);
		batchMocks.load.mockResolvedValue(batch);
		reviewMocks.reconcile.mockImplementation(async () => {
			item.segmentation.status = 'manually_verified';
			return true;
		});
		globalState.currentBatchId = 10;
		globalState.currentProject = current;
		startBatchReview(10, 1);

		await navigateBatchReview('next');

		expect(globalState.shared.batchReview.active).toBe(false);
		expect(globalState.currentProject).toBeNull();
		expect(globalState.currentPage).toBe('batch-workspace');
		expect(globalState.currentBatchId).toBe(10);
	});

	it('deletes the current project and opens the next flagged project', async () => {
		const first = createItem(1, 1);
		const second = createItem(4, 2);
		const batch = new Batch('Batch', [first, second], 10);
		const current = createProject(1, 10);
		const next = createProject(4, 10);
		batchMocks.load.mockResolvedValue(batch);
		projectMocks.load.mockResolvedValue(next);
		globalState.currentBatchId = 10;
		globalState.currentProject = current;
		startBatchReview(10, 1);

		await deleteCurrentBatchReviewProject();

		expect(batchMocks.deleteProjects).toHaveBeenCalledWith(batch, [1]);
		expect(globalState.currentProject).toBe(next);
		expect(globalState.shared.batchReview.currentProjectId).toBe(4);
	});

	it('returns to the batch workspace after deleting the final flagged project', async () => {
		const item = createItem(1, 1);
		const batch = new Batch('Batch', [item], 10);
		batchMocks.load.mockResolvedValue(batch);
		globalState.currentBatchId = 10;
		globalState.currentProject = createProject(1, 10);
		startBatchReview(10, 1);

		await deleteCurrentBatchReviewProject();

		expect(batchMocks.deleteProjects).toHaveBeenCalledWith(batch, [1]);
		expect(globalState.shared.batchReview.active).toBe(false);
		expect(globalState.currentProject).toBeNull();
		expect(globalState.currentPage).toBe('batch-workspace');
		expect(globalState.currentBatchId).toBe(10);
	});
});
