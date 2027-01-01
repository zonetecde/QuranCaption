import { BatchWorkspaceWorkflow } from '$lib/services/batch/BatchWorkspaceWorkflow.svelte';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommunityLimit } from '$lib/services/ai/community';
import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';

const batchMocks = vi.hoisted(() => ({
	load: vi.fn(),
	save: vi.fn(async () => undefined)
}));
const projectMocks = vi.hoisted(() => ({
	load: vi.fn(),
	save: vi.fn(async () => undefined),
	saveAndIndex: vi.fn(async (_project: Project) => undefined),
	loadUserProjectsDetails: vi.fn()
}));
const translationMocks = vi.hoisted(() => ({
	getClips: vi.fn(),
	getCounts: vi.fn(),
	fetch: vi.fn()
}));
const aiSplitMocks = vi.hoisted(() => ({
	buildCandidates: vi.fn(),
	buildBatches: vi.fn(),
	run: vi.fn(),
	validate: vi.fn(),
	apply: vi.fn()
}));
const aiTrimMocks = vi.hoisted(() => ({
	buildCandidates: vi.fn(),
	buildBatches: vi.fn(),
	run: vi.fn(),
	validate: vi.fn(),
	apply: vi.fn()
}));

vi.mock('$lib/services/batch/BatchService', () => ({ BatchService: batchMocks }));
vi.mock('$lib/services/project/ProjectService', () => ({ ProjectService: projectMocks }));
vi.mock('$lib/services/translations/TranslationFetchService', () => ({
	getProjectSubtitleClips: translationMocks.getClips,
	getProjectTranslationReviewCounts: translationMocks.getCounts,
	fetchTranslationsFromOtherProjects: translationMocks.fetch
}));
vi.mock('$lib/services/ai/AiSubtitleSplittingService', () => ({
	buildAiSubtitleSplitCandidates: aiSplitMocks.buildCandidates,
	buildAiSubtitleSplitBatches: aiSplitMocks.buildBatches,
	runAiSubtitleSplitBatchStreaming: aiSplitMocks.run,
	validateAiSubtitleSplitBatchResult: aiSplitMocks.validate,
	applyAiSubtitleSplitValidationSuccess: aiSplitMocks.apply
}));
vi.mock('$lib/services/ai/AdvancedAITrimming', () => ({
	buildAdvancedTrimVerseCandidates: aiTrimMocks.buildCandidates,
	buildAdvancedTrimBatches: aiTrimMocks.buildBatches,
	runAdvancedTrimBatchStreaming: aiTrimMocks.run,
	validateAdvancedTrimBatchResult: aiTrimMocks.validate,
	applyAdvancedTrimValidationSuccess: aiTrimMocks.apply
}));

import {
	Batch,
	createDefaultBatchSegmentationState,
	createDefaultBatchTranslationState,
	createDefaultBatchExportState,
	createDefaultBatchStyleState,
	type BatchProjectItem
} from '$lib/classes/project/Batch';
import { Edition } from '$lib/classes/translations/Edition';
import { type Project } from '$lib/classes/project/Project';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	BATCH_TRANSLATION_CONCURRENCY,
	BatchTranslationService,
	reconcileBatchTranslations,
	synchronizeBatchTranslationEditorFilters,
	synchronizeBatchTranslationEditorVisibility,
	type BatchTranslationQueueProgress
} from '$lib/services/batch/BatchTranslationService';

const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
const secondEdition = new Edition(
	'key-2',
	'edition-2',
	'Author 2',
	'French',
	'ltr',
	'',
	'',
	'',
	''
);
const aiSettings = {
	analysisBatchSize: 100,
	projectTranslationBatchWords: 650,
	projectTranslationIslamicTerms: 'both' as const,
	projectTranslationReasoningMode: 'auto' as const,
	openAiApiKey: 'key',
	textAiApiEndpoint: 'https://example.com',
	advancedTrimModel: 'model',
	advancedTrimReasoningEffort: 'none' as const,
	advancedAlsoAskReviewed: false,
	aiBoldCustomNote: '',
	aiWbwTranslationCustomNote: '',
	activeModalTab: 'advanced' as const
};

/**
 * Construit une ligne Batch prête pour les traductions.
 * @param {number} id Identifiant et ordre du projet.
 * @returns {BatchProjectItem} Ligne validée côté segmentation.
 */
function createItem(id: number): BatchProjectItem {
	const item: BatchProjectItem = {
		order: id,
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
	item.segmentation.status = 'auto_verified';
	return item;
}

/**
 * Construit un projet dont les opérations de traduction sont observables.
 * @param {number} id Identifiant du projet.
 * @param {() => Promise<void>} waitForDownload Barrière simulant le téléchargement.
 * @returns {Project} Projet project-scoped de test.
 */
function createProject(id: number, waitForDownload: () => Promise<void>): Project {
	const projectTranslation = {
		addedTranslationEditions: [],
		getAllProjectSubtitlesTranslationsForProject: vi.fn(async () => {
			await waitForDownload();
			return { '1:1': 'Text' };
		}),
		addTranslationToProject: vi.fn(async (_project: Project, selectedEdition: Edition) => {
			projectTranslation.addedTranslationEditions.push(selectedEdition as never);
			return true;
		}),
		updateProjectPercentage: vi.fn()
	};
	return {
		detail: { id },
		content: {
			projectTranslation,
			timeline: { getSubtitleTrack: () => ({ locked: false }), translations: {} }
		},
		save: vi.fn(async () => undefined)
	} as unknown as Project;
}

describe('BatchTranslationService', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});
	beforeEach(() => {
		vi.clearAllMocks();
		batchMocks.save.mockResolvedValue(undefined);
		projectMocks.saveAndIndex.mockResolvedValue(undefined);
		globalState.currentProject = null;
		globalState.userProjectsDetails = [];
		translationMocks.getClips.mockReturnValue([{}]);
		translationMocks.getCounts.mockReturnValue({
			total: 1,
			complete: 0,
			pending: 1,
			fetched: 0,
			toReview: 1,
			errors: 0
		});
		aiSplitMocks.buildCandidates.mockResolvedValue([]);
		aiSplitMocks.buildBatches.mockReturnValue([]);
		aiTrimMocks.buildCandidates.mockReturnValue([]);
		aiTrimMocks.buildBatches.mockReturnValue([]);
	});

	it('discards stale batch visibility and groups exclusive changes on the target project', async () => {
		globalState.currentProject = createProject(1, async () => {});
		const project = globalState.currentProject!;
		const { history } = getProjectSession(project);
		const editions = project.content.projectTranslation.addedTranslationEditions;
		editions.push(
			new Edition('a', 'first', 'First', 'English', 'ltr', '', '', '', '', true),
			new Edition('b', 'second', 'Second', 'French', 'ltr', '', '', '', '', false)
		);
		batchMocks.load.mockResolvedValue(new Batch('Batch', [createItem(1)], 10));
		const pending = synchronizeBatchTranslationEditorVisibility(10, 'second', true, true, project);
		expect(history.inTransaction).toBe(false);
		history.track('rename', () => {
			project.detail.name = 'Edited';
		});
		await pending;
		expect(projectMocks.save).not.toHaveBeenCalled();
		expect(editions.map((item) => item.showInTranslationsEditor)).toEqual([true, false]);
		await synchronizeBatchTranslationEditorVisibility(10, 'second', true, true, project);
		expect(editions.map((item) => item.showInTranslationsEditor)).toEqual([false, true]);
		expect(history.undo()).toBe(true);
		expect(editions.map((item) => item.showInTranslationsEditor)).toEqual([true, false]);
		expect(project.detail.name).toBe('Edited');
	});

	it('synchronizes translation visibility and filters across the batch', async () => {
		const items = [createItem(1), createItem(2)];
		const projects = new Map(
			items.map((item) => [
				item.projectId,
				{
					detail: { id: item.projectId },
					content: {
						projectTranslation: {
							addedTranslationEditions: [
								new Edition('a', 'first', 'First', 'English', 'ltr', '', '', '', '', true),
								new Edition('b', 'second', 'Second', 'French', 'ltr', '', '', '', '', false)
							]
						}
					},
					projectEditorState: {
						translationsEditor: {
							filters: { reviewed: false, error: true },
							searchQuery: '',
							onlyShowOverlappingSubtitles: false
						}
					}
				} as unknown as Project
			])
		);
		batchMocks.load.mockResolvedValue(new Batch('Batch', items, 10));
		projectMocks.load.mockImplementation(async (id: number) => projects.get(id));

		await synchronizeBatchTranslationEditorVisibility(10, 'second', true, true);

		for (const project of projects.values()) {
			expect(
				project.content.projectTranslation.addedTranslationEditions.map((item) => [
					item.name,
					item.showInTranslationsEditor
				])
			).toEqual([
				['first', false],
				['second', true]
			]);
		}
		expect(projectMocks.save).toHaveBeenCalledTimes(2);

		await synchronizeBatchTranslationEditorVisibility(10, 'first', true);

		for (const project of projects.values()) {
			expect(
				project.content.projectTranslation.addedTranslationEditions.map(
					(item) => item.showInTranslationsEditor
				)
			).toEqual([true, true]);
		}
		expect(projectMocks.save).toHaveBeenCalledTimes(4);

		const sourceProject = projects.get(1)!;
		const stale = synchronizeBatchTranslationEditorFilters(10, sourceProject);
		sourceProject.projectEditorState.translationsEditor.filters.reviewed = true;
		await stale;
		expect(sourceProject.projectEditorState.translationsEditor.filters.reviewed).toBe(true);
		expect(projectMocks.save).toHaveBeenCalledTimes(4);
		sourceProject.projectEditorState.translationsEditor.rangeFilter = 'manual';
		sourceProject.projectEditorState.translationsEditor.editionFilter = 'second';
		sourceProject.projectEditorState.translationsEditor.searchQuery = '1:2';
		sourceProject.projectEditorState.translationsEditor.onlyShowOverlappingSubtitles = true;
		await synchronizeBatchTranslationEditorFilters(10, sourceProject);

		for (const project of projects.values()) {
			expect(project.projectEditorState.translationsEditor.filters).toEqual({
				reviewed: true,
				error: true
			});
			expect(project.projectEditorState.translationsEditor.searchQuery).toBe('1:2');
			expect(project.projectEditorState.translationsEditor.rangeFilter).toBe('manual');
			expect(project.projectEditorState.translationsEditor.editionFilter).toBe('second');
			expect(project.projectEditorState.translationsEditor.onlyShowOverlappingSubtitles).toBe(true);
		}
		expect(projectMocks.save).toHaveBeenCalledTimes(6);
	});

	it('does not replace an edition edited while its replacement was downloading', async () => {
		const item = createItem(1);
		const project = createProject(1, async () => {
			getProjectSession(project).history.track('manual correction', () => {
				project.content.projectTranslation.versesTranslations[edition.name]['1:1'] = 'Corrected';
			});
		});
		const catalog = project.content.projectTranslation;
		catalog.addedTranslationEditions.push(edition);
		catalog.versesTranslations = { [edition.name]: { '1:1': 'Original' } };
		projectMocks.load.mockResolvedValue(project);
		const result = await new BatchTranslationService().addEditions(
			new Batch('Batch', [item], 10),
			[item],
			[edition],
			false
		);
		expect(catalog.versesTranslations[edition.name]['1:1']).toBe('Corrected');
		expect(catalog.addTranslationToProject).not.toHaveBeenCalled();
		expect(projectMocks.saveAndIndex).not.toHaveBeenCalled();
		expect(result).toEqual({ completed: 0, failed: 1, skipped: 0 });
	});

	it('saves the next edition after a transient manifest write failure', async () => {
		const items = [createItem(1), createItem(2)];
		projectMocks.load.mockImplementation(async (id: number) =>
			createProject(id, async () => undefined)
		);
		let saved: string[] = [];
		batchMocks.save
			.mockRejectedValueOnce(new Error('manifest locked'))
			.mockImplementation(async () => {
				saved = items.map((item) => item.translations[edition.name].status);
				return undefined;
			});
		const result = await new BatchTranslationService().addEditions(
			new Batch('Batch', items, 10),
			items,
			[edition]
		);
		expect(result).toEqual({ completed: 1, failed: 1, skipped: 0 });
		expect(saved).toEqual(['failed', 'ready_to_fetch']);
		expect(items[0].translations[edition.name].error).toContain('manifest locked');
	});

	it('limits addition to three projects and never changes the current project', async () => {
		let active = 0;
		let maximumActive = 0;
		const waitForDownload = async (): Promise<void> => {
			active++;
			maximumActive = Math.max(maximumActive, active);
			await new Promise((resolve) => setTimeout(resolve, 5));
			active--;
		};
		const items = Array.from({ length: 6 }, (_, index) => createItem(index + 1));
		const projects = new Map(
			items.map((item) => [item.projectId, createProject(item.projectId, waitForDownload)])
		);
		projectMocks.load.mockImplementation(async (id: number) => projects.get(id));
		const currentProject = { detail: { id: 999 } } as Project;
		globalState.currentProject = currentProject;

		const result = await new BatchTranslationService().addEditions(
			new Batch('Batch', items, 10),
			items,
			[edition, secondEdition]
		);

		expect(BATCH_TRANSLATION_CONCURRENCY).toBe(3);
		expect(maximumActive).toBe(3);
		expect(globalState.currentProject).toBe(currentProject);
		expect(globalState.userProjectsDetails).toEqual([]);
		expect(
			[...new Set(projectMocks.saveAndIndex.mock.calls.map(([p]) => p.detail.id))].sort()
		).toEqual([1, 2, 3, 4, 5, 6]);
		expect(result).toEqual({ completed: 12, failed: 0, skipped: 0 });
		expect(items.every((item) => item.translations[edition.name].status === 'ready_to_fetch')).toBe(
			true
		);
		expect(
			items.every((item) => item.translations[secondEdition.name].status === 'ready_to_fetch')
		).toBe(true);
		for (const project of projects.values()) {
			expect(project.content.projectTranslation.addTranslationToProject).toHaveBeenCalledWith(
				project,
				expect.objectContaining({ name: edition.name }),
				{ '1:1': 'Text' },
				{ replaceExisting: false }
			);
			expect(
				projectMocks.saveAndIndex.mock.calls.filter(([target]) => target === project)
			).toHaveLength(2);
		}
	});

	it('continues after an individual error and classifies full verses as auto verified', async () => {
		const items = [createItem(1), createItem(2)];
		const completeProject = createProject(1, async () => undefined);
		const failedProject = createProject(2, async () => {
			throw new Error('download failed');
		});
		projectMocks.load.mockImplementation(async (id: number) =>
			id === 1 ? completeProject : failedProject
		);
		translationMocks.getCounts.mockReturnValue({
			total: 1,
			complete: 1,
			pending: 0,
			fetched: 0,
			toReview: 0,
			errors: 0
		});

		const result = await new BatchTranslationService().addEditions(
			new Batch('Batch', items, 10),
			items,
			[edition]
		);

		expect(result).toEqual({ completed: 1, failed: 1, skipped: 0 });
		expect(items[0].translations[edition.name].status).toBe('auto_verified');
		expect(items[1].translations[edition.name].status).toBe('failed');
	});

	it('adds editions as segmentations finish out of order and skips failures', async () => {
		const items = [1, 2, 3, 4, 5].map(createItem);
		const batch = new Batch('Batch', items, 10);
		const flow = new BatchWorkspaceWorkflow(batch);
		flow.begin('segmentation', [1, 2, 3, 4]);
		flow.begin('addEdition', [1, 2, 3, 4, 5]);
		projectMocks.load.mockImplementation(async (id: number) => createProject(id, async () => {}));
		try {
			const pending = new BatchTranslationService().addEditions(batch, items, [edition]);
			await vi.waitFor(() => expect(flow.canOpen(5)).toBe(true));
			expect(projectMocks.load.mock.calls).toEqual([[5]]);
			items[3].segmentation.status = 'needs_review';
			flow.release('segmentation', 4);
			await vi.waitFor(() => expect(flow.canOpen(4)).toBe(true));
			expect(projectMocks.load.mock.calls).toEqual([[5], [4]]);
			expect(items[3].segmentation.status).toBe('needs_review');
			items[0].segmentation.status = 'failed';
			flow.finish('segmentation');
			expect(await pending).toEqual({ completed: 4, failed: 0, skipped: 1 });
			expect(projectMocks.load).not.toHaveBeenCalledWith(1);
			expect(flow.canOpen(1)).toBe(true);
		} finally {
			flow.finish('segmentation');
			flow.finish('addEdition');
		}
	});

	it('skips an edition already present by default', async () => {
		const item = createItem(1);
		const project = createProject(1, async () => undefined);
		project.content.projectTranslation.addedTranslationEditions.push(edition);
		projectMocks.load.mockResolvedValue(project);

		const result = await new BatchTranslationService().addEditions(
			new Batch('Batch', [item], 10),
			[item],
			[edition]
		);

		expect(result).toEqual({ completed: 0, failed: 0, skipped: 1 });
		expect(project.content.projectTranslation.addTranslationToProject).not.toHaveBeenCalled();
		expect(item.translations.edition.status).toBe('ready_to_fetch');
	});

	it('counts every edition when a project is ineligible or has no subtitles', async () => {
		const ineligibleItem = createItem(1);
		ineligibleItem.segmentation.status = 'not_started';
		const emptyItem = createItem(2);
		projectMocks.load.mockResolvedValue(createProject(2, async () => undefined));
		translationMocks.getClips.mockReturnValue([]);

		const result = await new BatchTranslationService().addEditions(
			new Batch('Batch', [ineligibleItem, emptyItem], 10),
			[ineligibleItem, emptyItem],
			[edition, secondEdition]
		);

		expect(result).toEqual({ completed: 0, failed: 0, skipped: 4 });
	});

	it('counts only still unresolved editions as failed after a partial project error', async () => {
		const item = createItem(1);
		const project = createProject(1, async () => undefined);
		vi.mocked(project.content.projectTranslation.getAllProjectSubtitlesTranslationsForProject)
			.mockResolvedValueOnce({ '1:1': 'Text' })
			.mockRejectedValueOnce(new Error('download failed'));
		projectMocks.load.mockResolvedValue(project);

		const result = await new BatchTranslationService().addEditions(
			new Batch('Batch', [item], 10),
			[item],
			[edition, secondEdition]
		);

		expect(result).toEqual({ completed: 1, failed: 1, skipped: 0 });
		expect(item.translations[edition.name].status).toBe('ready_to_fetch');
		expect(item.translations[secondEdition.name].status).toBe('failed');
	});

	it('counts every unresolved edition when loading a project fails', async () => {
		const item = createItem(1);
		projectMocks.load.mockRejectedValue(new Error('project load failed'));

		const result = await new BatchTranslationService().addEditions(
			new Batch('Batch', [item], 10),
			[item],
			[edition, secondEdition]
		);

		expect(result).toEqual({ completed: 0, failed: 2, skipped: 0 });
		expect(item.translations[edition.name].status).toBe('failed');
		expect(item.translations[secondEdition.name].status).toBe('failed');
	});

	it('classifies each project after an edition-scoped fetch', async () => {
		const items = [createItem(1), createItem(2)];
		for (const item of items) {
			item.translations.edition = {
				editionName: 'edition',
				editionAuthor: 'Author',
				editionLanguage: 'English',
				status: 'ready_to_fetch',
				progress: 100,
				error: null,
				review: { total: 1, complete: 0, pending: 1, fetched: 0, toReview: 1, errors: 0 },
				addedAt: new Date(),
				fetchedAt: null,
				completedAt: null
			};
		}
		const projects = items.map((item) => createProject(item.projectId, async () => undefined));
		for (const project of projects) {
			project.content.projectTranslation.addedTranslationEditions.push(edition);
		}
		projectMocks.load.mockImplementation(async (id: number) => projects[id - 1]);
		translationMocks.fetch.mockImplementation(
			async ({ targetProject }: { targetProject: Project }) => {
				const pending = targetProject.detail.id === 1 ? 0 : 1;
				return {
					fetched: pending === 0 ? 1 : 0,
					review: {
						total: 1,
						complete: 1 - pending,
						pending,
						fetched: 1 - pending,
						toReview: pending,
						errors: 0
					}
				};
			}
		);

		await new BatchTranslationService().fetchEdition(
			new Batch('Batch', items, 10),
			items,
			'edition'
		);

		expect(items[0].translations.edition.status).toBe('auto_verified');
		expect(items[1].translations.edition.status).toBe('needs_review');
	});

	it.each(['split', 'trim', 'fetch'])(
		'preserves pending review after a failed %s save while another project succeeds',
		async (operation) => {
			vi.spyOn(console, 'info').mockImplementation(() => undefined);
			vi.spyOn(console, 'error').mockImplementation(() => undefined);
			const items = [createItem(1), createItem(2)];
			const batch = new Batch('Batch', items, 10);
			for (const item of items) {
				const state = createDefaultBatchTranslationState({
					editionName: edition.name,
					editionAuthor: edition.author,
					editionLanguage: edition.language
				});
				state.status = 'needs_review';
				state.review = { total: 1, complete: 0, pending: 1, fetched: 0, toReview: 1, errors: 0 };
				item.translations[edition.name] = state;
			}
			projectMocks.load.mockImplementation(async (id: number) => {
				const project = createProject(id, async () => undefined);
				project.content.projectTranslation.addedTranslationEditions.push(edition);
				return project;
			});
			const review = { total: 1, complete: 1, pending: 0, fetched: 1, toReview: 0, errors: 0 };
			translationMocks.getCounts.mockReturnValue(review);
			translationMocks.fetch.mockResolvedValue({ fetched: 1, review });
			aiSplitMocks.buildCandidates.mockResolvedValue([{}]);
			aiSplitMocks.buildBatches.mockReturnValue([{ request: {}, segments: [{}] }]);
			aiSplitMocks.run.mockResolvedValue({ parsed: {} });
			aiSplitMocks.validate.mockReturnValue({ validSegments: [{}], errors: [] });
			aiSplitMocks.apply.mockResolvedValue({ appliedSplits: 1, errors: [] });
			aiTrimMocks.buildCandidates.mockReturnValue([{}]);
			aiTrimMocks.buildBatches.mockReturnValue([{ request: {}, verses: [{}] }]);
			aiTrimMocks.run.mockResolvedValue({ parsed: {} });
			aiTrimMocks.validate.mockReturnValue({ validVerses: [{}], errors: [] });
			aiTrimMocks.apply.mockReturnValue({ appliedSegments: 1, errors: [] });
			projectMocks.saveAndIndex.mockImplementation(async (project) => {
				if (project.detail.id === 1) throw new Error('disk full');
				return undefined;
			});
			const published: number[] = [];
			batchMocks.save.mockImplementation(async () => {
				const reopened = Batch.fromJSON<Batch>(JSON.parse(JSON.stringify(batch.toJSON())));
				published.push(reopened.projects[0].translations[edition.name].review.pending);
				return undefined;
			});
			const service = new BatchTranslationService();
			const result =
				operation === 'split'
					? await service.aiSplitLongSubtitles(batch, items, 5, aiSettings)
					: operation === 'trim'
						? await service.aiTrimEdition(batch, items, edition.name, aiSettings)
						: await service.fetchEdition(batch, items, edition.name);
			expect(result).toEqual({ completed: 1, failed: 1, skipped: 0 });
			expect(items[1].translations[edition.name].status).toBe('auto_verified');
			expect(published.length).toBeGreaterThan(0);
			expect(new Set(published)).toEqual(new Set([1]));
			expect(items[0].translations[edition.name].completedAt).toBeNull();
			expect(items[0].translations[edition.name].status).toBe(
				operation === 'fetch' ? 'failed' : 'needs_review'
			);
		}
	);

	it.each([false, true])('AI-splits eligible projects using community=%s', async (community) => {
		vi.stubGlobal('localStorage', { getItem: () => '1' });
		const request = vi
			.spyOn(ManualAiSession.prototype, 'requestAll')
			.mockImplementation(async (_, requests) => [requests[0].validate({ s: [] })]);
		const items = [createItem(1), createItem(2)];
		const projects = items.map((item) => createProject(item.projectId, async () => undefined));
		projectMocks.load.mockImplementation(async (id: number) => projects[id - 1]);
		aiSplitMocks.buildCandidates.mockImplementation(async (_maxWords: number, project: Project) =>
			project.detail.id === 1 ? [{ segmentIndex: 0 }] : []
		);
		const splitBatch = { request: { s: [] }, segments: [{ segmentIndex: 0 }] };
		aiSplitMocks.buildBatches.mockReturnValue([splitBatch]);
		aiSplitMocks.run.mockResolvedValue({ parsed: { s: [] } });
		aiSplitMocks.validate.mockReturnValue({ validSegments: [{}], errors: [] });
		aiSplitMocks.apply.mockResolvedValue({
			appliedSegments: 1,
			appliedSplits: 1,
			erroredSegments: 0,
			errors: []
		});
		const currentProject = { detail: { id: 999 } } as Project;
		globalState.currentProject = currentProject;

		const result = await new BatchTranslationService().aiSplitLongSubtitles(
			new Batch('Batch', items, 10),
			items,
			5,
			community ? { ...aiSettings, openAiApiKey: '', textAiApiEndpoint: '' } : aiSettings,
			community
		);

		expect(aiSplitMocks.run).toHaveBeenCalledTimes(community ? 0 : 1);
		expect(request).toHaveBeenCalledTimes(community ? 1 : 0);
		if (community) expect(request.mock.calls[0][0]).toBe('subtitle_split');
		expect(result).toEqual({ completed: 1, failed: 0, skipped: 1 });
		expect(aiSplitMocks.apply).toHaveBeenCalledWith([{}], projects[0]);
		expect(projectMocks.saveAndIndex).toHaveBeenCalledExactlyOnceWith(projects[0]);
		expect(projectMocks.saveAndIndex).not.toHaveBeenCalledWith(projects[1]);
		expect(globalState.currentProject).toBe(currentProject);
	});

	it.each([false, true])('queues 114 community projects with a hard limit=%s', async (limited) => {
		vi.stubGlobal('localStorage', { getItem: () => '1' });
		vi.spyOn(console, 'info').mockImplementation(() => undefined);
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const items = Array.from({ length: 114 }, (_, i) => createItem(i + 1));
		for (const item of items) {
			item.translations.edition = createDefaultBatchTranslationState({
				editionName: edition.name,
				editionAuthor: edition.author,
				editionLanguage: edition.language
			});
		}
		projectMocks.load.mockImplementation(async (id: number) => {
			const project = createProject(id, async () => undefined);
			project.content.projectTranslation.addedTranslationEditions.push(edition);
			return project;
		});
		const verses = [{ verseKey: '1:1', segments: [] }];
		aiTrimMocks.buildCandidates.mockImplementation((_, __, project) =>
			project.detail.id <= 32 ? [] : verses
		);
		aiTrimMocks.buildBatches.mockReturnValue([{ request: { verses }, verses }]);
		aiTrimMocks.apply.mockReturnValue({ appliedSegments: 1, errors: [] });
		let peak = 0;
		const request = vi
			.spyOn(ManualAiSession.prototype, 'requestAll')
			.mockImplementation(async () => {
				if (limited) throw new CommunityLimit('quota');
				return [{ validVerses: [{ candidate: verses[0] }], errors: [] }];
			});
		const result = await new BatchTranslationService({
			onProgress: ({ active }) => (peak = Math.max(peak, active))
		}).aiTrimEdition(new Batch('Batch', items, 10), items, edition.name, aiSettings, true);
		expect(peak).toBe(2);
		if (limited) {
			expect(request.mock.calls.length).toBeLessThanOrEqual(2);
			expect(result.interruption).toBe('quota');
			expect(result.skipped + result.failed).toBe(114);
		} else {
			expect(result).toEqual({ completed: 82, failed: 0, skipped: 32 });
			expect(projectMocks.saveAndIndex).toHaveBeenCalledTimes(82);
		}
	});

	it.each([false, true])('AI-trims the selected edition using community=%s', async (community) => {
		vi.stubGlobal('localStorage', { getItem: () => '1' });
		const request = vi
			.spyOn(ManualAiSession.prototype, 'requestAll')
			.mockImplementation(async (_, requests) => [requests[0].validate({ verses: [] })]);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const items = [createItem(1), createItem(2)];
		items[0].translations.edition = {
			editionName: edition.name,
			editionAuthor: edition.author,
			editionLanguage: edition.language,
			status: 'needs_review',
			progress: 100,
			error: null,
			review: { total: 1, complete: 0, pending: 1, fetched: 0, toReview: 1, errors: 0 },
			addedAt: new Date(),
			fetchedAt: null,
			completedAt: null
		};
		const projects = items.map((item) => createProject(item.projectId, async () => undefined));
		projects[0].content.projectTranslation.addedTranslationEditions.push(edition);
		projectMocks.load.mockImplementation(async (id: number) => projects[id - 1]);
		aiTrimMocks.buildCandidates.mockReturnValue([{ verseKey: '1:1', segments: [] }]);
		const trimBatch = { request: { verses: [] }, verses: [{ verseKey: '1:1', segments: [] }] };
		aiTrimMocks.buildBatches.mockReturnValue([trimBatch]);
		aiTrimMocks.run.mockResolvedValue({ parsed: { verses: [] } });
		aiTrimMocks.validate.mockReturnValue({
			validVerses: [{ candidate: trimBatch.verses[0] }],
			errors: []
		});
		aiTrimMocks.apply.mockReturnValue({
			appliedSegments: 1,
			alignedSegments: 0,
			erroredSegments: 1,
			alignedVerses: 0,
			erroredVerses: 1,
			errors: ['The segment requires review.']
		});
		const currentProject = { detail: { id: 999 } } as Project;
		globalState.currentProject = currentProject;

		const result = await new BatchTranslationService().aiTrimEdition(
			new Batch('Batch', items, 10),
			items,
			edition.name,
			community ? { ...aiSettings, openAiApiKey: '', textAiApiEndpoint: '' } : aiSettings,
			community
		);

		expect(aiTrimMocks.run).toHaveBeenCalledTimes(community ? 0 : 1);
		expect(request).toHaveBeenCalledTimes(community ? 1 : 0);
		if (community) expect(request.mock.calls[0][0]).toBe('translation_trim');
		expect(result).toEqual({ completed: 1, failed: 0, skipped: 1 });
		expect(aiTrimMocks.apply).toHaveBeenCalledWith(
			edition,
			[{ candidate: trimBatch.verses[0] }],
			projects[0]
		);
		expect(items[0].translations.edition.status).toBe('needs_review');
		expect(items[0].translations.edition.error).toBeNull();
		expect(warn).toHaveBeenCalledWith(
			'[Batch AI Trim] Segments require review',
			expect.objectContaining({ projectId: 1, warnings: ['The segment requires review.'] })
		);
		expect(projectMocks.saveAndIndex).toHaveBeenCalledExactlyOnceWith(projects[0]);
		expect(projectMocks.saveAndIndex).not.toHaveBeenCalledWith(projects[1]);
		expect(globalState.currentProject).toBe(currentProject);
		warn.mockRestore();
	});

	it('reconciles a stale ready-to-fetch state when every translation is complete', async () => {
		const item = createItem(1);
		item.translations.edition = {
			editionName: edition.name,
			editionAuthor: edition.author,
			editionLanguage: edition.language,
			status: 'ready_to_fetch',
			progress: 100,
			error: null,
			review: { total: 5, complete: 3, pending: 2, fetched: 3, toReview: 2, errors: 0 },
			addedAt: new Date(),
			fetchedAt: null,
			completedAt: null
		};
		const project = createProject(1, async () => undefined);
		project.content.projectTranslation.addedTranslationEditions.push(edition);
		projectMocks.load.mockResolvedValue(project);
		translationMocks.getCounts.mockReturnValue({
			total: 5,
			complete: 5,
			pending: 0,
			fetched: 3,
			toReview: 0,
			errors: 0
		});
		const batch = new Batch('Batch', [item], 10);

		expect(await reconcileBatchTranslations(batch)).toBe(true);

		expect(item.translations.edition.status).toBe('auto_verified');
		expect(item.translations.edition.review.pending).toBe(0);
		expect(item.translations.edition.completedAt).toBeInstanceOf(Date);
		expect(batchMocks.save).toHaveBeenCalledWith(batch);
	});

	it('refills free fetch workers immediately and reports their aggregate progress', async () => {
		const items = Array.from({ length: 4 }, (_, index) => createItem(index + 1));
		for (const item of items) {
			item.translations.edition = {
				editionName: 'edition',
				editionAuthor: 'Author',
				editionLanguage: 'English',
				status: 'ready_to_fetch',
				progress: 100,
				error: null,
				review: { total: 1, complete: 0, pending: 1, fetched: 0, toReview: 1, errors: 0 },
				addedAt: new Date(),
				fetchedAt: null,
				completedAt: null
			};
		}
		const projects = items.map((item) => createProject(item.projectId, async () => undefined));
		for (const project of projects) {
			project.content.projectTranslation.addedTranslationEditions.push(edition);
		}
		projectMocks.load.mockImplementation(async (id: number) => projects[id - 1]);
		const started: number[] = [];
		const release = new Map<number, () => void>();
		translationMocks.fetch.mockImplementation(
			({
				targetProject,
				onProgress
			}: {
				targetProject: Project;
				onProgress?: (progress: number) => void;
			}) => {
				started.push(targetProject.detail.id);
				onProgress?.(50);
				return new Promise((resolve) => {
					release.set(targetProject.detail.id, () =>
						resolve({
							fetched: 1,
							review: {
								total: 1,
								complete: 1,
								pending: 0,
								fetched: 1,
								toReview: 0,
								errors: 0
							}
						})
					);
				});
			}
		);
		const progress: BatchTranslationQueueProgress[] = [];
		const run = new BatchTranslationService({
			onProgress: (value) => progress.push(value)
		}).fetchEdition(new Batch('Batch', items, 10), items, 'edition');

		await vi.waitFor(() => expect(started).toEqual([1, 2, 3]));
		release.get(1)!();
		await vi.waitFor(() => expect(started).toEqual([1, 2, 3, 4]));
		for (const id of [2, 3, 4]) release.get(id)!();
		await run;

		expect(progress.some((value) => value.active === 3 && value.progress > 0)).toBe(true);
		expect(progress.at(-1)).toMatchObject({
			active: 0,
			completed: 4,
			remaining: 0,
			progress: 100,
			total: 4
		});
	});
});
