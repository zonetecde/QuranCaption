import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { writable } from '$lib/editor/session/taskLocks';
import { taskMessages } from '$lib/i18n/tasks';
import { assertTranslationsUnlocked } from '$lib/editor/translations/translationEdits';
import { projectTask } from '$lib/services/providers/projectTask';
import { checkRequest } from '$lib/services/providers/request';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { Edition } from '$lib/classes/translations/Edition';
import {
	createDefaultBatchTranslationState,
	canAddBatchEdition,
	type Batch,
	type BatchProjectItem,
	type BatchProjectTranslationState
} from '$lib/classes/project/Batch';
import { type Project } from '$lib/classes/project/Project';
import { globalState } from '$lib/runes/globalState.svelte';
import { BatchService } from './BatchService';
import { ProjectService } from '../project/ProjectService';
import {
	fetchTranslationsFromOtherProjects,
	getProjectSubtitleClips,
	getProjectTranslationReviewCounts
} from '../translations/TranslationFetchService';
import { runBatchProjects } from './BatchWorkspaceWorkflow.svelte';
import type { AITranslationSettings } from '$lib/classes/settings/Settings.svelte';
import { COMMUNITY_CONCURRENCY, CommunityDenied } from '../ai/community';
import { ManualAiSession } from '../ai/ManualAiSession.svelte';
import { linkPublishedTrims, lookupTrims, trimIdentity } from '../ai/trimCache';
import {
	applyAiSubtitleSplitValidationSuccess,
	buildAiSubtitleSplitBatches,
	buildAiSubtitleSplitCandidates,
	runAiSubtitleSplitBatchStreaming,
	validateAiSubtitleSplitBatchResult
} from '../ai/AiSubtitleSplittingService';
import {
	applyAdvancedTrimValidationSuccess,
	buildAdvancedTrimBatches,
	buildAdvancedTrimVerseCandidates,
	runAdvancedTrimBatchStreaming,
	validateAdvancedTrimBatchResult
} from '../ai/AdvancedAITrimming';

export const BATCH_TRANSLATION_CONCURRENCY = 3;

export type BatchTranslationActivity = 'adding' | 'fetching' | 'splitting' | 'trimming' | 'saving';

export interface BatchTranslationServiceOptions {
	onUpdate?: (
		item: BatchProjectItem,
		editionName: string,
		activity: BatchTranslationActivity
	) => void;
	onProgress?: (progress: BatchTranslationQueueProgress) => void;
}

export interface BatchTranslationQueueProgress {
	active: number;
	completed: number;
	failed: number;
	skipped: number;
	remaining: number;
	progress: number;
	total: number;
}

export interface BatchTranslationRunResult {
	interruption?: string;
	completed: number;
	failed: number;
	skipped: number;
}

/**
 * Valide la réponse avant de laisser l'IA communautaire réessayer un lot incorrect.
 * @param {ManualAiSession} session Session propre au projet.
 * @param {string} kind Outil demandé.
 * @param {B} batch Données du lot sans identifiants API.
 * @param {(batch: B, parsed: unknown) => T} validate Validation métier.
 * @param {object[]} [trims] Identités des traductions partageables.
 * @returns {Promise<T>} Rapport validé.
 */
async function requestCommunityBatch<
	B extends { request: unknown },
	T extends { errors: string[] }
>(
	session: ManualAiSession,
	kind: string,
	batch: B,
	validate: (batch: B, parsed: unknown, onIssue?: (code: string) => void) => T,
	trims?: object[]
): Promise<T> {
	const [report] = await session.requestAll(kind, [
		{
			request: { batch: batch.request },
			trims,
			validate: (parsed, onIssue) => {
				const result = validate(batch, parsed, onIssue);
				if (
					kind === 'translation_trim' &&
					'validVerses' in result &&
					Array.isArray(result.validVerses) &&
					result.validVerses.length
				)
					return result;
				if (result.errors.length) throw new Error(result.errors.join('\n'));
				return result;
			}
		}
	]);
	return report;
}

/**
 * Copie une édition afin que chaque projet sauvegarde sa propre instance.
 * @param {Edition} edition Édition source.
 * @returns {Edition} Nouvelle instance équivalente.
 */
function cloneEdition(edition: Edition): Edition {
	return { ...edition };
}

/**
 * Synchronise la visibilité d'une édition dans tous les projets d'un Batch.
 * @param {number} batchId Identifiant du Batch parent.
 * @param {string} editionName Nom de l'édition modifiée.
 * @param {boolean} visible Visibilité à appliquer à l'édition.
 * @param {boolean} exclusive Masque également toutes les autres éditions.
 * @param {Project | null} currentProject Projet déjà chargé à réutiliser.
 * @returns {Promise<void>} Résolution après la sauvegarde des projets modifiés.
 */
export async function synchronizeBatchTranslationEditorVisibility(
	batchId: number,
	editionName: string,
	visible: boolean,
	exclusive: boolean = false,
	currentProject: Project | null = null
): Promise<void> {
	const current = currentProject && projectTask(currentProject);
	const batch = await BatchService.load(batchId);
	if (current && !current()) return;
	// Traiter l'éditeur avant les autres projets pour ne pas appliquer un résultat différé.
	const ids = batch.projects.map((item) => item.projectId);
	if (currentProject) {
		const index = ids.indexOf(currentProject.detail.id);
		if (index === -1) return;
		ids.unshift(...ids.splice(index, 1));
	}
	for (const id of ids) {
		const project =
			currentProject?.detail.id === id ? currentProject : await ProjectService.load(id);
		const { history } = getProjectSession(project);
		const changes = project.content.projectTranslation.addedTranslationEditions.filter(
			(edition) =>
				(exclusive || edition.name === editionName) &&
				edition.showInTranslationsEditor !== (edition.name === editionName && visible)
		);
		if (!changes.length) continue;
		history.track('show translation in editor', () => {
			for (const edition of changes)
				history.assign(
					edition,
					'showInTranslationsEditor',
					edition.name === editionName && visible
				);
		});
		await ProjectService.save(project);
	}
}

/**
 * Synchronise les filtres de traduction du projet courant dans tout son Batch.
 * @param {number} batchId Identifiant du Batch parent.
 * @param {Project} sourceProject Projet fournissant les filtres à partager.
 * @returns {Promise<void>} Résolution après la sauvegarde des projets modifiés.
 */
export async function synchronizeBatchTranslationEditorFilters(
	batchId: number,
	sourceProject: Project
): Promise<void> {
	const source = sourceProject.projectEditorState.translationsEditor;
	const filters = { ...source.filters };
	const { searchQuery, onlyShowOverlappingSubtitles, rangeFilter, editionFilter } = source;
	const serialized = JSON.stringify(filters);
	const batch = await BatchService.load(batchId);
	for (const item of batch.projects) {
		const project =
			item.projectId === sourceProject.detail.id
				? sourceProject
				: await ProjectService.load(item.projectId);
		// Une recherche plus récente a pu être saisie pendant le chargement du lot.
		if (
			source.searchQuery !== searchQuery ||
			source.rangeFilter !== rangeFilter ||
			source.editionFilter !== editionFilter ||
			source.onlyShowOverlappingSubtitles !== onlyShowOverlappingSubtitles ||
			JSON.stringify(source.filters) !== serialized
		)
			return;
		if (project !== sourceProject) {
			const target = project.projectEditorState.translationsEditor;
			const edition =
				editionFilter &&
				project.content.projectTranslation.addedTranslationEditions.some(
					(e) => e.name === editionFilter && e.showInTranslationsEditor
				)
					? editionFilter
					: '';
			if (
				JSON.stringify(target.filters) === serialized &&
				target.searchQuery === searchQuery &&
				target.rangeFilter === rangeFilter &&
				target.editionFilter === edition &&
				target.onlyShowOverlappingSubtitles === onlyShowOverlappingSubtitles
			)
				continue;
			target.filters = { ...filters };
			target.searchQuery = searchQuery;
			target.rangeFilter = rangeFilter;
			target.editionFilter = edition;
			target.onlyShowOverlappingSubtitles = onlyShowOverlappingSubtitles;
		}
		await ProjectService.save(project);
	}
}

export class BatchTranslationService {
	private readonly onUpdate?: BatchTranslationServiceOptions['onUpdate'];
	private readonly onProgress?: BatchTranslationServiceOptions['onProgress'];
	private saveChain: Promise<void> = Promise.resolve();

	/**
	 * Crée le service d'orchestration des traductions Batch.
	 * @param {BatchTranslationServiceOptions} options Callback UI éventuel.
	 */
	constructor(options: BatchTranslationServiceOptions = {}) {
		this.onUpdate = options.onUpdate;
		this.onProgress = options.onProgress;
	}

	/**
	 * Sérialise les sauvegardes concurrentes du manifeste.
	 * @param {Batch} batch Manifeste à persister.
	 * @returns {Promise<void>} Résolution après l'écriture correspondante.
	 */
	private saveBatch(batch: Batch): Promise<void> {
		batch.updatedAt = new Date();
		this.saveChain = this.saveChain.catch(() => undefined).then(() => BatchService.save(batch));
		return this.saveChain;
	}

	/**
	 * Retourne ou initialise le résumé d'une édition pour une ligne Batch.
	 * @param {BatchProjectItem} item Ligne cible.
	 * @param {Edition} edition Édition suivie.
	 * @returns {BatchProjectTranslationState} État persistant de l'édition.
	 */
	private getState(item: BatchProjectItem, edition: Edition): BatchProjectTranslationState {
		return (item.translations[edition.name] ??= createDefaultBatchTranslationState({
			editionName: edition.name,
			editionAuthor: edition.author,
			editionLanguage: edition.language
		}));
	}

	/**
	 * Ajoute plusieurs éditions aux projets avec trois workers au maximum.
	 * @param {Batch} batch Manifeste parent.
	 * @param {BatchProjectItem[]} items Projets sélectionnés dans l'ordre du Batch.
	 * @param {Edition[]} editions Éditions choisies.
	 * @param {boolean} skipExisting Ignore les éditions déjà présentes.
	 * @returns {Promise<BatchTranslationRunResult>} Résumé de la queue.
	 */
	async addEditions(
		batch: Batch,
		items: BatchProjectItem[],
		editions: Edition[],
		skipExisting: boolean = true
	): Promise<BatchTranslationRunResult> {
		const result: BatchTranslationRunResult = { completed: 0, failed: 0, skipped: 0 };
		const total = items.length * editions.length;
		/**
		 * Publie l'avancement agrégé en opérations projet × édition.
		 * @returns {void}
		 */
		const reportProgress = (): void => {
			const processed = result.completed + result.failed + result.skipped;
			this.onProgress?.({
				active: 0,
				completed: result.completed,
				failed: result.failed,
				skipped: result.skipped,
				remaining: Math.max(total - processed, 0),
				progress: Math.round((processed / Math.max(total, 1)) * 100),
				total
			});
		};
		reportProgress();
		const concurrency = BATCH_TRANSLATION_CONCURRENCY;
		await runBatchProjects(batch, 'addEdition', items, concurrency, async (item) => {
			if (!canAddBatchEdition(item)) {
				result.skipped += editions.length;
				reportProgress();
				return;
			}
			try {
				const project = await ProjectService.load(item.projectId);
				if (getProjectSubtitleClips(project).length === 0) {
					result.skipped += editions.length;
					reportProgress();
					return;
				}
				for (const sourceEdition of editions) {
					const edition = cloneEdition(sourceEdition);
					const exists = project.content.projectTranslation.addedTranslationEditions.some(
						(candidate) => candidate.name === edition.name
					);
					if (exists && skipExisting) {
						const state = this.getState(item, edition);
						state.review = getProjectTranslationReviewCounts(project, edition.name);
						if (state.status !== 'manually_verified' && state.status !== 'needs_review')
							state.status = state.review.pending === 0 ? 'auto_verified' : 'ready_to_fetch';
						state.progress = 100;
						result.skipped++;
						reportProgress();
						await this.saveBatch(batch);
						this.onUpdate?.(item, edition.name, 'saving');
						continue;
					}
					const state = this.getState(item, edition);
					const task = { isCurrent: projectTask(project, true) };
					state.status = 'adding';
					state.progress = 0;
					state.error = null;
					this.onUpdate?.(item, edition.name, 'adding');
					await this.saveBatch(batch);

					checkRequest(task);
					if (!writable(project, edition.name))
						throw new Error(taskMessages(get(LL).editor).taskLocked());
					assertTranslationsUnlocked(project, [edition.name]);
					const translations =
						await project.content.projectTranslation.getAllProjectSubtitlesTranslationsForProject(
							project,
							edition,
							undefined,
							task
						);
					state.progress = 80;
					this.onUpdate?.(item, edition.name, 'adding');
					checkRequest(task);
					const added = await project.content.projectTranslation.addTranslationToProject(
						project,
						edition,
						translations,
						{ replaceExisting: exists && !skipExisting }
					);
					if (!added) throw new Error('Edition changed before it could be applied');
					state.progress = 95;
					this.onUpdate?.(item, edition.name, 'saving');
					await ProjectService.saveAndIndex(project);
					state.review = getProjectTranslationReviewCounts(project, edition.name);
					state.status = state.review.pending === 0 ? 'auto_verified' : 'ready_to_fetch';
					state.progress = 100;
					state.addedAt ??= new Date();
					state.completedAt = state.review.pending === 0 ? new Date() : null;
					result.completed++;
					reportProgress();
					await this.saveBatch(batch);
					this.onUpdate?.(item, edition.name, 'saving');
				}
			} catch (error) {
				AnalyticsService.diagnose('batch_translation', 'apply', error);
				for (const edition of editions) {
					const state = this.getState(item, edition);
					if (!['not_added', 'adding'].includes(state.status)) continue;
					state.status = 'failed';
					state.error = String(error);
					state.progress = 0;
					this.onUpdate?.(item, edition.name, 'adding');
					result.failed++;
				}
				reportProgress();
				await this.saveBatch(batch);
			}
		});
		await this.saveChain;
		return result;
	}

	/**
	 * Fetch une édition précise dans les projets avec trois workers au maximum.
	 * @param {Batch} batch Manifeste parent.
	 * @param {BatchProjectItem[]} items Projets sélectionnés.
	 * @param {string} editionName Édition cible unique.
	 * @returns {Promise<BatchTranslationRunResult>} Résumé de la queue.
	 */
	async fetchEdition(
		batch: Batch,
		items: BatchProjectItem[],
		editionName: string
	): Promise<BatchTranslationRunResult> {
		const result: BatchTranslationRunResult = { completed: 0, failed: 0, skipped: 0 };
		const progressByProject = new Map(items.map((item) => [item.projectId, 0]));
		let active = 0;
		/**
		 * Publie l'avancement agrégé des projets de cette exécution uniquement.
		 * @returns {void}
		 */
		const reportProgress = (): void => {
			const processed = result.completed + result.failed + result.skipped;
			this.onProgress?.({
				active,
				completed: result.completed,
				failed: result.failed,
				skipped: result.skipped,
				remaining: Math.max(items.length - active - processed, 0),
				progress: Math.round(
					[...progressByProject.values()].reduce((sum, progress) => sum + progress, 0) /
						Math.max(items.length, 1)
				),
				total: items.length
			});
		};
		reportProgress();
		if (globalState.userProjectsDetails.length === 0)
			await ProjectService.loadUserProjectsDetails();
		const sources = [...globalState.userProjectsDetails];
		const concurrency = BATCH_TRANSLATION_CONCURRENCY;
		await runBatchProjects(batch, 'translation', items, concurrency, async (item) => {
			const state = item.translations[editionName];
			if (!state) {
				result.skipped++;
				progressByProject.set(item.projectId, 100);
				reportProgress();
				return;
			}
			active++;
			reportProgress();
			try {
				const project = await ProjectService.load(item.projectId);
				const edition = project.content.projectTranslation.addedTranslationEditions.find(
					(candidate) => candidate.name === editionName
				);
				if (!edition) {
					result.skipped++;
					return;
				}
				state.status = 'fetching';
				state.progress = 0;
				state.error = null;
				this.onUpdate?.(item, editionName, 'fetching');
				await this.saveBatch(batch);
				const fetchResult = await fetchTranslationsFromOtherProjects({
					targetProject: project,
					edition,
					sourceProjectDetails: sources,
					onProgress: (progress) => {
						state.progress = Math.round(progress * 0.9);
						progressByProject.set(item.projectId, state.progress);
						this.onUpdate?.(item, editionName, 'fetching');
						reportProgress();
					}
				});
				state.progress = 90;
				progressByProject.set(item.projectId, state.progress);
				this.onUpdate?.(item, editionName, 'fetching');
				project.content.projectTranslation.updateProjectPercentage(project, edition);
				state.progress = 98;
				progressByProject.set(item.projectId, state.progress);
				this.onUpdate?.(item, editionName, 'saving');
				await ProjectService.saveAndIndex(project);
				state.review = fetchResult.review;
				state.status = state.review.pending === 0 ? 'auto_verified' : 'needs_review';
				state.progress = 100;
				state.fetchedAt = new Date();
				state.completedAt = state.review.pending === 0 ? new Date() : null;
				await this.saveBatch(batch);
				this.onUpdate?.(item, editionName, 'saving');
				result.completed++;
			} catch (error) {
				AnalyticsService.diagnose('batch_translation', 'apply', error);
				state.status = 'failed';
				state.error = String(error);
				state.progress = 0;
				this.onUpdate?.(item, editionName, 'fetching');
				await this.saveBatch(batch);
				result.failed++;
			} finally {
				active--;
				progressByProject.set(item.projectId, 100);
				reportProgress();
			}
		});
		await this.saveChain;
		return result;
	}

	/**
	 * Découpe par IA les sous-titres longs de tous les projets fournis.
	 * @param {Batch} batch Manifeste parent.
	 * @param {BatchProjectItem[]} items Projets du Batch à traiter.
	 * @param {number} maxWords Nombre maximal de mots par sous-titre.
	 * @param {AITranslationSettings} aiSettings Configuration du fournisseur IA.
	 * @param {boolean} [community] Utiliser l'IA communautaire sans clé personnelle.
	 * @returns {Promise<BatchTranslationRunResult>} Résumé de la queue.
	 */
	async aiSplitLongSubtitles(
		batch: Batch,
		items: BatchProjectItem[],
		maxWords: number,
		aiSettings: AITranslationSettings,
		community = false
	): Promise<BatchTranslationRunResult> {
		const result: BatchTranslationRunResult = { completed: 0, failed: 0, skipped: 0 };
		let active = 0;
		/**
		 * Publie l'avancement agrégé des projets découpés.
		 * @returns {void}
		 */
		const reportProgress = (): void => {
			const processed = result.completed + result.failed + result.skipped;
			this.onProgress?.({
				active,
				completed: result.completed,
				failed: result.failed,
				skipped: result.skipped,
				remaining: Math.max(items.length - active - processed, 0),
				progress: Math.round((processed / Math.max(items.length, 1)) * 100),
				total: items.length
			});
		};
		reportProgress();
		const batchId = community ? crypto.randomUUID() : undefined;
		const concurrency = community ? COMMUNITY_CONCURRENCY : BATCH_TRANSLATION_CONCURRENCY;
		await runBatchProjects(batch, 'aiSplitLongSubtitles', items, concurrency, async (item) => {
			if (result.interruption) {
				result.skipped++;
				reportProgress();
				return;
			}
			active++;
			reportProgress();
			try {
				console.info('[Batch AI Split] Starting project', {
					projectId: item.projectId,
					projectName: item.projectName,
					maxWords
				});
				const project = await ProjectService.load(item.projectId);
				const candidates = await buildAiSubtitleSplitCandidates(maxWords, project);
				if (candidates.length === 0) {
					console.info('[Batch AI Split] No eligible subtitle', {
						projectId: item.projectId,
						projectName: item.projectName
					});
					result.skipped++;
					return;
				}

				const errors: string[] = [];
				let appliedSplits = 0;
				const session = community ? new ManualAiSession('community') : undefined;
				if (session) session.batchId = batchId;
				session?.start();
				for (const [batchIndex, splitBatch] of buildAiSubtitleSplitBatches(candidates).entries()) {
					console.info('[Batch AI Split] Running AI batch', {
						projectId: item.projectId,
						batch: batchIndex + 1,
						segments: splitBatch.segments.length
					});
					assertTranslationsUnlocked(project);
					const validation = session
						? await requestCommunityBatch(
								session,
								'subtitle_split',
								splitBatch,
								validateAiSubtitleSplitBatchResult
							)
						: validateAiSubtitleSplitBatchResult(
								splitBatch,
								(
									await runAiSubtitleSplitBatchStreaming({
										apiKey: aiSettings.openAiApiKey.trim(),
										endpoint: aiSettings.textAiApiEndpoint.trim(),
										model: aiSettings.advancedTrimModel,
										reasoningEffort: aiSettings.advancedTrimReasoningEffort,
										batchId: `batch-ai-split-${item.projectId}-${batchIndex + 1}`,
										batch: splitBatch.request
									})
								).parsed
							);
					const applyReport = await applyAiSubtitleSplitValidationSuccess(
						validation.validSegments,
						project
					);
					appliedSplits += applyReport.appliedSplits;
					errors.push(...validation.errors, ...applyReport.errors);
				}

				session?.finish();
				if (appliedSplits > 0) {
					const editions = project.content.projectTranslation.addedTranslationEditions;
					for (const edition of editions)
						project.content.projectTranslation.updateProjectPercentage(project, edition);
					this.onUpdate?.(item, '', 'saving');
					await ProjectService.saveAndIndex(project);
					// Un autre worker peut publier le manifeste pendant l'écriture du projet.
					for (const edition of editions) {
						const state = item.translations[edition.name];
						if (!state) continue;
						state.review = getProjectTranslationReviewCounts(project, edition.name);
						state.status = state.review.pending === 0 ? 'auto_verified' : 'needs_review';
						state.progress = 100;
						state.error = null;
						state.completedAt = state.review.pending === 0 ? new Date() : null;
					}
					await this.saveBatch(batch);
				}
				if (errors.length > 0) throw new Error(errors[0]);
				console.info('[Batch AI Split] Project completed', {
					projectId: item.projectId,
					projectName: item.projectName,
					appliedSplits
				});
				result.completed++;
			} catch (error) {
				if (error instanceof CommunityDenied) result.interruption = error.message;
				AnalyticsService.diagnose('subtitle_split', 'apply', error, {
					mode: community ? 'community' : 'personal'
				});
				console.error('[Batch AI Split] Project failed', {
					projectId: item.projectId,
					projectName: item.projectName,
					error
				});
				result.failed++;
			} finally {
				active--;
				reportProgress();
			}
		});
		await this.saveChain;
		return result;
	}

	/**
	 * Lance le trimmer IA sur l'édition choisie dans tous les projets fournis.
	 * @param {Batch} batch Manifeste parent.
	 * @param {BatchProjectItem[]} items Projets du Batch à traiter.
	 * @param {string} editionName Nom de l'édition cible.
	 * @param {AITranslationSettings} aiSettings Configuration du fournisseur IA.
	 * @param {boolean} [community] Utiliser l'IA communautaire sans clé personnelle.
	 * @returns {Promise<BatchTranslationRunResult>} Résumé de la queue.
	 */
	async aiTrimEdition(
		batch: Batch,
		items: BatchProjectItem[],
		editionName: string,
		aiSettings: AITranslationSettings,
		community = false
	): Promise<BatchTranslationRunResult> {
		const result: BatchTranslationRunResult = { completed: 0, failed: 0, skipped: 0 };
		let active = 0;
		/**
		 * Publie l'avancement agrégé des projets trimmés.
		 * @returns {void}
		 */
		const reportProgress = (): void => {
			const processed = result.completed + result.failed + result.skipped;
			this.onProgress?.({
				active,
				completed: result.completed,
				failed: result.failed,
				skipped: result.skipped,
				remaining: Math.max(items.length - active - processed, 0),
				progress: Math.round((processed / Math.max(items.length, 1)) * 100),
				total: items.length
			});
		};
		reportProgress();
		const batchId = community ? crypto.randomUUID() : undefined;
		const concurrency = community ? COMMUNITY_CONCURRENCY : BATCH_TRANSLATION_CONCURRENCY;
		await runBatchProjects(batch, 'aiTrimTranslations', items, concurrency, async (item) => {
			if (result.interruption) {
				result.skipped++;
				reportProgress();
				return;
			}
			active++;
			reportProgress();
			try {
				console.info('[Batch AI Trim] Starting project', {
					projectId: item.projectId,
					projectName: item.projectName,
					editionName
				});
				const project = await ProjectService.load(item.projectId);
				const edition = project.content.projectTranslation.addedTranslationEditions.find(
					(candidate) => candidate.name === editionName
				);
				const state = item.translations[editionName];
				if (!edition || !state) {
					console.info('[Batch AI Trim] Edition missing, skipping project', {
						projectId: item.projectId,
						projectName: item.projectName,
						editionName
					});
					result.skipped++;
					return;
				}
				if (!writable(project, edition.name))
					throw new Error(taskMessages(get(LL).editor).taskLocked());
				assertTranslationsUnlocked(project, [edition.name]);
				const candidates = buildAdvancedTrimVerseCandidates(
					edition,
					aiSettings.advancedAlsoAskReviewed,
					project
				);
				if (candidates.length === 0) {
					console.info('[Batch AI Trim] No eligible translation', {
						projectId: item.projectId,
						projectName: item.projectName,
						editionName
					});
					result.skipped++;
					return;
				}

				this.onUpdate?.(item, editionName, 'trimming');
				const validationErrors: string[] = [];
				const reviewWarnings: string[] = [];
				let appliedSegments = 0;
				const session = community ? new ManualAiSession('community') : undefined;
				if (session) session.batchId = batchId;
				session?.start();
				const cached = session
					? await lookupTrims(edition, [{ verses: candidates }], session.signal)
					: undefined;
				if (cached?.size) {
					const report = applyAdvancedTrimValidationSuccess(edition, [...cached.values()], project);
					appliedSegments += report.appliedSegments;
					reviewWarnings.push(...report.errors);
				}
				const trimBatches = buildAdvancedTrimBatches(
					cached?.size ? candidates.filter((v) => !cached.has(v.index)) : candidates,
					aiSettings.advancedTrimModel,
					aiSettings.advancedTrimReasoningEffort,
					0,
					Number.MAX_SAFE_INTEGER
				);
				for (const [batchIndex, trimBatch] of trimBatches.entries()) {
					console.info('[Batch AI Trim] Running AI batch', {
						projectId: item.projectId,
						batch: batchIndex + 1,
						verses: trimBatch.verses.length
					});
					if (!writable(project, edition.name))
						throw new Error(taskMessages(get(LL).editor).taskLocked());
					assertTranslationsUnlocked(project, [edition.name]);
					const validation = session
						? await requestCommunityBatch(
								session,
								'translation_trim',
								trimBatch,
								(batch, parsed, onIssue) =>
									validateAdvancedTrimBatchResult(batch, parsed, edition, onIssue),
								trimBatch.verses.map((v) => trimIdentity(edition, v)).filter((v) => v !== null)
							).catch((error) => {
								if (!session.trimWarning || session.signal.aborted) throw error;
								session.trimWarning = '';
								return { validVerses: [], errors: [error.message] };
							})
						: validateAdvancedTrimBatchResult(
								trimBatch,
								(
									await runAdvancedTrimBatchStreaming({
										apiKey: aiSettings.openAiApiKey.trim(),
										endpoint: aiSettings.textAiApiEndpoint.trim(),
										model: aiSettings.advancedTrimModel,
										reasoningEffort: aiSettings.advancedTrimReasoningEffort,
										batchId: `batch-ai-trim-${item.projectId}-${batchIndex + 1}`,
										batch: trimBatch.request
									})
								).parsed
							);
					if (session) await linkPublishedTrims(edition, validation.validVerses, session.signal);
					const applyReport = applyAdvancedTrimValidationSuccess(
						edition,
						validation.validVerses,
						project
					);
					appliedSegments += applyReport.appliedSegments;
					validationErrors.push(...validation.errors);
					reviewWarnings.push(...applyReport.errors);
				}
				session?.finish();
				if (reviewWarnings.length > 0) {
					console.warn('[Batch AI Trim] Segments require review', {
						projectId: item.projectId,
						projectName: item.projectName,
						editionName,
						warnings: reviewWarnings
					});
				}

				if (appliedSegments > 0) {
					project.content.projectTranslation.updateProjectPercentage(project, edition);
					this.onUpdate?.(item, editionName, 'saving');
					await ProjectService.saveAndIndex(project);
					state.review = getProjectTranslationReviewCounts(project, editionName);
					state.status = state.review.pending === 0 ? 'auto_verified' : 'needs_review';
					state.progress = 100;
					state.error = validationErrors[0] ?? null;
					state.completedAt = state.review.pending === 0 ? new Date() : null;
					await this.saveBatch(batch);
				}
				if (validationErrors.length > 0) throw new Error(validationErrors[0]);
				console.info('[Batch AI Trim] Project completed', {
					projectId: item.projectId,
					projectName: item.projectName,
					appliedSegments
				});
				result.completed++;
			} catch (error) {
				if (error instanceof CommunityDenied) result.interruption = error.message;
				AnalyticsService.diagnose('translation_trim', 'apply', error, {
					mode: community ? 'community' : 'personal'
				});
				console.error('[Batch AI Trim] Project failed', {
					projectId: item.projectId,
					projectName: item.projectName,
					editionName,
					error
				});
				result.failed++;
			} finally {
				active--;
				reportProgress();
			}
		});
		await this.saveChain;
		return result;
	}
}

/**
 * Réconcilie uniquement les résumés de traduction susceptibles d'être obsolètes.
 * @param {Batch} batch Manifeste à vérifier.
 * @returns {Promise<boolean>} `true` si le manifeste a changé.
 */
export async function reconcileBatchTranslations(batch: Batch): Promise<boolean> {
	let changed = false;
	for (const item of batch.projects) {
		const states = Object.values(item.translations).filter(
			(state) =>
				state.status === 'ready_to_fetch' ||
				state.status === 'needs_review' ||
				state.review.total === 0 ||
				state.error === 'TRANSLATION_INTERRUPTED'
		);
		if (states.length === 0) continue;
		try {
			const project = await ProjectService.load(item.projectId);
			for (const state of states) {
				const edition = project.content.projectTranslation.addedTranslationEditions.find(
					(candidate) => candidate.name === state.editionName
				);
				if (!edition) continue;
				const review = getProjectTranslationReviewCounts(project, state.editionName);
				if (JSON.stringify(review) !== JSON.stringify(state.review)) {
					state.review = review;
					changed = true;
				}
				if (
					review.total > 0 &&
					(state.status === 'not_added' || state.error === 'TRANSLATION_INTERRUPTED')
				) {
					state.status = review.pending === 0 ? 'auto_verified' : 'ready_to_fetch';
					state.error = null;
					state.progress = 100;
					state.addedAt ??= new Date();
					state.completedAt = review.pending === 0 ? new Date() : null;
					changed = true;
				}
				if (state.status === 'ready_to_fetch' && review.pending === 0) {
					state.status = 'auto_verified';
					state.completedAt = new Date();
					changed = true;
				}
				if (state.status === 'needs_review' && review.pending === 0) {
					state.status = 'manually_verified';
					state.completedAt = new Date();
					changed = true;
				}
			}
		} catch {
			// Un projet illisible conserve son résumé; les actions afficheront l'erreur à l'exécution.
		}
	}
	if (changed) {
		batch.updatedAt = new Date();
		await BatchService.save(batch);
	}
	return changed;
}
