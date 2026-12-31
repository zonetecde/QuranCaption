import { TrackType } from '$lib/classes/enums';
import { getProjectTranslationReviewCounts } from '../translations/TranslationFetchService';
import {
	createDefaultBatchTranslationState,
	Batch,
	createDefaultBatchExportState,
	createDefaultBatchSegmentationState,
	createDefaultBatchStyleState,
	type BatchDetail,
	type BatchProjectItem
} from '$lib/classes/project/Batch';
import { atomicWrite } from '$lib/platform/atomicWrite';

import { Utilities } from '$lib/core/Utilities';
import { BatchWorkspaceWorkflow } from './BatchWorkspaceWorkflow.svelte';
import type { ValidatedBatchRow } from '$lib/services/batch/batchCsv';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectService, parseProjectsBackup } from '$lib/services/project/ProjectService';
import { pruneOrphanedQuaCache } from '$lib/services/quran/QuaAudioCache';
import { join } from '@tauri-apps/api/path';
import { exists, readDir, readTextFile, remove } from '@tauri-apps/plugin-fs';
import { runAutoSegmentationFromImportedJsonForProject } from '../segmentation/run-imported';
import {
	classifyBatchSegmentationStatus,
	getBatchSegmentationReviewCounts
} from './BatchSegmentationReview';

export class BatchService {
	private static writes = new Map<number, Promise<void>>();
	private static batchesFolder = 'batches/';

	/**
	 * Retourne le dossier persistant des manifestes de batch.
	 * @returns {Promise<string>} Chemin absolu du dossier.
	 */
	static async getBatchesFolderPath(): Promise<string> {
		return ProjectService.ensureFolder(this.batchesFolder);
	}

	/**
	 * Sauvegarde un manifeste de batch.
	 * @param {Batch} batch Batch à sauvegarder.
	 * @returns {Promise<void>} Promesse résolue après l'écriture.
	 */
	static async save(batch: Batch): Promise<void> {
		const previous = this.writes.get(batch.id) ?? Promise.resolve();
		const next = previous
			.catch(() => {})
			.then(async () => {
				const path = await join(await this.getBatchesFolderPath(), String(batch.id) + '.json');
				await atomicWrite(path, JSON.stringify(batch.toJSON(), null, 2));
			});
		this.writes.set(batch.id, next);
		try {
			await next;
		} finally {
			if (this.writes.get(batch.id) === next) this.writes.delete(batch.id);
		}
	}

	/**
	 * Sauvegarde le statut d'un batch et actualise ses détails sur la homepage.
	 * @param {BatchDetail} detail Détails du batch à mettre à jour.
	 * @returns {Promise<void>} Promesse résolue après la sauvegarde.
	 */
	static async saveDetail(detail: BatchDetail): Promise<void> {
		const batch = await this.load(detail.id);
		batch.status = detail.status;
		await this.save(batch);
	}

	/**
	 * Charge un manifeste de batch.
	 * @param {number} batchId Identifiant du batch.
	 * @param {string | undefined} interruptedError Message utilisé lors de l'ouverture du workspace.
	 * @returns {Promise<Batch>} Batch désérialisé.
	 */
	static async load(batchId: number, interruptedError?: string): Promise<Batch> {
		// L'éditeur et les workers doivent enregistrer le même manifeste pendant la relecture.
		const active = BatchWorkspaceWorkflow.running.get(batchId)?.batch;
		if (active) return active;
		await this.writes.get(batchId);
		const filePath = await join(await this.getBatchesFolderPath(), `${batchId}.json`);
		if (!(await exists(filePath))) throw new Error(`Batch with ID ${batchId} not found.`);
		const batch = Batch.fromJSON(JSON.parse(await readTextFile(filePath))) as Batch;
		if (batch.version !== 1) throw new Error(`Unsupported batch version: ${batch.version}`);
		if (interruptedError) {
			await this.normalizeInterruptedMedia(batch, interruptedError);
			await this.normalizeInterruptedSegmentation(batch);
			await this.normalizeInterruptedTranslations(batch);
			await this.normalizeInterruptedStyle(batch);
			await this.normalizeInterruptedExport(batch);
		}
		return batch;
	}

	/**
	 * Charge tous les manifests de batch sauvegardés.
	 * @returns {Promise<Batch[]>} Batches restaurés dans leur format courant.
	 */
	static async loadAll(): Promise<Batch[]> {
		const batchesPath = await this.getBatchesFolderPath();
		const entries = await readDir(batchesPath);
		const batches: Batch[] = [];
		for (const entry of entries) {
			if (!entry.isFile || !entry.name?.endsWith('.json')) continue;
			const batchId = Number.parseInt(entry.name.replace('.json', ''), 10);
			if (Number.isFinite(batchId)) batches.push(await this.load(batchId));
		}
		return batches;
	}

	/**
	 * @param {unknown} payload Sauvegarde complète sélectionnée dans l'accueil ou les paramètres.
	 * @returns {Promise<object>} Bilans de restauration des projets et des lots.
	 */
	static async restoreBackup(payload: unknown) {
		const backup = parseProjectsBackup(payload);
		const projectResult = await ProjectService.importProjectsBackup(backup.projects);
		try {
			const batchResult = await this.importBatchesBackup(backup.batches, projectResult.members);
			return { projectResult, batchResult };
		} finally {
			// Ne pas exposer les nouveaux projets avant la fin des rattachements.
			await ProjectService.loadUserProjectsDetails();
		}
	}

	/**
	 * Importe des manifests de batch sans écraser ceux déjà présents.
	 * @param {Record<string, unknown>[]} batches Données Batch désérialisées du backup.
	 * @param {Map<number, number>} members Lots demandés par les projets réellement importés.
	 * @returns {Promise<{ imported: number; skipped: number; invalid: number }>} Résultat d'import.
	 */
	static async importBatchesBackup(
		batches: Record<string, unknown>[],
		members: Map<number, number>
	): Promise<{
		imported: number;
		skipped: number;
		invalid: number;
	}> {
		if (!Array.isArray(batches)) throw new Error('Backup batches must be an array.');
		const batchesPath = await this.getBatchesFolderPath();
		const entries = await readDir(batchesPath);
		const existingIds = new Set(
			entries
				.filter((entry) => entry.isFile && entry.name?.endsWith('.json'))
				.map((entry) => Number.parseInt(entry.name!.replace('.json', ''), 10))
				.filter(Number.isFinite)
		);

		let imported = 0;
		let skipped = 0;
		let invalid = 0;
		for (const rawBatch of batches) {
			const batchId = rawBatch?.id;
			if (typeof batchId !== 'number' || !Number.isFinite(batchId)) {
				invalid++;
				continue;
			}
			if (existingIds.has(batchId)) {
				skipped++;
				continue;
			}
			try {
				const batch = Batch.fromJSON(rawBatch) as Batch;
				const ids = new Set<number>();
				batch.projects = batch.projects.filter(({ projectId, order }) => {
					if (
						members.get(projectId) !== batchId ||
						!Number.isSafeInteger(order) ||
						ids.has(projectId)
					)
						return false;
					ids.add(projectId);
					return true;
				});
				batch.selectedProjectIds = batch.selectedProjectIds?.filter((id) => ids.has(id)) ?? null;
				await this.save(batch);
				existingIds.add(batchId);
				const linked = new Set<number>();
				try {
					for (const item of batch.projects) {
						await ProjectService.attachRestoredProject(item.projectId, batchId, item.order);
						linked.add(item.projectId);
					}
				} catch (error) {
					// Le reste demeure autonome si une écriture échoue au milieu du lot.
					batch.projects = batch.projects.filter((item) => linked.has(item.projectId));
					batch.selectedProjectIds =
						batch.selectedProjectIds?.filter((id) => linked.has(id)) ?? null;
					await this.save(batch);
					throw error;
				}
				imported++;
			} catch (error) {
				console.warn(`Failed to import backup batch ${batchId}:`, error);
				invalid++;
			}
		}
		await this.loadUserBatchesDetails();
		return { imported, skipped, invalid };
	}

	/**
	 * Convertit les opérations média abandonnées en échecs relançables.
	 * @param {Batch} batch Batch venant d'être chargé.
	 * @param {string} error Message localisé à conserver dans le manifeste.
	 * @returns {Promise<boolean>} `true` lorsqu'une sauvegarde a été nécessaire.
	 */
	static async normalizeInterruptedMedia(batch: Batch, error: string): Promise<boolean> {
		let changed = false;
		for (const project of batch.projects) {
			if (project.media.status !== 'queued' && project.media.status !== 'processing') continue;
			project.media.status = 'failed';
			project.media.error = error;
			changed = true;
		}
		if (changed) {
			batch.updatedAt = new Date();
			await this.save(batch);
		}
		return changed;
	}

	/**
	 * Convertit les segmentations abandonnées en échecs relançables sans supprimer leurs clips.
	 * @param {Batch} batch Batch venant d'être chargé.
	 * @returns {Promise<boolean>} `true` lorsqu'une sauvegarde a été nécessaire.
	 */
	static async normalizeInterruptedSegmentation(batch: Batch): Promise<boolean> {
		let changed = false;
		for (const project of batch.projects) {
			if (project.segmentation.status !== 'queued' && project.segmentation.status !== 'processing')
				continue;
			project.segmentation.status = 'failed';
			project.segmentation.error = 'SEGMENTATION_INTERRUPTED';
			project.segmentation.completedAt = new Date();
			changed = true;
		}
		if (changed) {
			batch.updatedAt = new Date();
			await this.save(batch);
		}
		return changed;
	}

	/**
	 * Convertit les opérations de traduction abandonnées en échecs relançables.
	 * @param {Batch} batch Batch venant d'être chargé.
	 * @returns {Promise<boolean>} `true` lorsqu'une sauvegarde a été nécessaire.
	 */
	static async normalizeInterruptedTranslations(batch: Batch): Promise<boolean> {
		let changed = false;
		for (const project of batch.projects) {
			for (const state of Object.values(project.translations)) {
				if (state.status !== 'adding' && state.status !== 'fetching') continue;
				state.status = 'failed';
				state.error = 'TRANSLATION_INTERRUPTED';
				state.progress = 0;
				changed = true;
			}
		}
		if (changed) {
			batch.updatedAt = new Date();
			await this.save(batch);
		}
		return changed;
	}

	/**
	 * Convertit une application de style abandonnée en échec relançable.
	 * @param {Batch} batch Batch venant d'être chargé.
	 * @returns {Promise<boolean>} `true` lorsqu'une sauvegarde a été nécessaire.
	 */
	static async normalizeInterruptedStyle(batch: Batch): Promise<boolean> {
		let changed = false;
		for (const project of batch.projects) {
			if (project.style.status !== 'queued' && project.style.status !== 'processing') continue;
			project.style.status = 'failed';
			project.style.error = 'STYLE_INTERRUPTED';
			project.style.progress = 0;
			changed = true;
		}
		if (changed) {
			batch.updatedAt = new Date();
			await this.save(batch);
		}
		return changed;
	}

	/**
	 * Convertit un export Batch abandonné en échec relançable.
	 * @param {Batch} batch Batch venant d'être chargé.
	 * @returns {Promise<boolean>} `true` lorsqu'une sauvegarde a été nécessaire.
	 */
	static async normalizeInterruptedExport(batch: Batch): Promise<boolean> {
		let changed = false;
		for (const output of [
			...batch.projects.map((p) => p.export),
			...batch.variants.flatMap((v) => Object.values(v.outputs))
		]) {
			if (output.status !== 'queued' && output.status !== 'processing') continue;
			output.status = 'failed';
			output.error = 'EXPORT_INTERRUPTED';
			output.progress = 0;
			changed = true;
		}
		if (changed) {
			batch.updatedAt = new Date();
			await this.save(batch);
		}
		return changed;
	}

	/**
	 * Supprime tous les projets d'un batch puis son manifeste.
	 * @param {number} batchId Identifiant du batch.
	 * @returns {Promise<void>} Promesse résolue après la suppression éventuelle.
	 */
	static async delete(batchId: number): Promise<void> {
		const filePath = await join(await this.getBatchesFolderPath(), `${batchId}.json`);
		if (!(await exists(filePath))) return;
		const batch = await this.load(batchId);
		await ProjectService.deleteMany(
			batch.projects.map((project) => project.projectId),
			false,
			batchId
		);
		await pruneOrphanedQuaCache();
		await remove(filePath);
		globalState.userBatchDetails = globalState.userBatchDetails.filter(
			(detail) => detail.id !== batchId
		);
		if (globalState.currentBatchId === batchId) globalState.currentBatchId = null;
		await ProjectService.loadUserProjectsDetails();
	}

	/**
	 * Détache les projets d'un batch puis supprime uniquement son manifeste.
	 * @param {number} batchId Identifiant du batch à dissoudre.
	 * @returns {Promise<void>} Promesse résolue après le détachement des projets.
	 */
	static async dissolve(batchId: number): Promise<void> {
		const filePath = await join(await this.getBatchesFolderPath(), `${batchId}.json`);
		if (!(await exists(filePath))) return;
		const batch = await this.load(batchId);
		for (const item of batch.projects) {
			const project = await ProjectService.load(item.projectId);
			if (project.detail.batchId !== batchId) continue;
			project.detail.batchId = null;
			project.detail.batchOrder = null;
			project.detail.updateTimestamp();
			await ProjectService.saveAndIndex(project, false);
		}
		await remove(filePath);
		globalState.userBatchDetails = globalState.userBatchDetails.filter(
			(detail) => detail.id !== batchId
		);
		if (globalState.currentBatchId === batchId) globalState.currentBatchId = null;
		await ProjectService.loadUserProjectsDetails();
	}

	/**
	 * Supprime des projets d'un batch et sauvegarde son manifeste.
	 * @param {Batch} batch Batch à modifier.
	 * @param {number[]} projectIds Identifiants des projets à supprimer.
	 * @returns {Promise<void>} Promesse résolue après la suppression et le rafraîchissement.
	 */
	static async deleteProjects(batch: Batch, projectIds: number[]): Promise<void> {
		const selectedIds = new Set(projectIds);
		await ProjectService.deleteMany(
			batch.projects
				.filter((project) => selectedIds.has(project.projectId))
				.map((project) => project.projectId),
			false,
			batch.id
		);
		await pruneOrphanedQuaCache();
		batch.projects = batch.projects.filter((project) => !selectedIds.has(project.projectId));
		if (batch.selectedProjectIds !== null) {
			batch.selectedProjectIds = batch.selectedProjectIds.filter(
				(projectId) => !selectedIds.has(projectId)
			);
		}
		batch.updatedAt = new Date();
		await this.save(batch);
		await Promise.all([ProjectService.loadUserProjectsDetails(), this.loadUserBatchesDetails()]);
	}

	/**
	 * Charge les métadonnées légères de tous les batches pour la homepage.
	 * @returns {Promise<BatchDetail[]>} Détails triés par dernière modification.
	 */
	static async loadUserBatchesDetails(): Promise<BatchDetail[]> {
		try {
			const batchesPath = await this.getBatchesFolderPath();
			const entries = await readDir(batchesPath);
			const details = (
				await Promise.all(
					entries
						.filter((entry) => entry.isFile && entry.name?.endsWith('.json'))
						.map(async (entry) => {
							try {
								const batchId = Number.parseInt(entry.name!.replace('.json', ''), 10);
								return Number.isFinite(batchId) ? (await this.load(batchId)).toDetail() : null;
							} catch (error) {
								console.warn(`Impossible de charger le batch ${entry.name}:`, error);
								return null;
							}
						})
				)
			).filter((detail): detail is BatchDetail => detail !== null);
			details.sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime());
			globalState.userBatchDetails = details;
			return details;
		} catch {
			globalState.userBatchDetails = [];
			return [];
		}
	}

	/**
	 * Crée les projets validés puis leur manifeste, avec rollback en cas d'échec.
	 * @param {string} name Nom validé du batch.
	 * @param {ValidatedBatchRow[]} rows Lignes CSV validées dans leur ordre d'origine.
	 * @returns {Promise<Batch>} Batch créé et sauvegardé.
	 */
	static async createBatch(
		name: string,
		rows: ValidatedBatchRow[],
		kind: Batch['kind'] = 'recitation',
		existing?: Batch
	): Promise<Batch> {
		const batch = existing ?? new Batch(name.trim());
		batch.kind = existing?.kind ?? kind;
		const initial = batch.projects.length;
		const first = Math.max(0, ...batch.projects.map((p) => p.order));
		const batchesPath = await this.getBatchesFolderPath();
		while (!existing && (await exists(await join(batchesPath, `${batch.id}.json`)))) {
			batch.id = Utilities.randomId();
		}
		const createdProjectIds: number[] = [];

		try {
			for (const row of rows) {
				if (row.errors?.length) throw new Error('INVALID_ROW');
				const project = await ProjectService.createEmptyProject({
					name: row.projectName,
					reciter: row.reciter,
					batchId: batch.id,
					batchOrder: first + row.order,
					kind: batch.kind,
					speaker: row.reciter
				});
				createdProjectIds.push(project.detail.id);
				const segmentation = createDefaultBatchSegmentationState();
				if (row.segmentationJsonPath) {
					const startedAt = new Date();
					if (batch.kind === 'speech') throw new Error('INVALID_SEGMENTATION');
					const result = await runAutoSegmentationFromImportedJsonForProject(
						project,
						await readTextFile(row.segmentationJsonPath),
						{}
					);
					if (!result || result.status !== 'completed') {
						throw new Error(
							result?.status === 'failed' ? result.message : 'SEGMENTATION_JSON_IMPORT_FAILED'
						);
					}
					const review = getBatchSegmentationReviewCounts(project);
					segmentation.status = classifyBatchSegmentationStatus('not_started', review);
					segmentation.progress = 100;
					segmentation.segmentsApplied = result.segmentsApplied;
					segmentation.review = review;
					segmentation.startedAt = startedAt;
					segmentation.completedAt = new Date();
					project.detail.updateTimestamp();
					await ProjectService.save(project);
				}
				const item: BatchProjectItem = {
					order: first + row.order,
					projectId: project.detail.id,
					projectName: row.projectName,
					reciter: row.reciter,
					source: row.batchSource,
					preferredMode: row.preferredMode,
					catalog: row.catalog,
					media: {
						status: 'pending',
						progress: 0,
						error: null,
						resolvedAssetPath: null,
						mode: null,
						assetId: null
					},
					segmentation,
					translations: {},
					style: createDefaultBatchStyleState(),
					export: createDefaultBatchExportState()
				};
				batch.projects.push(item);
			}

			await this.save(batch);
			await Promise.all([ProjectService.loadUserProjectsDetails(), this.loadUserBatchesDetails()]);
			return batch;
		} catch (error) {
			await Promise.allSettled(
				createdProjectIds.map((projectId) => ProjectService.delete(projectId))
			);
			batch.projects.splice(initial);
			if (existing) await this.save(batch);
			else await this.delete(batch.id).catch(() => undefined);
			throw error;
		}
	}
	/** Rattache un projet autonome après contrôle du propriétaire.
	 * @param {Batch} batch Lot de destination.
	 * @param {number} id Projet à rattacher.
	 * @param {boolean} copy Créer une copie indépendante.
	 * @returns {Promise<void>} Publication du membre.
	 */
	static async attach(batch: Batch, id: number, copy = false): Promise<void> {
		const project = copy ? await ProjectService.duplicate(id) : await ProjectService.load(id);
		if (project.kind !== batch.kind || project.detail.batchId !== null)
			throw new Error('INVALID_BATCH_MEMBER');
		const { detail, content } = project;
		const order = Math.max(0, ...batch.projects.map((p) => p.order)) + 1;
		const asset = content.assets.find((a) =>
			content.timeline.tracks.some(
				(t) => t.type === TrackType.Audio && t.clips.some((c) => Reflect.get(c, 'assetId') === a.id)
			)
		);
		const segmentation = createDefaultBatchSegmentationState();
		const count = content.timeline.getSubtitleTrack().clips.length;
		if (count) {
			segmentation.segmentsApplied = count;
			segmentation.progress = 100;
			segmentation.review = getBatchSegmentationReviewCounts(project);
			segmentation.status = classifyBatchSegmentationStatus('not_started', segmentation.review);
		}
		const translations: BatchProjectItem['translations'] = {};
		for (const e of content.projectTranslation.addedTranslationEditions) {
			const state = createDefaultBatchTranslationState({
				editionName: e.name,
				editionAuthor: e.author,
				editionLanguage: e.language
			});
			state.review = getProjectTranslationReviewCounts(project, e.name);
			state.status = state.review.pending ? 'needs_review' : 'auto_verified';
			translations[e.name] = state;
		}
		const item: BatchProjectItem = {
			projectId: detail.id,
			order,
			projectName: detail.name,
			reciter: detail.reciter,
			durationMs: detail.duration.ms,
			source: { kind: 'file', value: asset?.filePath ?? '' },
			segmentation,
			translations,
			style: createDefaultBatchStyleState(),
			export: createDefaultBatchExportState(),
			media: {
				status: asset ? 'completed' : 'pending',
				progress: asset ? 100 : 0,
				error: null,
				resolvedAssetPath: asset?.filePath ?? null,
				mode: null,
				assetId: asset?.id ?? null
			}
		};
		batch.projects.push(item);
		try {
			await this.save(batch);
			detail.batchId = batch.id;
			detail.batchOrder = order;
			await ProjectService.saveAndIndex(project, false);
		} catch (error) {
			batch.projects.pop();
			await this.save(batch);
			throw error;
		}
	}
}
