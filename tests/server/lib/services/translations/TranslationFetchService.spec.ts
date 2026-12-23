import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const projectMocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('$lib/services/project/ProjectService', () => ({ ProjectService: projectMocks }));
vi.mock('$lib/services/ai/AdvancedAITrimming', () => ({
	markInvalidAdvancedTrimTranslations: vi.fn()
}));

import { Edition } from '$lib/classes/translations/Edition';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { type Project } from '$lib/classes/project/Project';
import { type ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import {
	fetchTranslationsFromOtherProjects,
	getProjectTranslationReviewCounts
} from '$lib/services/translations/TranslationFetchService';

const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');

/**
 * Construit un clip Quran avec sa traduction de test.
 * @param {string} text Texte traduit.
 * @param {ConstructorParameters<typeof VerseTranslation>[1]} status Statut de traduction.
 * @returns {SubtitleClip} Clip couvrant la même plage Quran.
 */
function createClip(
	text: string,
	status: ConstructorParameters<typeof VerseTranslation>[1]
): SubtitleClip {
	const clip = new SubtitleClip(0, 1000, 1, 1, 0, 1, 'Arabic', [], false, true);
	clip.translations[edition.name] = new VerseTranslation(text, status);
	return clip;
}

/**
 * Construit un projet minimal compatible avec le service project-scoped.
 * @param {number} id Identifiant du projet.
 * @param {SubtitleClip[]} clips Clips de sous-titres.
 * @returns {Project} Projet de test.
 */
function createProject(id: number, clips: SubtitleClip[]): Project {
	return {
		kind: 'recitation',
		detail: { id, translations: {} },
		content: {
			timeline: {
				getRecitationTrack: () => ({ clips }),
				getSubtitleTrack: () => ({ clips }),
				translations: {}
			},
			projectTranslation: {
				addedTranslationEditions: [edition],
				getVerseTranslation: () => 'High priority full verse text',
				updateProjectPercentage: vi.fn()
			}
		}
	} as unknown as Project;
}

/**
 * Construit les détails légers utilisés pour sélectionner les sources.
 * @param {number} id Identifiant du projet.
 * @param {string} createdAt Date ISO de création.
 * @returns {ProjectDetail} Détails éligibles au Fetch.
 */
function createDetail(id: number, createdAt: string): ProjectDetail {
	return {
		id,
		createdAt: new Date(createdAt),
		translations: { [edition.name]: { label: edition.author, percentage: 100 } }
	} as ProjectDetail;
}

describe('TranslationFetchService', () => {
	beforeEach(() => projectMocks.load.mockReset());

	it('counts community splits as complete and preserves them even with a reviewed source', async () => {
		const clip = createClip('Community text', 'community');
		const targetProject = createProject(1, [clip]);
		projectMocks.load.mockResolvedValue(createProject(2, [createClip('Other text', 'reviewed')]));
		const result = await fetchTranslationsFromOtherProjects({
			targetProject,
			edition,
			sourceProjectDetails: [createDetail(2, '2026-01-02')]
		});
		expect(result.review).toMatchObject({ complete: 1, pending: 0, errors: 0 });
		expect(clip.translations[edition.name]).toMatchObject({
			text: 'Community text',
			status: 'community'
		});
	});

	it('never writes pending matches after cancellation', async () => {
		const targetClip = createClip('Pending', 'to review');
		const target = createProject(1, [targetClip]);
		const controller = new AbortController();
		projectMocks.load.mockImplementation(async () => {
			controller.abort();
			return createProject(2, [createClip('Fetched', 'reviewed')]);
		});
		await expect(
			fetchTranslationsFromOtherProjects({
				targetProject: target,
				edition,
				signal: controller.signal,
				sourceProjectDetails: [createDetail(2, '2026-01-02')]
			})
		).rejects.toMatchObject({ name: 'AbortError' });
		expect(targetClip.translations[edition.name].text).toBe('Pending');
	});

	it('uses status priority before recency without copying word styles', async () => {
		const targetClip = createClip('Pending', 'to review');
		const recentLow = createClip('Recent low', 'fetched');
		const olderHigh = createClip('High priority', 'reviewed');
		const target = createProject(1, [targetClip]);
		const targetTranslation = targetClip.translations[edition.name] as VerseTranslation;
		const recalculate = vi
			.spyOn(targetTranslation, 'tryRecalculateTranslationIndexes')
			.mockImplementation(() => undefined);
		projectMocks.load.mockImplementation(async (id: number) =>
			id === 2 ? createProject(2, [recentLow]) : createProject(3, [olderHigh])
		);
		const source = olderHigh.translations[edition.name] as VerseTranslation;
		source.startWordIndex = 0;
		source.endWordIndex = 1;
		source.isBruteForce = true;
		source.inlineStyleRuns = [
			{ startWordIndex: 0, endWordIndex: 0, bold: true, italic: false, underline: false }
		];
		source.wbwRanges = [{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 }];

		const result = await fetchTranslationsFromOtherProjects({
			targetProject: target,
			edition,
			sourceProjectDetails: [createDetail(2, '2026-01-02'), createDetail(3, '2026-01-01')]
		});

		const fetched = targetClip.translations[edition.name] as VerseTranslation;
		expect(fetched.text).toBe('High priority');
		expect(fetched.status).toBe('fetched');
		expect(fetched.isBruteForce).toBe(true);
		expect(fetched.inlineStyleRuns).toEqual([]);
		expect(fetched.wbwRanges).toEqual([]);
		expect(recalculate).toHaveBeenCalledOnce();
		expect(result).toMatchObject({ fetched: 1, review: { complete: 1, pending: 0 } });
	});

	it('does not overwrite complete translations and classifies with isStatusComplete', async () => {
		const complete = createClip('Keep me', 'automatically trimmed');
		const pending = createClip('Pending', 'error');
		const project = createProject(1, [complete, pending]);

		const result = await fetchTranslationsFromOtherProjects({
			targetProject: project,
			edition,
			sourceProjectDetails: []
		});

		expect((complete.translations[edition.name] as VerseTranslation).text).toBe('Keep me');
		expect(result.fetched).toBe(0);
		expect(getProjectTranslationReviewCounts(project, edition.name)).toMatchObject({
			total: 2,
			complete: 1,
			pending: 1,
			errors: 1
		});
	});

	it('reports progress while source projects are inspected', async () => {
		const target = createProject(1, [createClip('Pending', 'to review')]);
		const unrelated = createClip('Other verse', 'reviewed');
		unrelated.surah = 2;
		projectMocks.load.mockResolvedValue(createProject(2, [unrelated]));
		const progress: number[] = [];

		await fetchTranslationsFromOtherProjects({
			targetProject: target,
			edition,
			sourceProjectDetails: [createDetail(2, '2026-01-02'), createDetail(3, '2026-01-01')],
			onProgress: (value) => progress.push(value)
		});

		expect(progress[0]).toBe(0);
		expect(progress).toContain(45);
		expect(progress).toContain(90);
		expect(progress.at(-1)).toBe(100);
		expect(projectMocks.load).toHaveBeenCalledTimes(2);
	});

	it('ignores unreadable projects and uses readable batch projects', async () => {
		const targetClip = createClip('Pending', 'to review');
		const target = createProject(1, [targetClip]);
		const batchSource = createProject(3, [createClip('Batch translation', 'reviewed')]);
		const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		projectMocks.load.mockImplementation(async (id: number) => {
			if (id === 2) throw new Error('Unreadable project');
			return batchSource;
		});
		const batchDetail = createDetail(3, '2026-01-01');
		batchDetail.batchId = 10;

		const result = await fetchTranslationsFromOtherProjects({
			targetProject: target,
			edition,
			sourceProjectDetails: [createDetail(2, '2026-01-02'), batchDetail]
		});

		expect(targetClip.translations[edition.name]).toMatchObject({
			text: 'High priority',
			status: 'fetched'
		});
		expect(result.fetched).toBe(1);
		expect(warning).toHaveBeenCalledOnce();
		warning.mockRestore();
	});

	it('upgrades an existing fetched translation only from a higher-priority source', async () => {
		const targetClip = createClip('Previously fetched', 'fetched');
		const target = createProject(1, [targetClip]);
		projectMocks.load.mockImplementation(async (id: number) =>
			createProject(id, [
				createClip(
					id === 2 ? 'Another fetched translation' : 'Reviewed translation',
					id === 2 ? 'fetched' : 'reviewed'
				)
			])
		);

		await fetchTranslationsFromOtherProjects({
			targetProject: target,
			edition,
			sourceProjectDetails: [createDetail(2, '2026-01-02'), createDetail(3, '2026-01-01')]
		});

		expect(targetClip.translations[edition.name]).toMatchObject({
			text: 'High priority',
			status: 'fetched'
		});
	});
});

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
});
it.each(['source', 'edition', 'during load'])(
	'review audit - respects an existing %s track lock during Fetch',
	async (lock) => {
		const clip = createClip('Keep this', 'to review');
		const project = createProject(1, [clip]);
		const track = project.content.timeline.getRecitationTrack();
		track.locked = lock === 'source';
		Object.assign(project.content.timeline, {
			getRecitationTrack: () => track,
			getSubtitleTrack: () => track,
			translations: { [edition.name]: { locked: lock === 'edition' } }
		});
		projectMocks.load.mockReset().mockImplementation(async () => {
			track.locked = true;
			return createProject(2, [createClip('High priority full verse text', 'reviewed')]);
		});
		await expect(
			fetchTranslationsFromOtherProjects({
				targetProject: project,
				edition,
				sourceProjectDetails: [createDetail(2, '2026-01-02')]
			})
		).rejects.toThrow(/Unlock track/i);
		expect(projectMocks.load).toHaveBeenCalledTimes(lock === 'during load' ? 1 : 0);
		expect(clip.translations[edition.name]).toMatchObject({
			text: 'Keep this',
			status: 'to review'
		});
	}
);
