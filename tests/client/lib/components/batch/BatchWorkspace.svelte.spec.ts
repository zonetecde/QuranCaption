import { Edition } from '$lib/classes/translations/Edition';
import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
import { chooseOption } from '../select';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';

const library = vi.hoisted(() => ({ listCommunityPresets: vi.fn(), download: vi.fn() }));
vi.mock('$lib/services/styles/StylePresetLibraryService', () => ({
	listCommunityPresets: library.listCommunityPresets
}));
vi.mock('$lib/components/projectEditor/tabs/styleEditor/presets/actions/communityActions', () => ({
	download: library.download
}));
const serviceMocks = vi.hoisted(() => ({
	load: vi.fn(),
	save: vi.fn(async () => undefined),
	normalizeInterruptedMedia: vi.fn(async () => false),
	normalizeInterruptedSegmentation: vi.fn(async () => false),
	loadUserBatchesDetails: vi.fn(async () => [])
}));
const projectServiceMocks = vi.hoisted(() => ({
	load: vi.fn(),
	needsReload: vi.fn().mockReturnValue(false)
}));
const segmentationMocks = vi.hoisted(() => ({
	inspect: vi.fn(),
	reconcile: vi.fn(async () => false),
	run: vi.fn(),
	onUpdate: null as ((...args: unknown[]) => void) | null
}));
const reviewNavigationMocks = vi.hoisted(() => ({
	open: vi.fn(async () => true),
	start: vi.fn()
}));
const translationMocks = vi.hoisted(() => ({
	reconcile: vi.fn(async () => false),
	synchronizeVisibility: vi.fn(async () => undefined),
	add: vi.fn(),
	fetch: vi.fn(),
	onUpdate: null as ((...args: unknown[]) => void) | null
}));
const globalActionMocks = vi.hoisted(() => ({
	inspectExports: vi.fn<(items: unknown[]) => Promise<unknown[]>>(async () => []),
	styleRun: vi.fn(),
	exportRun: vi.fn()
}));

vi.mock('$lib/services/batch/BatchService', () => ({ BatchService: serviceMocks }));
vi.mock('$lib/services/project/ProjectService', () => ({
	getProjectVideoDimensions: vi.fn(),
	ProjectService: projectServiceMocks
}));
vi.mock('$lib/services/batch/BatchSegmentationService', () => ({
	BatchSegmentationService: class {
		/**
		 * Conserve le callback UI fourni par le workspace.
		 * @param {{ onUpdate?: (...args: unknown[]) => void }} options Options du service simulé.
		 */
		constructor(options: { onUpdate?: (...args: unknown[]) => void }) {
			segmentationMocks.onUpdate = options.onUpdate ?? null;
		}

		/**
		 * Délègue l'exécution à la promesse contrôlée du test.
		 * @param {unknown[]} args Arguments transmis par le workspace.
		 * @returns {unknown} Promesse contrôlée du test.
		 */
		run(...args: unknown[]): unknown {
			return segmentationMocks.run(...args);
		}
	},
	inspectBatchSegmentationEligibility: segmentationMocks.inspect,
	reconcileBatchSegmentations: segmentationMocks.reconcile
}));
vi.mock('$lib/services/app/DiscordService', () => ({
	discordService: { setEditingState: vi.fn() }
}));
vi.mock('$lib/services/app/UserAttentionService', () => ({
	notifyLongTaskCompletion: vi.fn(async () => undefined)
}));
vi.mock('$lib/services/batch/BatchReviewNavigationService', () => ({
	openBatchReviewProject: reviewNavigationMocks.open,
	openBatchTranslationReviewProject: reviewNavigationMocks.open,
	startBatchReview: reviewNavigationMocks.start
}));
vi.mock('$lib/services/batch/BatchTranslationService', () => ({
	BatchTranslationService: class {
		/**
		 * Conserve le callback de traduction fourni par le workspace.
		 * @param {{ onUpdate?: (...args: unknown[]) => void }} options Options simulées.
		 */
		constructor(options: { onUpdate?: (...args: unknown[]) => void }) {
			translationMocks.onUpdate = options.onUpdate ?? null;
		}

		/** @returns {unknown} Résultat contrôlé du test. */
		addEditions(...args: unknown[]): unknown {
			return translationMocks.add(...args);
		}

		/** @returns {unknown} Résultat contrôlé du test. */
		fetchEdition(...args: unknown[]): unknown {
			return translationMocks.fetch(...args);
		}
	},
	reconcileBatchTranslations: translationMocks.reconcile,
	synchronizeBatchTranslationEditorVisibility: translationMocks.synchronizeVisibility
}));
vi.mock('$lib/services/QdcTranslationService', () => ({
	QdcTranslationService: { getAvailableTranslations: vi.fn(async () => ({})) }
}));
vi.mock('$lib/services/translations/TranslationFetchService', () => ({
	getProjectTranslationReviewCounts: vi.fn(),
	getProjectSubtitleClips: vi.fn(() => [])
}));
vi.mock('$lib/services/batch/BatchStyleService', () => ({
	setBatchBackground: vi.fn(),
	BatchStyleService: class {
		/** @param {unknown} _options Options simulées. */
		constructor(_options: unknown) {}

		/** @returns {unknown} Résultat contrôlé du test. */
		run(...args: unknown[]): unknown {
			return globalActionMocks.styleRun(...args);
		}
	}
}));
vi.mock('$lib/services/batch/BatchExportService', async (original) => ({
	...(await original<typeof import('$lib/services/batch/BatchExportService')>()),
	BatchExportService: class {
		/** @param {unknown} _options Options simulées. */
		constructor(_options: unknown) {}

		/** @returns {unknown} Résultat contrôlé du test. */
		run(...args: unknown[]): unknown {
			return globalActionMocks.exportRun(...args);
		}

		/** @returns {unknown} Résultat contrôlé du test. */
		runOperation(...args: unknown[]): unknown {
			return globalActionMocks.exportRun(...args);
		}
	},
	sanitizeBatchExportFileName: (s: string) => s,
	inspectBatchExportEligibility: globalActionMocks.inspectExports
}));
vi.mock('$lib/services/export/videoEncoding', async (original) => ({
	...(await original<typeof import('$lib/services/export/videoEncoding')>()),
	androidVideoFormats: vi.fn().mockResolvedValue(['h264', 'h265'])
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('svelte-5-french-toast', () => ({
	default: { success: vi.fn(), error: vi.fn() }
}));

import {
	Batch,
	createDefaultBatchSegmentationState,
	createDefaultBatchExportState,
	createDefaultBatchStyleState,
	createDefaultBatchTranslationState,
	type BatchProjectItem
} from '$lib/classes/project/Batch';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import BatchWorkspace from '$lib/components/batch/BatchWorkspace.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';

/**
 * Construit une ligne média pour le test du workspace.
 * @param {number} id Identifiant du projet.
 * @param {BatchProjectItem['media']['status']} status État média initial.
 * @param {BatchProjectItem['source']} source Source média.
 * @returns {BatchProjectItem} Ligne prête à afficher.
 */
function createProject(
	id: number,
	status: BatchProjectItem['media']['status'],
	source: BatchProjectItem['source']
): BatchProjectItem {
	return {
		order: id,
		projectId: id,
		projectName: `Project ${id}`,
		reciter: 'Reciter',
		source,
		media: {
			status,
			progress: status === 'failed' ? 64 : 0,
			error: status === 'failed' ? 'Import failed' : null,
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

import { open } from '@tauri-apps/plugin-dialog';
import ModalManager from '$lib/components/modals/ModalManager';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { tick } from 'svelte';
import { batchView } from '$lib/components/batch/batchView.svelte';
/** @param {Element} root Composant affiché. @param {string} group Famille. @param {string} action Commande. @returns {Promise<void>} Configuration ouverte. */
async function launch(root: Element, group: string, action: string): Promise<void> {
	if (!root.querySelector('[data-command="' + action + '"]')) {
		root.querySelector<HTMLButtonElement>('[data-group="' + group + '"]')!.click();
		await tick();
	}
	root.querySelector<HTMLButtonElement>('[data-command="' + action + '"]')!.click();
	await tick();
	root.querySelector<HTMLButtonElement>('.run')!.click();
	await tick();
}
describe('BatchWorkspace media import', () => {
	afterEach(() => {
		cleanup();
		batchView(null);
		globalState.currentBatchId = null;
		globalState.currentProject = null;
		globalState.currentPage = 'home';
		globalState.shared.batchTranslationEditionName = null;
		serviceMocks.load.mockReset();
		serviceMocks.save.mockClear();
		segmentationMocks.inspect.mockReset();
		segmentationMocks.run.mockReset();
		segmentationMocks.onUpdate = null;
		reviewNavigationMocks.open.mockClear();
		reviewNavigationMocks.start.mockClear();
		projectServiceMocks.load.mockReset();
		translationMocks.reconcile.mockClear();
		translationMocks.add.mockReset();
		translationMocks.fetch.mockReset();
		translationMocks.onUpdate = null;
		globalActionMocks.inspectExports.mockClear();
		globalActionMocks.styleRun.mockReset();
		globalActionMocks.exportRun.mockReset();
	});

	test.each(['recitation', 'speech'] as const)(
		'finds batch commands without running them in %s',
		async (kind) => {
			loadLocale('en');
			setLocale('en');
			const batch = new Batch(
				'Batch',
				[createProject(1, 'pending', { kind: 'file', value: 'sample.mp3' })],
				89
			);
			batch.kind = kind;
			globalState.currentBatchId = batch.id;
			globalState.currentPage = 'batch-workspace';
			globalState.userBatchDetails = [batch.toDetail()];
			globalState.settings = new Settings();
			serviceMocks.load.mockResolvedValue(batch);
			try {
				const { container } = render(BatchWorkspace);
				await vi.waitFor(() => expect(container.querySelector('[data-row]')).toBeTruthy());
				const { prepare, reveal, requirement } = await import(
					'$lib/components/shell/search/navigate'
				);
				const { entries } = prepare('en', false, false);
				const commands = entries.filter((d) => d.area === 'batch' && d.item && !requirement(d));
				expect(commands.length).toBeGreaterThan(20);
				const view = batchView(batch.id);
				const initial = view.action;
				for (const command of commands) {
					await reveal(command);
					expect(
						container.querySelector('[data-command="' + command.item + '"]')?.getAnimations()
							.length,
						command.id
					).toBeGreaterThan(0);
					expect(view.action).toBe(initial);
				}
				expect(segmentationMocks.run).not.toHaveBeenCalled();
				expect(globalActionMocks.exportRun).not.toHaveBeenCalled();
			} finally {
				globalState.userBatchDetails = [];
			}
		}
	);

	test.each([
		['recitation', 'subtitlesGroup', 'aiSplitLongSubtitles'],
		['recitation', 'translations', 'aiTrimTranslations'],
		['speech', 'subtitlesGroup', 'detectRefs']
	] as const)(
		'offers only automated text AI sources for %s / %s / %s',
		async (kind, group, action) => {
			loadLocale('en');
			setLocale('en');
			const batch = new Batch(
				'Batch',
				[createProject(1, 'pending', { kind: 'file', value: 'sample.mp3' })],
				89
			);
			batch.kind = kind;
			globalState.currentBatchId = batch.id;
			globalState.settings = new Settings();
			serviceMocks.load.mockResolvedValue(batch);
			const { container } = render(BatchWorkspace);
			await vi.waitFor(() => expect(container.querySelector('[data-row]')).toBeTruthy());
			if (!container.querySelector('[data-command="' + action + '"]')) {
				container.querySelector<HTMLButtonElement>('[data-group="' + group + '"]')!.click();
				await tick();
			}
			container.querySelector<HTMLButtonElement>('[data-command="' + action + '"]')!.click();
			await tick();
			const tabs = container.querySelectorAll<HTMLButtonElement>('.ai-access [role=tab]');
			expect(Array.from(tabs, (tab) => tab.textContent?.trim())).toEqual([
				'Community AI',
				'Personal API Key'
			]);
			expect(tabs[1].getAttribute('aria-selected')).toBe('true');
			tabs[0].click();
			await tick();
			expect(tabs[0].getAttribute('aria-selected')).toBe('true');
			expect(container.querySelector('.ai-access .consent')).toBeTruthy();
			expect(container.querySelector<HTMLButtonElement>('.run')!.disabled).toBe(true);
			tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
			await tick();
			expect(tabs[1].getAttribute('aria-selected')).toBe('true');
		}
	);

	test('keeps media import available when JSON subtitles are already verified', async () => {
		loadLocale('en');
		setLocale('en');
		const project = createProject(1, 'pending', {
			kind: 'file',
			value: 'C:\\Users\\User\\Desktop\\recitation.mp3'
		});
		project.segmentation.status = 'auto_verified';
		serviceMocks.load.mockResolvedValue(new Batch('Batch', [project], 89));
		globalState.currentBatchId = 89;

		const component = render(BatchWorkspace);
		await vi.waitFor(() =>
			expect(component.container.querySelectorAll('[data-row]')).toHaveLength(1)
		);

		await launch(component.container, 'media', 'importMedia');
		await vi.waitFor(() => expect(component.container.querySelector('[role=dialog]')).toBeTruthy());
		expect(component.container.querySelector<HTMLInputElement>('[value=audio_only]')?.checked).toBe(
			true
		);
	});
	test('restores the saved project selection when reopening a batch', async () => {
		loadLocale('en');
		setLocale('en');
		const projects = [
			createProject(1, 'pending', { kind: 'url', value: 'https://example.com/1' }),
			createProject(2, 'pending', { kind: 'url', value: 'https://example.com/2' })
		];
		const batch = new Batch('Batch', projects, 88);
		batch.selectedProjectIds = [2];
		serviceMocks.load.mockResolvedValue(batch);
		globalState.currentBatchId = 88;

		const component = render(BatchWorkspace);
		await vi.waitFor(() =>
			expect(component.container.querySelectorAll('[data-row]')).toHaveLength(2)
		);
		const rowCheckboxes = component.container.querySelectorAll<HTMLInputElement>(
			'[data-row] input[type="checkbox"]'
		);

		expect(rowCheckboxes[0].checked).toBe(false);
		expect(rowCheckboxes[1].checked).toBe(true);
	});

	test.each(['recitation', 'speech'] as const)(
		'opens Projects first in an empty %s batch',
		async (kind) => {
			loadLocale('en');
			setLocale('en');
			const batch = new Batch('Batch', [], kind === 'speech' ? 98 : 99);
			batch.kind = kind;
			globalState.currentBatchId = batch.id;
			globalState.settings = new Settings();
			serviceMocks.load.mockResolvedValue(batch);
			const { container } = render(BatchWorkspace);
			await vi.waitFor(() =>
				expect(
					container.querySelector('[data-group=projectsTab]')?.getAttribute('aria-expanded')
				).toBe('true')
			);
			expect(container.querySelector('[data-command=newRows]')).toBeTruthy();
		}
	);

	test('keeps all six groups and limits rendered rows independently of a failed source', async () => {
		loadLocale('en');
		setLocale('en');
		const projects = Array.from({ length: 500 }, (_, i) =>
			createProject(i + 1, i === 499 ? 'failed' : 'completed', { kind: 'file', value: 'track.mp3' })
		);
		serviceMocks.load.mockResolvedValue(new Batch('Batch', projects, 90));
		globalState.currentBatchId = 90;
		const { container } = render(BatchWorkspace);
		await vi.waitFor(() => expect(container.querySelectorAll('[data-group]')).toHaveLength(6));
		expect(container.querySelectorAll('[data-row]').length).toBeLessThan(50);
		expect(container.querySelector('[data-command=addEdition]')).toBeTruthy();
		const all = container.querySelector<HTMLInputElement>('.bar input')!;
		all.click();
		await tick();
		expect(container.querySelector<HTMLButtonElement>('.run')?.disabled).toBe(true);
		expect(translationMocks.synchronizeVisibility).not.toHaveBeenCalled();
	});
	test('validates manual word limits and processes only selected segmented projects', async () => {
		loadLocale('en');
		setLocale('en');
		const rows = [1, 2, 3, 4].map((id) =>
			createProject(id, 'completed', { kind: 'file', value: id + '.mp3' })
		);
		for (const row of rows.slice(0, 3)) row.segmentation.segmentsApplied = 1;
		const batch = new Batch('Batch', rows, 95);
		batch.selectedProjectIds = [1, 3, 4];
		serviceMocks.load.mockResolvedValue(batch);
		globalState.currentBatchId = 95;
		globalState.settings = new Settings();
		projectServiceMocks.load.mockResolvedValue({
			detail: { batchId: 95 },
			kind: 'recitation',
			content: {
				timeline: { getRecitationTrack: () => ({ hasWordByWordTimestamps: () => false }) }
			}
		});
		const { container } = render(BatchWorkspace);
		await vi.waitFor(() => expect(container.querySelectorAll('[data-row]')).toHaveLength(4));
		container.querySelector<HTMLButtonElement>('[data-group="subtitlesGroup"]')!.click();
		await tick();
		container.querySelector<HTMLButtonElement>('[data-command="manualSplit"]')!.click();
		await tick();
		const [min, max] = container.querySelectorAll<HTMLInputElement>('.settings input[type=number]');
		const run = container.querySelector<HTMLButtonElement>('.run')!;
		min.value = '4';
		min.dispatchEvent(new Event('input', { bubbles: true }));
		max.value = '3';
		max.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(run.disabled).toBe(true);
		max.value = '8';
		max.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(run.disabled).toBe(false);
		run.click();
		await vi.waitFor(() => expect(projectServiceMocks.load.mock.calls).toEqual([[1], [3]]));
		expect(container.querySelector('.settings')?.textContent).toContain('word-by-word timestamps');
	});
	test('keeps the selected segmentation runtime when opening the batch dialog', async () => {
		loadLocale('en');
		setLocale('en');
		const item = createProject(1, 'completed', { kind: 'file', value: 'sample.mp3' });
		const batch = new Batch('Batch', [item], 95);
		batch.selectedProjectIds = [1];
		serviceMocks.load.mockResolvedValue(batch);
		segmentationMocks.inspect.mockResolvedValue([]);
		globalState.currentBatchId = batch.id;
		globalState.settings = new Settings();
		const { container } = render(BatchWorkspace);
		await vi.waitFor(() => expect(container.querySelector('[data-row]')).toBeTruthy());
		container.querySelector<HTMLButtonElement>('[data-group=subtitlesGroup]')!.click();
		await tick();
		container.querySelector<HTMLButtonElement>('[data-command=aiSegmentation]')!.click();
		await tick();
		const source = container.querySelector<HTMLButtonElement>(
			'.settings .panel-select[value="api"]'
		)!;
		expect(source.value).toBe('api');
		await chooseOption(source, 'local');
		container.querySelector<HTMLButtonElement>('.run')!.click();
		await vi.waitFor(() =>
			expect(container.querySelector('[role=dialog] .panel-select[value="local"]')).toBeTruthy()
		);
		expect(globalState.settings.autoSegmentationSettings.mode).toBe('api');
	});

	test('opens completed rows and queues an edition for all projects during segmentation', async () => {
		loadLocale('en');
		setLocale('en');
		const rows = [1, 2, 3].map((id) =>
			createProject(id, 'completed', { kind: 'file', value: id + '.mp3' })
		);
		rows[2].segmentation.status = 'auto_verified';
		const batch = new Batch('Batch', rows, 93);
		batch.selectedProjectIds = [1, 2];
		serviceMocks.load.mockResolvedValue(batch);
		segmentationMocks.inspect.mockResolvedValue(
			rows.slice(0, 2).map((item) => ({ item, reason: null }))
		);
		let finish!: () => void;
		segmentationMocks.run.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
		translationMocks.add.mockResolvedValue({ completed: 3, failed: 0, skipped: 0 });
		globalState.currentBatchId = batch.id;
		globalState.settings = new Settings();
		const available = translationCatalog.availableTranslations;
		const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
		translationCatalog.availableTranslations = {
			English: { ...translationCatalog.getTranslationMetadata('English'), translations: [edition] }
		};
		try {
			const { container } = render(BatchWorkspace);
			await vi.waitFor(() => expect(container.querySelectorAll('[data-row]')).toHaveLength(3));
			await launch(container, 'subtitlesGroup', 'aiSegmentation');
			await vi.waitFor(() =>
				expect(container.querySelector('[role=dialog] .btn-accent:enabled')).toBeTruthy()
			);
			container.querySelector<HTMLButtonElement>('[role=dialog] .btn-accent:enabled')!.click();
			await vi.waitFor(() => expect(segmentationMocks.run).toHaveBeenCalledOnce());
			const names = container.querySelectorAll<HTMLButtonElement>('[data-row] .name');
			expect([...names].map((button) => button.disabled)).toEqual([true, true, false]);
			expect(container.querySelector<HTMLInputElement>('.bar input')!.disabled).toBe(false);
			rows[0].segmentation.segmentsApplied = 1;
			rows[0].segmentation.status = 'needs_review';
			segmentationMocks.onUpdate!(
				rows[0],
				'completed',
				{
					active: 1,
					completed: 0,
					needsReview: 1,
					failed: 0,
					remaining: 0,
					total: 2,
					progress: 50
				},
				{}
			);
			await tick();
			expect([...names].map((button) => button.disabled)).toEqual([false, true, false]);
			container.querySelector<HTMLButtonElement>('[data-row] .warn')!.click();
			await vi.waitFor(() =>
				expect(reviewNavigationMocks.open).toHaveBeenCalledWith(93, 1, [1, 2])
			);
			container.querySelector<HTMLButtonElement>('[data-group=translations]')!.click();
			await tick();
			container.querySelector<HTMLButtonElement>('[data-command=addEdition]')!.click();
			await tick();
			await chooseOption(container.querySelector('.settings .panel-select')!, 'all');
			container.querySelector<HTMLInputElement>('.editions input')!.click();
			await tick();
			container.querySelector<HTMLButtonElement>('.run')!.click();
			await vi.waitFor(() =>
				expect(translationMocks.add).toHaveBeenCalledWith(batch, rows, [edition], true)
			);

			// Une troisième commande doit traiter les lignes libres et garder sa portée initiale.
			projectServiceMocks.load.mockResolvedValue({
				detail: { batchId: 93 },
				kind: 'recitation',
				content: {
					timeline: { getRecitationTrack: () => ({ hasWordByWordTimestamps: () => false }) }
				}
			});
			await launch(container, 'subtitlesGroup', 'manualSplit');
			await vi.waitFor(() => expect(projectServiceMocks.load.mock.calls).toEqual([[1], [3]]));
			expect([...names].map((button) => button.disabled)).toEqual([false, true, false]);
			container.querySelector<HTMLButtonElement>('[data-command=reviewEditor]')!.click();
			await tick();
			await chooseOption(container.querySelector('.settings .panel-select')!, 'selection');
			container.querySelectorAll<HTMLInputElement>('[data-row] input')[1].click();
			await tick();
			expect(container.querySelectorAll<HTMLInputElement>('[data-row] input')[1].checked).toBe(
				false
			);
			rows[1].segmentation.status = 'auto_verified';
			finish();
			await vi.waitFor(() => expect(projectServiceMocks.load.mock.calls).toEqual([[1], [3], [2]]));
			expect([...names].every((button) => !button.disabled)).toBe(true);
		} finally {
			finish();
			await tick();
			translationCatalog.availableTranslations = available;
		}
	});

	test('asks before sharing one segmentation file across projects and respects cancellation', async () => {
		loadLocale('en');
		setLocale('en');
		const batch = new Batch(
			'Batch',
			[1, 2].map((id) => createProject(id, 'completed', { kind: 'file', value: id + '.mp3' })),
			95
		);
		batch.selectedProjectIds = [1, 2];
		serviceMocks.load.mockResolvedValue(batch);
		globalState.currentBatchId = 95;
		globalState.settings = new Settings();
		const confirm = vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(false);
		try {
			vi.mocked(open).mockResolvedValueOnce('timing.json');
			const { container } = render(BatchWorkspace);
			await vi.waitFor(() => expect(container.querySelectorAll('[data-row]')).toHaveLength(2));
			await launch(container, 'subtitlesGroup', 'importSeg');
			await vi.waitFor(() =>
				expect(confirm).toHaveBeenCalledWith(
					expect.stringMatching(/same segmentation JSON.*Project 1.*Project 2/s)
				)
			);
			expect(projectServiceMocks.load).not.toHaveBeenCalled();
		} finally {
			confirm.mockRestore();
		}
	});
	test('invalidates a completed variant on a destination change even with an unchanged timestamp', async () => {
		loadLocale('en');
		setLocale('en');
		const item = createProject(1, 'completed', { kind: 'file', value: '1.mp3' });
		const batch = new Batch('Batch', [item], 95);
		batch.selectedProjectIds = [1];
		const detail = new ProjectDetail('Project 1', '');
		detail.id = 1;
		const previous = globalState.userProjectsDetails;
		globalState.userProjectsDetails = [detail];
		try {
			batch.variants = [
				{
					id: 1,
					name: 'FR',
					folder: 'out',
					pattern: '{name} - {variant}',
					editions: null,
					presetId: null,
					fps: 0,
					matching: { mode: 'matchAuto', choices: {} },
					outputs: {
						1: {
							...createDefaultBatchExportState(),
							status: 'completed',
							sourceStamp: detail.updatedAt.getTime(),
							destinationKey: JSON.stringify(['out', 'Project 1 - FR']),
							outputPath: 'out/Project 1 - FR (2).mp4'
						}
					}
				}
			];
			serviceMocks.load.mockResolvedValue(batch);
			globalState.currentBatchId = 95;
			globalState.settings = new Settings();
			globalState.settings.persistentUiState.androidExportFolder = 'out';
			const { container } = render(BatchWorkspace);
			await vi.waitFor(() => expect(container.querySelectorAll('[data-row]')).toHaveLength(1));
			container.querySelectorAll<HTMLButtonElement>('nav button[aria-pressed]')[1].click();
			await tick();
			expect(container.querySelector('.scene .row span')?.textContent).toContain('✓');
			const input = container.querySelector<HTMLInputElement>('.options input')!;
			input.value = 'EN';
			input.dispatchEvent(new Event('input', { bubbles: true }));
			await tick();
			expect(container.querySelector('.scene .row span')?.textContent).toContain('Export again');
		} finally {
			globalState.userProjectsDetails = previous;
		}
	});
	test('keeps variant drafts across tabs and changes the explicit scope without writing projects', async () => {
		loadLocale('en');
		setLocale('en');
		const batch = new Batch(
			'Batch',
			[1, 2].map((id) => createProject(id, 'pending', { kind: 'file', value: id + '.mp3' })),
			95
		);
		batch.selectedProjectIds = [1];
		serviceMocks.load.mockResolvedValue(batch);
		globalState.currentBatchId = 95;
		globalState.settings = new Settings();
		const { container } = render(BatchWorkspace);
		await vi.waitFor(() => expect(container.querySelectorAll('[data-row]')).toHaveLength(2));
		const [projects, variants] = container.querySelectorAll<HTMLButtonElement>(
			'nav button[aria-pressed]'
		);
		variants.click();
		await tick();
		container.querySelector<HTMLButtonElement>('.tabs .btn-accent')!.click();
		await tick();
		const input = container.querySelector<HTMLInputElement>('.options input')!;
		input.value = 'Short FR';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(container.querySelector('.scene h2')?.textContent).toContain('1 × 1');
		await chooseOption(container.querySelector('.scene label .panel-select'), 'all');
		expect(container.querySelector('.scene h2')?.textContent).toContain('2 × 1');
		projects.click();
		await tick();
		variants.click();
		await tick();
		expect(container.querySelector<HTMLInputElement>('.options input')?.value).toBe('Short FR');
		expect(batch.variants).toHaveLength(0);
		expect(projectServiceMocks.load).not.toHaveBeenCalled();
	});
	test.each(['local', 'community'])(
		'applies a %s preset only to selected projects after confirmation',
		async (source) => {
			loadLocale('en');
			setLocale('en');
			const projects = [
				createProject(1, 'pending', { kind: 'url', value: 'https://example.com/1' }),
				createProject(2, 'pending', { kind: 'url', value: 'https://example.com/2' })
			];
			serviceMocks.load.mockResolvedValue(new Batch('Batch', projects, 91));
			globalState.settings = new Settings();
			globalState.settings.savedVideoStylePresets = [
				{
					id: 10,
					name: 'Local preset',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
					resolution: { width: 1920, height: 1080 },
					data: {
						product: 'quran-caption-v4',
						key: 'test',
						duration: 0,
						groups: ['source'],
						translations: [],
						resources: [],
						videoStyle: {},
						customClips: []
					}
				}
			];
			const preset = globalState.settings.savedVideoStylePresets[0];
			globalState.settings.savedVideoStylePresets.push({
				...preset,
				id: 11,
				name: 'Minbar only',
				data: { ...preset.data, product: 'minbar-caption-v4' }
			});
			globalActionMocks.styleRun.mockResolvedValue({
				active: 0,
				completed: 2,
				failed: 0,
				remaining: 0,
				total: 2
			});
			globalState.currentBatchId = 91;

			const component = render(BatchWorkspace);
			await vi.waitFor(() =>
				expect(component.container.querySelectorAll('[data-row]')).toHaveLength(2)
			);
			await component.container
				.querySelectorAll<HTMLInputElement>('[data-row] input[type="checkbox"]')[1]
				.click();
			await launch(component.container, 'appearance', 'presetAction');
			await vi.waitFor(() =>
				expect(component.container.querySelector('[role=dialog]')).toBeTruthy()
			);
			const dialog = component.container.querySelector('[role=dialog]')!;
			expect(dialog.textContent).not.toContain('Minbar only');
			if (source === 'community') {
				library.listCommunityPresets
					.mockResolvedValueOnce({ items: [], nextCursor: 'page2' })
					.mockResolvedValueOnce({
						items: [{ ...preset, name: 'Public preset', product: preset.data.product }],
						nextCursor: null
					});
				library.download.mockResolvedValueOnce(preset.data);
				await chooseOption(dialog.querySelector('.panel-select'), 'libraryPublic');
				await vi.waitFor(() => expect(dialog.textContent).toContain('Show more'));
				[...dialog.querySelectorAll('button')]
					.find((b) => b.textContent?.includes('Show more'))!
					.click();
				await vi.waitFor(() => expect(dialog.textContent).toContain('Public preset'));
				expect(library.listCommunityPresets.mock.lastCall?.[0].cursor).toBe('page2');
			}
			const select = [...dialog.querySelectorAll('button')].find((b) =>
				b.textContent?.includes(source === 'community' ? 'Public preset' : 'Local preset')
			)!;
			select.click();
			await vi.waitFor(() => expect(dialog.textContent).toContain('Automatic matching'));
			const confirm = dialog.querySelector<HTMLButtonElement>('.btn-accent')!;
			expect(confirm.disabled).toBe(true);
			dialog.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
			await tick();
			confirm.click();
			await vi.waitFor(() => expect(globalActionMocks.styleRun).toHaveBeenCalled());
			expect(globalActionMocks.styleRun.mock.calls[0][1]).toEqual([projects[0]]);
			expect(globalActionMocks.styleRun.mock.calls[0][2].name).toBe(
				source === 'community' ? 'Public preset' : 'Local preset'
			);
		}
	);
	test('inspects only selected projects and keeps export confirmation disabled without a folder', async () => {
		loadLocale('en');
		setLocale('en');
		const ready = createProject(1, 'completed', {
			kind: 'url',
			value: 'https://example.com/1'
		});
		const ignored = createProject(2, 'pending', {
			kind: 'url',
			value: 'https://example.com/2'
		});
		serviceMocks.load.mockResolvedValue(new Batch('Batch', [ready, ignored], 92));
		const subtitleClip = new SubtitleClip(0, 1000, 1, 1, 0, 0, 'verse', [], true, true);
		globalActionMocks.inspectExports.mockResolvedValue([
			{
				item: ready,
				project: {
					content: { timeline: { getSubtitleTrack: () => ({ clips: [subtitleClip] }) } }
				} as never,
				reason: null
			}
		]);
		globalState.currentBatchId = 92;

		const component = render(BatchWorkspace);
		await vi.waitFor(() =>
			expect(component.container.querySelectorAll('[data-row]')).toHaveLength(2)
		);
		await component.container
			.querySelectorAll<HTMLInputElement>('[data-row] input[type="checkbox"]')[1]
			.click();
		await launch(component.container, 'exportGroup', 'exportBatch');
		await vi.waitFor(() => {
			const modal = component.container.querySelector('[role="dialog"]')!;
			expect(modal.textContent).toContain('Ready to export: 1');
			expect(modal.textContent).toContain('Not ready to export: 0');
			expect(modal.textContent).toContain('Subtitles');
			expect(
				Array.from(modal.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
					button.textContent?.includes('Export the 1 ready project')
				)?.disabled
			).toBe(true);
		});
		const subtitlesTab = Array.from(
			component.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
		).find((button) => button.textContent?.trim() === 'Subtitles')!;
		await subtitlesTab.click();
		expect(component.container.querySelector('[role="dialog"]')?.textContent).toContain(
			'Generate a compact word-level JSON'
		);
		expect(globalActionMocks.inspectExports.mock.calls[0][0]).toEqual([ready]);
		const buttons = [
			...component.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
		];
		buttons.find((b) => b.textContent?.trim() === 'Video')!.click();
		await tick();
		const { open } = await import('@tauri-apps/plugin-dialog');
		vi.mocked(open).mockResolvedValueOnce('exports');
		component.container
			.querySelector<HTMLButtonElement>('[role="dialog"] .btn-icon:has(.material-icons-outlined)')!
			.click();
		await tick();
		globalActionMocks.exportRun.mockResolvedValueOnce({ completed: 1, failed: 0 });
		component.container
			.querySelector<HTMLButtonElement>('[role="dialog"] .btn-accent:not(.export-tabs button)')!
			.click();
		await vi.waitFor(() => expect(globalActionMocks.exportRun).toHaveBeenCalled());
		const operation = globalActionMocks.exportRun.mock.calls[0][0];
		expect(operation.inspection[0].item).toBe(ready);
		expect(operation.inspection[0].item.export).toBe(ready.export);
	});

	test('allows video mode in a mixed selection while keeping completed items out of import', async () => {
		loadLocale('en');
		setLocale('en');
		const rows = ['a.mp3', 'b.mp4', 'c.mp3'].map((value, i) =>
			createProject(i + 1, i === 0 ? 'failed' : i === 1 ? 'pending' : 'completed', {
				kind: 'file',
				value
			})
		);
		serviceMocks.load.mockResolvedValue(new Batch('Batch', rows, 94));
		globalState.currentBatchId = 94;
		const { container } = render(BatchWorkspace);
		await vi.waitFor(() => expect(container.querySelectorAll('[data-row]')).toHaveLength(3));
		await launch(container, 'media', 'importMedia');
		await vi.waitFor(() => expect(container.querySelector('[value=audio_video]')).toBeTruthy());
		const mode = container.querySelector<HTMLButtonElement>('[role=dialog] details .panel-select')!;
		await chooseOption(mode, 'audio_only');
		expect(mode.value).toBe('audio_only');
		expect(rows[0].preferredMode).toBe('audio_only');
		container.querySelector<HTMLInputElement>('input[value=audio_video]')!.click();
		await tick();
		expect(container.querySelector<HTMLButtonElement>('[role=dialog] .btn-accent')?.disabled).toBe(
			false
		);
		expect(mode.value).toBe('');
		expect(rows[0].preferredMode).toBeUndefined();
		expect(container.querySelectorAll('[role=dialog] details .panel-select')).toHaveLength(2);
	});
	test('starts review from the first flagged project or the clicked row', async () => {
		loadLocale('en');
		setLocale('en');
		const first = createProject(1, 'completed', { kind: 'url', value: 'https://example.com/1' });
		const second = createProject(4, 'completed', { kind: 'url', value: 'https://example.com/4' });
		first.segmentation.status = 'needs_review';
		second.segmentation.status = 'needs_review';
		serviceMocks.load.mockResolvedValue(new Batch('Batch', [first, second], 200));
		globalState.currentBatchId = 200;

		const component = render(BatchWorkspace);
		await vi.waitFor(() =>
			expect(component.container.querySelectorAll('[data-row]')).toHaveLength(2)
		);
		const root = component.container;
		root.querySelector<HTMLButtonElement>('.bar button')!.click();
		await tick();
		root
			.querySelector<HTMLButtonElement>('[aria-labelledby=batch-review-edition-title] button.btn')!
			.click();
		await vi.waitFor(() => expect(reviewNavigationMocks.open).toHaveBeenCalledWith(200, 1, [1, 4]));
		root.querySelectorAll<HTMLButtonElement>('[data-row] .warn')[1].click();
		await vi.waitFor(() =>
			expect(reviewNavigationMocks.open).toHaveBeenLastCalledWith(200, 4, [1, 4])
		);
	});
	test('starts full batch navigation when segmentation review is complete', async () => {
		loadLocale('en');
		setLocale('en');
		const first = createProject(1, 'completed', { kind: 'url', value: 'https://example.com/1' });
		const second = createProject(4, 'completed', { kind: 'url', value: 'https://example.com/4' });
		first.segmentation.status = 'manually_verified';
		second.segmentation.status = 'auto_verified';
		serviceMocks.load.mockResolvedValue(new Batch('Batch', [first, second], 210));
		projectServiceMocks.load.mockResolvedValue({
			detail: { id: 1, batchId: 210 },
			content: {
				videoStyle: {},
				projectTranslation: { addedTranslationEditions: [] }
			}
		});
		globalState.currentBatchId = 210;

		const component = render(BatchWorkspace);
		await vi.waitFor(() =>
			expect(component.container.querySelectorAll('[data-row]')).toHaveLength(2)
		);
		await component.container.querySelector<HTMLButtonElement>('[data-row] button')!.click();

		await vi.waitFor(() =>
			expect(reviewNavigationMocks.start).toHaveBeenCalledWith(
				210,
				1,
				'segmentation',
				null,
				'batch'
			)
		);
	});

	test('switches edition without changing selection or saving projects', async () => {
		loadLocale('en');
		setLocale('en');
		const p = createProject(1, 'completed', { kind: 'file', value: 'a.mp3' });
		for (const name of ['en.a', 'en.b'])
			p.translations[name] = createDefaultBatchTranslationState({
				editionName: name,
				editionAuthor: name,
				editionLanguage: 'English'
			});
		serviceMocks.load.mockResolvedValue(new Batch('Batch', [p], 96));
		globalState.currentBatchId = 96;
		const { container } = render(BatchWorkspace);
		await vi.waitFor(() =>
			expect(container.querySelector('[data-command=visibility]')).toBeTruthy()
		);
		container.querySelector<HTMLButtonElement>('[data-command=visibility]')!.click();
		await tick();
		await chooseOption(container.querySelectorAll('.settings .panel-select')[1], 'en.b');
		expect(globalState.shared.batchTranslationEditionName).toBe('en.b');
		expect(translationMocks.synchronizeVisibility).not.toHaveBeenCalled();
		expect(serviceMocks.save).not.toHaveBeenCalled();
		expect(container.querySelector<HTMLInputElement>('[data-row] input')!.checked).toBe(true);
	});
	test('reloads final translation states immediately after fetch completion', async () => {
		loadLocale('en');
		setLocale('en');
		const displayedProject = createProject(1, 'completed', {
			kind: 'url',
			value: 'https://example.com/1'
		});
		displayedProject.segmentation.status = 'auto_verified';
		displayedProject.translations.edition = {
			...createDefaultBatchTranslationState({
				editionName: 'edition',
				editionAuthor: 'Author',
				editionLanguage: 'English'
			}),
			status: 'failed',
			error: 'TRANSLATION_INTERRUPTED'
		};
		const persistedProject = structuredClone(displayedProject);
		persistedProject.translations.edition.status = 'needs_review';
		persistedProject.translations.edition.error = null;
		persistedProject.translations.edition.progress = 100;
		persistedProject.translations.edition.review = {
			total: 5,
			complete: 3,
			pending: 2,
			fetched: 3,
			toReview: 2,
			errors: 0
		};
		serviceMocks.load
			.mockResolvedValueOnce(new Batch('Batch', [displayedProject], 500))
			.mockResolvedValueOnce(new Batch('Batch', [persistedProject], 500));
		translationMocks.fetch.mockResolvedValue({ completed: 1, failed: 0, skipped: 0 });
		globalState.currentBatchId = 500;

		const component = render(BatchWorkspace);
		await vi.waitFor(() => expect(component.container.querySelector('[data-row]')).toBeTruthy());
		await launch(component.container, 'translations', 'fetchTranslationsFromProjects');
		let modal!: Element;
		await vi.waitFor(() => {
			modal = component.container.querySelector('[role="dialog"]')!;
			expect(modal).not.toBeNull();
		});
		const modalButtons = modal.querySelectorAll<HTMLButtonElement>('button');
		await modalButtons[modalButtons.length - 1].click();

		await vi.waitFor(() => {
			expect(component.container.querySelector('[data-row] .warn')).toBeTruthy();
			expect(persistedProject.translations.edition.review.pending).toBe(2);
			expect(component.container.textContent).not.toContain('Translation operation interrupted');
		});
		expect(serviceMocks.load).toHaveBeenCalledTimes(2);
	});
});
