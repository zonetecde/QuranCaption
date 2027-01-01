import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { scheduleThumbnail } from '../project/projectThumbnail';
import { importStylePreset } from '$lib/services/styles/StylePresetApplicationService';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetType, SourceType, TrackType } from '$lib/classes/enums';
import { type Batch, type BatchProjectItem } from '$lib/classes/project/Batch';
import { type Project } from '$lib/classes/project/Project';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { projectTask } from '$lib/services/providers/projectTask';
import type { SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
import { BatchService } from './BatchService';
import { ProjectService } from '../project/ProjectService';
import { runBatchProjects } from './BatchWorkspaceWorkflow.svelte';

export const BATCH_STYLE_CONCURRENCY = 3;

export interface BatchStyleProgress {
	active: number;
	completed: number;
	failed: number;
	remaining: number;
	total: number;
}

type BatchStyleUpdate = (item: BatchProjectItem, progress: BatchStyleProgress) => void;

export interface BatchStyleServiceOptions {
	loadProject?: (projectId: number) => Promise<Project>;
	saveProject?: (project: Project) => Promise<void>;
	saveBatch?: (batch: Batch) => Promise<void>;
	applyPreset?: (project: Project, preset: SavedVideoStylePreset) => Promise<void>;
	onUpdate?: BatchStyleUpdate;
}

/**
 * Prépare le média hors du projet avant de remplacer sa piste vidéo en une commande.
 * @param {Project} project Projet chargé pour le lot.
 * @param {string} filePath Chemin local du média.
 * @param {AssetType.Image | AssetType.Video} type Type choisi.
 * @returns {Promise<boolean>} Vrai si le média est valide et que le projet est resté inchangé.
 */
export async function setBatchBackground(
	project: Project,
	filePath: string,
	type: AssetType.Image | AssetType.Video
): Promise<boolean> {
	const current = projectTask(project, true);
	const asset = new Asset(filePath, undefined, SourceType.Local, { suppressUiEffects: true });
	if (asset.type !== type) return false;
	await asset.ensureDurationLoaded();
	if (!current() || !asset.exists || asset.hasDurationLoadError()) return false;
	const { content } = project;
	const videoTrack = content.timeline.getMediaTrack(TrackType.Video);
	if (
		videoTrack.locked ||
		videoTrack.clips.some(
			(clip) =>
				clip.linkId != null ||
				(clip instanceof AssetClip &&
					content.getAssetById(clip.assetId)?.metadata.batchPrimaryMedia)
		)
	)
		return false;
	const endTime =
		type === AssetType.Image
			? 0
			: Math.max(
					0,
					...content.timeline.tracks
						.filter((track) => track.type === TrackType.Audio)
						.map((track) => track.getDuration().ms)
				);
	const clip = new AssetClip(0, endTime, asset.id);
	if (type === AssetType.Video) clip.loopToClipEnd = true;
	getProjectSession(project).history.track('set batch background', () => {
		content.addAssetHeadless(asset);
		videoTrack.clips = [clip];
		if (videoTrack.transitions.length) videoTrack.transitions = [];
	});
	return true;
}

export class BatchStyleService {
	private readonly loadProject: NonNullable<BatchStyleServiceOptions['loadProject']>;
	private readonly saveProject: NonNullable<BatchStyleServiceOptions['saveProject']>;
	private readonly saveBatch: NonNullable<BatchStyleServiceOptions['saveBatch']>;
	private readonly applyPreset: NonNullable<BatchStyleServiceOptions['applyPreset']>;
	private readonly onUpdate?: BatchStyleUpdate;
	private saveChain: Promise<void> = Promise.resolve();

	/**
	 * Crée l'orchestrateur project-scoped avec des dépendances injectables pour les tests.
	 * @param {BatchStyleServiceOptions} options Dépendances et callback de progression.
	 */
	constructor(options: BatchStyleServiceOptions = {}) {
		this.loadProject = options.loadProject ?? ProjectService.load.bind(ProjectService);
		this.saveProject = options.saveProject ?? ProjectService.saveAndIndex.bind(ProjectService);
		this.saveBatch = options.saveBatch ?? BatchService.save.bind(BatchService);
		this.applyPreset =
			options.applyPreset ??
			(async (project, preset) => {
				if (!(await importStylePreset(project, preset.data))) throw new Error('Stale style preset');
			});
		this.onUpdate = options.onUpdate;
	}

	/**
	 * Applique un preset unique aux projets fournis avec trois workers maximum.
	 * @param {Batch} batch Batch complet à modifier.
	 * @param {BatchProjectItem[]} selectedItems Projets cochés à modifier.
	 * @param {SavedVideoStylePreset} preset Preset local sélectionné.
	 * @returns {Promise<BatchStyleProgress>} Résumé final de l'exécution.
	 */
	async run(
		batch: Batch,
		selectedItems: BatchProjectItem[],
		preset: SavedVideoStylePreset
	): Promise<BatchStyleProgress> {
		const items = [...selectedItems].sort((left, right) => left.order - right.order);
		for (const item of items) {
			item.style = {
				status: 'queued',
				presetId: preset.id,
				presetName: preset.name,
				progress: 0,
				error: null,
				appliedAt: null
			};
		}
		await this.persist(batch);

		let active = 0;
		let completed = 0;
		let failed = 0;
		await runBatchProjects(batch, 'style', items, BATCH_STYLE_CONCURRENCY, async (item) => {
			active++;
			item.style.status = 'processing';
			item.style.progress = 10;
			this.notify(
				item,
				active,
				completed,
				failed,
				items.length - completed - failed - active,
				items.length
			);
			await this.persist(batch);
			try {
				const project = await this.loadProject(item.projectId);
				await this.applyPreset(project, preset);
				await this.saveProject(project);
				if (
					project.kind !== 'speech' &&
					project.detail.batchOrder !== null &&
					project.detail.batchOrder <= 4
				)
					scheduleThumbnail(project);
				item.style.status = 'completed';
				item.style.progress = 100;
				item.style.appliedAt = new Date();
				completed++;
			} catch (error) {
				AnalyticsService.diagnose('batch_style', 'apply', error);
				item.style.status = 'failed';
				item.style.progress = 0;
				item.style.error = String(error);
				failed++;
			} finally {
				active--;
				this.notify(
					item,
					active,
					completed,
					failed,
					items.length - completed - failed - active,
					items.length
				);
				await this.persist(batch);
			}
		});
		await this.saveChain;
		return { active: 0, completed, failed, remaining: 0, total: items.length };
	}

	/**
	 * Sérialise les écritures du manifeste produites par les workers concurrents.
	 * @param {Batch} batch Batch à persister.
	 * @returns {Promise<void>} Écriture ajoutée à la chaîne.
	 */
	private persist(batch: Batch): Promise<void> {
		batch.updatedAt = new Date();
		this.saveChain = this.saveChain.catch(() => undefined).then(() => this.saveBatch(batch));
		return this.saveChain;
	}

	/**
	 * Publie un instantané stable de la progression globale.
	 * @param {BatchProjectItem} item Projet venant de changer.
	 * @param {number} active Nombre de workers actifs.
	 * @param {number} completed Nombre de succès.
	 * @param {number} failed Nombre d'échecs.
	 * @param {number} remaining Nombre de projets en attente.
	 * @param {number} total Nombre total de projets.
	 * @returns {void}
	 */
	private notify(
		item: BatchProjectItem,
		active: number,
		completed: number,
		failed: number,
		remaining: number,
		total: number
	): void {
		this.onUpdate?.(item, { active, completed, failed, remaining, total });
	}
}
