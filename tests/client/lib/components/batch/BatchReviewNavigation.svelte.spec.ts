import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';

const batchMocks = vi.hoisted(() => ({ load: vi.fn() }));
const navigationMocks = vi.hoisted(() => ({
	navigate: vi.fn(async () => undefined),
	remove: vi.fn(async () => undefined),
	leave: vi.fn(async () => undefined)
}));
const modalMocks = vi.hoisted(() => ({ confirm: vi.fn(async () => true) }));

vi.mock('$lib/services/batch/BatchService', () => ({ BatchService: batchMocks }));
vi.mock('$lib/services/batch/BatchReviewNavigationService', () => ({
	orderedReview: (batch: Batch) => batch.projects,
	navigateBatchReview: navigationMocks.navigate,
	deleteCurrentBatchReviewProject: navigationMocks.remove,
	leaveBatchReview: navigationMocks.leave
}));
vi.mock('$lib/components/modals/ModalManager', () => ({
	default: { confirmModal: modalMocks.confirm }
}));
vi.mock('$lib/services/batch/BatchSegmentationReview', () => ({
	getBatchSegmentationReviewCounts: () => ({ pending: 1, lowConfidence: 1, coverage: 0 })
}));

import {
	Batch,
	createDefaultBatchSegmentationState,
	createDefaultBatchExportState,
	createDefaultBatchStyleState,
	type BatchProjectItem
} from '$lib/classes/project/Batch';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { type Project } from '$lib/classes/project/Project';
import BatchReviewNavigation from '$lib/components/batch/BatchReviewNavigation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

/**
 * Construit une ligne signalée pour la navigation visuelle.
 * @param {number} id Identifiant du projet.
 * @param {number} order Position dans le Batch.
 * @returns {BatchProjectItem} Ligne signalée.
 */
function createItem(id: number, order: number): BatchProjectItem {
	const item = {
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
	} satisfies BatchProjectItem;
	item.segmentation.status = 'needs_review';
	return item;
}

describe('BatchReviewNavigation', () => {
	afterEach(() => {
		cleanup();
		globalState.currentProject = null;
		globalState.shared.batchReview.active = false;
		globalState.shared.batchReview.scope = 'flagged';
		globalState.shared.batchReview.batchId = null;
		globalState.shared.batchReview.currentProjectId = null;
		globalState.shared.batchReview.isNavigating = false;
		vi.clearAllMocks();
	});

	test('shows the current flagged position and locks navigation while loading', async () => {
		loadLocale('en');
		setLocale('en');
		batchMocks.load.mockResolvedValue(new Batch('Batch', [createItem(1, 1), createItem(4, 2)], 10));
		globalState.currentProject = {
			detail: { id: 1, batchId: 10, name: '058 — Al-Mujadilah' },
			projectEditorState: { currentTab: ProjectEditorTabs.SubtitlesEditor }
		} as unknown as Project;
		globalState.shared.batchReview.active = true;
		globalState.shared.batchReview.batchId = 10;
		globalState.shared.batchReview.currentProjectId = 1;

		const component = render(BatchReviewNavigation);
		await vi.waitFor(() => expect(component.container.textContent).toContain('1 / 2'));
		expect(component.container.textContent).toContain('058 — Al-Mujadilah');
		const buttons = component.container.querySelectorAll<HTMLButtonElement>(
			'button:not([aria-pressed])'
		);
		expect(buttons).toHaveLength(4);
		expect(buttons[0].disabled).toBe(false);
		expect(buttons[1].disabled).toBe(true);
		expect(buttons[2].disabled).toBe(false);
		expect(buttons[3].disabled).toBe(false);
		await buttons[3].click();
		await vi.waitFor(() => expect(navigationMocks.remove).toHaveBeenCalledOnce());
		expect(modalMocks.confirm).toHaveBeenCalledOnce();

		globalState.shared.batchReview.isNavigating = true;
		await vi.waitFor(() =>
			expect(Array.from(buttons).every((button) => button.disabled)).toBe(true)
		);
	});

	test('shows the position among all projects for a completed review stage', async () => {
		loadLocale('en');
		setLocale('en');
		const first = createItem(1, 1);
		const second = createItem(4, 2);
		first.segmentation.status = 'manually_verified';
		second.segmentation.status = 'manually_verified';
		const batch = new Batch('Batch', [first, second], 10);
		batch.selectedProjectIds = [1];
		batchMocks.load.mockResolvedValue(batch);
		globalState.currentProject = {
			detail: { id: 4, batchId: 10, name: 'Project 4' },
			projectEditorState: { currentTab: ProjectEditorTabs.SubtitlesEditor }
		} as unknown as Project;
		globalState.shared.batchReview.active = true;
		globalState.shared.batchReview.scope = 'batch';
		globalState.shared.batchReview.batchId = 10;
		globalState.shared.batchReview.currentProjectId = 4;

		const component = render(BatchReviewNavigation);
		await vi.waitFor(() => expect(component.container.textContent).toContain('2 / 2'));
		const buttons = component.container.querySelectorAll<HTMLButtonElement>(
			'button:not([aria-pressed])'
		);
		expect(buttons[1].disabled).toBe(false);
		expect(buttons[2].disabled).toBe(true);
		const scopes = component.container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]');
		expect(scopes).toHaveLength(3);
		expect(scopes[1].disabled).toBe(true);
		scopes[2].click();
		expect(globalState.shared.batchReview.writeScope).toBe('entireScope');
		scopes[0].click();
		expect(globalState.shared.batchReview.writeScope).toBe('onlyHere');
	});
});
