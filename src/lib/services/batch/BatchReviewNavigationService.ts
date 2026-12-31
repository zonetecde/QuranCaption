import { refreshEditions } from './batchEditions';
import {
	ClipWithTranslation,
	isClipPendingVerification
} from '$lib/classes/timeline/clips/Clip.svelte';
import { clearEdits, flushEdits } from './collective.svelte';
import { reviewPreferences } from '$lib/editor/session/projectFile';

import { saveForLeave } from '$lib/editor/session/saveBeforeLeave';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { type Batch, type BatchProjectItem } from '$lib/classes/project/Batch';
import { type Project } from '$lib/classes/project/Project';
import LL from '$lib/i18n/i18n-svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { BatchWorkspaceWorkflow } from './BatchWorkspaceWorkflow.svelte';
import { BatchService } from './BatchService';
import { reconcileBatchProjectSegmentation } from './BatchSegmentationService';
import { beginProjectOpening, loadEditorProject } from '$lib/editor/session/openProject';
import {
	getProjectSubtitleClips,
	getProjectTranslationReviewCounts
} from '../translations/TranslationFetchService';
import type { VerseTranslation } from '$lib/classes/translations/Translation.svelte';

export type BatchReviewDirection = 'previous' | 'next';

/**
 * Résout un message localisé de revue avant la génération des types i18n.
 * @param {string} key Clé Batch à résoudre.
 * @param {Record<string, string | number>} params Paramètres du message.
 * @returns {string} Texte localisé.
 */
function reviewMessage(key: string, params: Record<string, string | number> = {}): string {
	const translator = Reflect.get(get(LL).batch, key) as
		| ((values?: Record<string, string | number>) => string)
		| undefined;
	return translator?.(params) ?? key;
}

/**
 * Active une session de revue Batch sans la sérialiser.
 * @param {number} batchId Identifiant du Batch.
 * @param {number} projectId Projet signalé initial.
 * @param {'segmentation' | 'translation'} kind Étape métier en cours de revue.
 * @param {string | null} editionName Édition ciblée pour une revue de traduction.
 * @param {'flagged' | 'batch'} scope Projets signalés ou batch complet.
 * @returns {void}
 */
export function startBatchReview(
	batchId: number,
	projectId: number,
	kind: 'segmentation' | 'translation' = 'segmentation',
	editionName: string | null = null,
	scope: 'flagged' | 'batch' = 'flagged'
): void {
	clearEdits();
	Object.assign(globalState.shared.batchReview, {
		writeScope: 'onlyHere',
		selection: [],
		members: [],
		reviewIds: undefined
	});
	globalState.shared.batchReview.active = true;
	globalState.shared.batchReview.kind = kind;
	globalState.shared.batchReview.scope = scope;
	globalState.shared.batchReview.batchId = batchId;
	globalState.shared.batchReview.currentProjectId = projectId;
	globalState.shared.batchReview.editionName = editionName;
	globalState.shared.batchReview.isNavigating = false;
}

/**
 * Réinitialise complètement la session de revue courante.
 * @returns {void}
 */
export function stopBatchReview(): void {
	clearEdits();
	Object.assign(globalState.shared.batchReview, {
		writeScope: 'onlyHere',
		selection: [],
		members: [],
		reviewIds: undefined
	});
	globalState.shared.batchReview.active = false;
	globalState.shared.batchReview.kind = null;
	globalState.shared.batchReview.scope = 'flagged';
	globalState.shared.batchReview.batchId = null;
	globalState.shared.batchReview.currentProjectId = null;
	globalState.shared.batchReview.editionName = null;
	globalState.shared.batchReview.isNavigating = false;
}

/**
 * Indique si une session de revue cohérente est active.
 * @returns {boolean} `true` lorsque la session possède un Batch.
 */
export function isBatchReviewActive(): boolean {
	return globalState.shared.batchReview.active && globalState.shared.batchReview.batchId !== null;
}

/**
 * Publie le projet et les filtres de revue après validation de la demande.
 * @param {Project} project Projet prêt à afficher.
 * @param {number} batchId Identifiant du Batch attendu.
 * @param {'segmentation' | 'translation'} kind Étape métier en cours de revue.
 * @param {string | null} editionName Édition ciblée pour une revue de traduction.
 * @param {'flagged' | 'batch'} scope Projets signalés ou batch complet.
 * @returns {void}
 */
function showReviewProject(
	project: Project,
	batchId: number,
	kind: 'segmentation' | 'translation' = 'segmentation',
	editionName: string | null = null,
	scope: 'flagged' | 'batch' = 'flagged'
): void {
	let scrollTarget: number | null = null;
	if (project.detail.batchId !== batchId) throw new Error('INVALID_BATCH_REVIEW_PROJECT');
	if (scope === 'flagged')
		project.projectEditorState.currentTab =
			kind === 'translation' ? ProjectEditorTabs.Translations : ProjectEditorTabs.SubtitlesEditor;
	if (kind === 'translation' && editionName) {
		const clips =
			project.kind === 'speech'
				? project.content.timeline
						.getSubtitleTrack()
						.clips.filter((c) => c instanceof ClipWithTranslation)
				: getProjectSubtitleClips(project);
		if (!clips.some((clip) => !!clip.translations[editionName]))
			throw new Error('INVALID_BATCH_REVIEW_EDITION');
		if (scope === 'flagged') {
			const editor = project.projectEditorState.translationsEditor;
			reviewPreferences.set(project.projectEditorState, {
				translationsEditor: {
					filters: { ...editor.filters },
					editionFilter: editor.editionFilter,
					rangeFilter: editor.rangeFilter,
					searchQuery: editor.searchQuery,
					onlyShowOverlappingSubtitles: editor.onlyShowOverlappingSubtitles
				}
			});
			editor.checkOnlyFilters([
				'to review',
				'ai error',
				'error',
				'undefined',
				...(project.kind === 'speech' ? ['to translate', 'ai translated'] : [])
			]);
			editor.editionFilter = editionName;
			editor.rangeFilter = '';
			editor.searchQuery = '';
			editor.onlyShowOverlappingSubtitles = false;
			const firstPending = clips.find((clip) => {
				const translation = clip.translations[editionName] as VerseTranslation | undefined;
				return !!translation && !translation.isStatusComplete();
			});
			scrollTarget = firstPending?.id ?? null;
		}
	}
	if (scope === 'flagged' && kind === 'segmentation' && project.kind === 'recitation') {
		const editor = project.projectEditorState.subtitlesEditor;
		const first = getProjectSubtitleClips(project).find(isClipPendingVerification);
		if (first) {
			reviewPreferences.set(project.projectEditorState, {
				subtitlesEditor: { listMode: editor.listMode }
			});
			editor.listMode = 'review';
			editor.editSubtitle = first;
			globalState.shared.guidedReviewId = first.id;
			project.projectEditorState.timeline.cursorPosition = first.startTime;
		}
	}
	if (scope === 'flagged' && kind === 'segmentation' && project.kind === 'speech') {
		const first = project.content.timeline
			.getSubtitleTrack()
			.clips.find(
				(c) =>
					c instanceof ClipWithTranslation &&
					(isClipPendingVerification(c) ||
						(!c.hasBeenVerified &&
							Reflect.get(c, 'parts')?.some((part: { type: string }) => part.type !== 'text')))
			);
		if (first) {
			project.projectEditorState.timeline.cursorPosition = first.startTime;
			globalState.shared.guidedReviewId = first.id;
		}
	}
	const context = globalState.shared.batchReview;
	if (context.writeScope === 'selectedScope' && !context.selection?.includes(project.detail.id)) {
		context.writeScope = 'onlyHere';
		toast.error(reviewMessage('outside'));
	}
	globalState.currentProject = project;
	globalState.shared.translationScrollTargetClipId = scrollTarget;
}

/**
 * Démarre la revue sur un projet `needs_review` précis.
 * @param {number} batchId Identifiant du Batch.
 * @param {number} projectId Identifiant du projet signalé.
 * @returns {Promise<boolean>} `true` lorsque le projet a été ouvert.
 */
export async function openBatchReviewProject(
	batchId: number,
	projectId: number,
	ids?: number[]
): Promise<boolean> {
	const current = beginProjectOpening();
	try {
		const batch = await BatchService.load(batchId);
		const item = batch.projects.find(
			(project) => project.projectId === projectId && project.segmentation.status === 'needs_review'
		);
		if (!item) throw new Error('INVALID_BATCH_REVIEW_PROJECT');
		if (!current()) return false;
		const project = await loadEditorProject(projectId);
		if (!current()) return false;
		showReviewProject(project, batchId);
		startBatchReview(batchId, projectId);
		globalState.shared.batchReview.reviewIds = ids;
		globalState.currentBatchId = batchId;
		return true;
	} catch {
		if (current()) await abortInvalidSession(batchId, reviewMessage('reviewSessionInvalid'));
		return false;
	}
}

/**
 * Démarre une revue de traduction pour un projet et une édition précis.
 * @param {number} batchId Identifiant du Batch.
 * @param {number} projectId Identifiant du projet signalé.
 * @param {string} editionName Édition focalisée.
 * @returns {Promise<boolean>} `true` lorsque le projet a été ouvert.
 */
export async function openBatchTranslationReviewProject(
	batchId: number,
	projectId: number,
	editionName: string,
	ids?: number[]
): Promise<boolean> {
	const current = beginProjectOpening();
	try {
		const batch = await BatchService.load(batchId);
		const item = batch.projects.find(
			(project) =>
				project.projectId === projectId &&
				project.translations[editionName]?.status === 'needs_review'
		);
		if (!item) throw new Error('INVALID_BATCH_REVIEW_PROJECT');
		if (!current()) return false;
		const project = await loadEditorProject(projectId);
		if (!current()) return false;
		showReviewProject(project, batchId, 'translation', editionName);
		startBatchReview(batchId, projectId, 'translation', editionName);
		globalState.shared.batchReview.reviewIds = ids;
		globalState.shared.batchTranslationEditionName = editionName;
		globalState.currentBatchId = batchId;
		return true;
	} catch {
		if (current()) await abortInvalidSession(batchId, reviewMessage('reviewSessionInvalid'));
		return false;
	}
}

/**
 * Sauvegarde le projet courant puis réconcilie uniquement sa ligne Batch.
 * @returns {Promise<object | null>} Revue sauvegardée ou sortie différée pour préserver les modifications.
 */
async function saveAndReconcileCurrent(): Promise<{
	batch: Batch;
	item: BatchProjectItem;
	isCurrent: () => boolean;
} | null> {
	const session = globalState.shared.batchReview;
	const project = globalState.currentProject;
	if (
		!session.active ||
		session.batchId === null ||
		session.currentProjectId === null ||
		!project ||
		globalState.currentBatchId !== session.batchId ||
		project.detail.id !== session.currentProjectId ||
		project.detail.batchId !== session.batchId
	)
		throw new Error('INVALID_BATCH_REVIEW_SESSION');
	await flushEdits();
	const isCurrent = await saveForLeave(project);
	if (!isCurrent?.()) return null;
	const batch = await BatchService.load(session.batchId);
	if (!isCurrent()) return null;
	const item = batch.projects.find((candidate) => candidate.projectId === project.detail.id);
	if (!item) throw new Error('INVALID_BATCH_REVIEW_PROJECT');
	let refreshed = false;
	if (project.content.timeline.tracks) {
		refreshed = refreshEditions(project, item);
		const count = project.content.timeline.getSubtitleTrack().clips.length;
		if (count !== item.segmentation.segmentsApplied) {
			item.segmentation.segmentsApplied = count;
			if (!count) item.segmentation.status = 'not_started';
			else if (item.segmentation.status === 'not_started')
				item.segmentation.status = 'auto_verified';
			refreshed = true;
		}
		if (
			item.durationMs !== project.detail.duration.ms ||
			item.reciter !== project.detail.reciter ||
			item.projectName !== project.detail.name
		) {
			item.durationMs = project.detail.duration.ms;
			item.reciter = project.detail.reciter;
			item.projectName = project.detail.name;
			refreshed = true;
		}
	}
	if (
		session.kind === 'translation' &&
		session.editionName &&
		item.translations[session.editionName]
	) {
		const state = item.translations[session.editionName];
		if (!state) throw new Error('INVALID_BATCH_REVIEW_EDITION');
		state.review = getProjectTranslationReviewCounts(project, session.editionName);
		state.status = state.review.pending === 0 ? 'manually_verified' : 'needs_review';
		state.progress = 100;
		state.completedAt = state.review.pending === 0 ? new Date() : null;
		batch.updatedAt = new Date();
		try {
			await BatchService.save(batch);
		} catch {
			toast.error(reviewMessage('reviewSessionInvalid'));
			return null;
		}
	} else if (
		(item.segmentation.status !== 'not_started' &&
			(await reconcileBatchProjectSegmentation(batch, item, project))) ||
		refreshed
	) {
		try {
			await BatchService.save(batch);
		} catch {
			toast.error(reviewMessage('reviewSessionInvalid'));
			return null;
		}
	}
	return isCurrent() ? { batch, item, isCurrent } : null;
}

/**
 * Termine proprement une session invalide vers le meilleur écran disponible.
 * @param {number | null} batchId Batch à conserver si son manifeste existe.
 * @param {string} message Message localisé à afficher.
 * @returns {Promise<void>}
 */
async function abortInvalidSession(batchId: number | null, message: string): Promise<void> {
	stopBatchReview();
	globalState.currentProject = null;
	const current = beginProjectOpening();
	if (batchId !== null) {
		try {
			await BatchService.load(batchId);
			if (!current()) return;
			globalState.currentBatchId = batchId;
			globalState.currentPage = 'batch-workspace';
			toast.error(message);
			return;
		} catch {
			// Le Batch n'existe plus : retour homepage ci-dessous.
		}
	}
	if (!current()) return;
	globalState.currentBatchId = null;
	globalState.currentPage = 'home';
	toast.error(message);
}

/**
 * Navigue vers le projet signalé adjacent, sans boucler aux extrémités.
 * @param {BatchReviewDirection} direction Sens de navigation demandé.
 * @returns {Promise<void>} Résolution après sauvegarde, réconciliation et chargement.
 */
export async function navigateBatchReview(direction: BatchReviewDirection): Promise<void> {
	const session = globalState.shared.batchReview;
	if (!isBatchReviewActive() || session.isNavigating) return;
	const batchId = session.batchId;
	if (batchId === null) return;
	const current = beginProjectOpening(true);
	const currentTab = globalState.currentProject?.projectEditorState.currentTab;
	session.isNavigating = true;
	try {
		const saved = await saveAndReconcileCurrent();
		if (!saved || !current() || !saved.isCurrent()) return;
		const { batch, item, isCurrent } = saved;
		const ordered = orderedReview(batch);
		const remaining = ordered.filter((project) =>
			session.kind === 'translation' && session.editionName
				? project.translations[session.editionName]?.status === 'needs_review'
				: project.segmentation.status === 'needs_review'
		);
		if (session.scope === 'flagged' && remaining.length === 0) {
			const completedKind = session.kind;
			stopBatchReview();
			globalState.currentProject = null;
			globalState.currentBatchId = batch.id;
			globalState.currentPage = 'batch-workspace';
			await BatchService.loadUserBatchesDetails();
			if (BatchWorkspaceWorkflow.running.has(batch.id)) return;
			toast.success(
				reviewMessage(
					completedKind === 'translation' ? 'translationReviewCompleted' : 'reviewCompleted'
				)
			);
			return;
		}
		const currentIndex = ordered.indexOf(item);
		const candidates =
			direction === 'next'
				? ordered.slice(currentIndex + 1)
				: ordered.slice(0, currentIndex).reverse();
		const target =
			session.scope === 'batch'
				? candidates[0]
				: candidates.find((project) =>
						session.kind === 'translation' && session.editionName
							? project.translations[session.editionName]?.status === 'needs_review'
							: project.segmentation.status === 'needs_review'
					);
		if (!target) return;
		const project = await loadEditorProject(target.projectId);
		if (!current() || !isCurrent()) return;
		showReviewProject(
			project,
			batch.id,
			session.kind ?? 'segmentation',
			session.editionName,
			session.scope
		);
		if (currentTab && session.scope === 'batch') project.projectEditorState.currentTab = currentTab;
		session.currentProjectId = target.projectId;
	} catch {
		if (current() && !globalState.shared.wbwEdit.requestClose)
			await abortInvalidSession(batchId, reviewMessage('reviewUnableToLoadProject'));
	} finally {
		globalState.shared.batchReview.isNavigating = false;
	}
}

/**
 * Supprime le projet courant puis ouvre le prochain projet signalé du Batch.
 * @returns {Promise<void>} Résolution après suppression et navigation éventuelle.
 */
export async function deleteCurrentBatchReviewProject(): Promise<void> {
	if (globalState.shared.wbwEdit.requestClose && !(await globalState.shared.wbwEdit.requestClose()))
		return;
	const session = globalState.shared.batchReview;
	const project = globalState.currentProject;
	if (!isBatchReviewActive() || session.isNavigating || !project) return;
	const batchId = session.batchId;
	if (
		batchId === null ||
		BatchWorkspaceWorkflow.running.has(batchId) ||
		session.currentProjectId !== project.detail.id ||
		globalState.currentBatchId !== batchId ||
		project.detail.batchId !== batchId
	)
		return;
	await flushEdits();
	let current = beginProjectOpening();
	session.isNavigating = true;
	try {
		const batch = await BatchService.load(batchId);
		if (!current()) return;
		const ordered = orderedReview(batch);
		const currentIndex = ordered.findIndex(
			(candidate) => candidate.projectId === project.detail.id
		);
		if (currentIndex < 0) throw new Error('INVALID_BATCH_REVIEW_PROJECT');
		const target =
			session.scope === 'batch'
				? (ordered[currentIndex + 1] ?? ordered[currentIndex - 1])
				: ordered
						.slice(currentIndex + 1)
						.find((candidate) =>
							session.kind === 'translation' && session.editionName
								? candidate.translations[session.editionName]?.status === 'needs_review'
								: candidate.segmentation.status === 'needs_review'
						);
		const kind = session.kind ?? 'segmentation';
		const editionName = session.editionName;
		await BatchService.deleteProjects(batch, [project.detail.id]);
		if (!current()) return;
		globalState.currentProject = null;
		if (!target) {
			stopBatchReview();
			globalState.currentBatchId = batch.id;
			globalState.currentPage = 'batch-workspace';
			return;
		}
		current = beginProjectOpening();
		const next = await loadEditorProject(target.projectId);
		if (!current()) return;
		showReviewProject(next, batch.id, kind, editionName, session.scope);
		session.currentProjectId = target.projectId;
	} catch {
		if (!current()) return;
		if (globalState.currentProject) {
			toast.error(reviewMessage('reviewUnableToDeleteProject'));
		} else {
			await abortInvalidSession(batchId, reviewMessage('reviewUnableToLoadProject'));
		}
	} finally {
		globalState.shared.batchReview.isNavigating = false;
	}
}

/**
 * Sauvegarde la revue courante puis retourne au Batch ou à la homepage.
 * @param {'batch' | 'home'} destination Écran de sortie.
 * @returns {Promise<void>} Résolution après la sauvegarde et la réconciliation.
 */
export async function leaveBatchReview(destination: 'batch' | 'home'): Promise<void> {
	const batchId = globalState.shared.batchReview.batchId;
	if (globalState.shared.batchReview.isNavigating) return;
	const current = beginProjectOpening(true);
	globalState.shared.batchReview.isNavigating = true;
	try {
		if (isBatchReviewActive() && globalState.currentProject) {
			const saved = await saveAndReconcileCurrent();
			if (!saved) return;
			if (destination === 'batch') await BatchService.loadUserBatchesDetails();
			if (!current() || !saved.isCurrent()) return;
			globalState.currentBatchId = destination === 'batch' ? saved.batch.id : null;
		}
		stopBatchReview();
		globalState.currentProject = null;
		globalState.currentPage = destination === 'batch' ? 'batch-workspace' : 'home';
	} catch {
		if (current() && !globalState.shared.wbwEdit.requestClose)
			await abortInvalidSession(batchId, reviewMessage('reviewSessionInvalid'));
	} finally {
		globalState.shared.batchReview.isNavigating = false;
	}
}

/** @param {Batch} batch Manifeste complet. @returns {BatchProjectItem[]} Parcours de navigation sans changer l'ordre enregistré. */
export function orderedReview(batch: Batch): BatchProjectItem[] {
	const ids = globalState.shared.batchReview.reviewIds;
	const workflow = BatchWorkspaceWorkflow.running.get(batch.id);
	const available = workflow
		? batch.projects.filter((item) => workflow.canOpen(item.projectId))
		: batch.projects;
	if (!ids) return available;
	const byId = new Map(available.map((item) => [item.projectId, item]));
	return ids.map((id) => byId.get(id)).filter((item): item is BatchProjectItem => !!item);
}
