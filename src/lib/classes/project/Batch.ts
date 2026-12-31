import { Utilities } from '$lib/core/Utilities';
import { SerializableBase } from '../serialization/SerializableBase';
import { Status } from './Status';

export type BatchSource = { kind: 'url'; value: string } | { kind: 'file'; value: string };

export type BatchMediaStatus = 'pending' | 'queued' | 'processing' | 'completed' | 'failed';

export type BatchMediaMode = 'audio_only' | 'audio_video';

export interface BatchMediaState {
	status: BatchMediaStatus;
	progress: number;
	error: string | null;
	resolvedAssetPath: string | null;
	mode: BatchMediaMode | null;
	assetId: number | null;
}

export type BatchSegmentationStatus =
	| 'not_started'
	| 'queued'
	| 'processing'
	| 'auto_verified'
	| 'needs_review'
	| 'manually_verified'
	| 'failed';

export interface BatchSegmentationReviewCounts {
	total: number;
	pending: number;
	lowConfidence: number;
	coverage: number;
	long: number;
}

export interface BatchSegmentationSettingsSnapshot {
	mode: 'api' | 'local';
	model: string;
	device: string | null;
	includeWbwTimestamps: boolean;
	padLeftMs?: number;
	padRightMs?: number;
	riwayah?: 'hafs' | 'warsh' | 'qalun' | 'shuba';
}

export interface BatchSegmentationState {
	status: BatchSegmentationStatus;
	progress: number;
	error: string | null;
	segmentsApplied: number;
	review: BatchSegmentationReviewCounts;
	settingsSnapshot: BatchSegmentationSettingsSnapshot | null;
	startedAt: Date | null;
	completedAt: Date | null;
}

export type BatchTranslationStatus =
	| 'not_added'
	| 'adding'
	| 'ready_to_fetch'
	| 'fetching'
	| 'auto_verified'
	| 'needs_review'
	| 'manually_verified'
	| 'failed';

export interface BatchTranslationReviewCounts {
	total: number;
	complete: number;
	pending: number;
	fetched: number;
	toReview: number;
	errors: number;
}

export interface BatchProjectTranslationState {
	editionName: string;
	editionAuthor: string;
	editionLanguage: string;
	status: BatchTranslationStatus;
	progress: number;
	error: string | null;
	review: BatchTranslationReviewCounts;
	addedAt: Date | null;
	fetchedAt: Date | null;
	completedAt: Date | null;
}

export type BatchStyleStatus = 'not_applied' | 'queued' | 'processing' | 'completed' | 'failed';

export interface BatchStyleState {
	status: BatchStyleStatus;
	presetId: number | null;
	presetName: string | null;
	progress: number;
	error: string | null;
	appliedAt: Date | null;
}

export type BatchExportStatus = 'not_started' | 'queued' | 'processing' | 'completed' | 'failed';

export interface BatchExportState {
	sourceStamp?: number;
	destinationKey?: string;
	stale?: boolean;
	status: BatchExportStatus;
	progress: number;
	outputPath: string | null;
	error: string | null;
	exportedAt: Date | null;
}

/**
 * Crée l'état persistant initial d'une application de style Batch.
 * @returns {BatchStyleState} État initial sans preset appliqué.
 */
export function createDefaultBatchStyleState(): BatchStyleState {
	return {
		status: 'not_applied',
		presetId: null,
		presetName: null,
		progress: 0,
		error: null,
		appliedAt: null
	};
}

/**
 * Crée l'état persistant initial d'un export Batch.
 * @returns {BatchExportState} État initial sans export.
 */
export function createDefaultBatchExportState(): BatchExportState {
	return {
		status: 'not_started',
		progress: 0,
		outputPath: null,
		error: null,
		exportedAt: null
	};
}

/**
 * Crée l'état persistant d'une édition de traduction dans un projet Batch.
 * @param {Pick<BatchProjectTranslationState, 'editionName' | 'editionAuthor' | 'editionLanguage'>} edition Métadonnées de l'édition.
 * @returns {BatchProjectTranslationState} État initial sans texte de traduction.
 */
export function createDefaultBatchTranslationState(
	edition: Pick<BatchProjectTranslationState, 'editionName' | 'editionAuthor' | 'editionLanguage'>
): BatchProjectTranslationState {
	return {
		...edition,
		status: 'not_added',
		progress: 0,
		error: null,
		review: { total: 0, complete: 0, pending: 0, fetched: 0, toReview: 0, errors: 0 },
		addedAt: null,
		fetchedAt: null,
		completedAt: null
	};
}

/**
 * Crée l'état de segmentation d'un projet Batch.
 * @returns {BatchSegmentationState} État initial indépendant.
 */
export function createDefaultBatchSegmentationState(): BatchSegmentationState {
	return {
		status: 'not_started',
		progress: 0,
		error: null,
		segmentsApplied: 0,
		review: {
			total: 0,
			pending: 0,
			lowConfidence: 0,
			coverage: 0,
			long: 0
		},
		settingsSnapshot: null,
		startedAt: null,
		completedAt: null
	};
}

export interface BatchVariant {
	id: number;
	name: string;
	editions: string[] | null;
	presetId: number | null;
	preset?: import('../styles/types').VideoStyleFileData;
	presetName?: string;
	matching: { mode: 'matchAuto' | 'matchKeep' | 'matchCustom'; choices: Record<string, string> };
	width?: number;
	height?: number;
	folder: string;
	pattern: string;
	fps: number;
	codec?: 'h264' | 'h265';
	bitrate?: number;
	enabled?: boolean;
	outputs: Record<number, BatchExportState>;
}

export interface BatchProjectItem {
	durationMs?: number;
	preferredMode?: BatchMediaMode;
	catalog?: { recitationId: number; surahId: number };
	order: number;
	projectId: number;
	projectName: string;
	reciter: string;
	source: BatchSource;
	media: BatchMediaState;
	segmentation: BatchSegmentationState;
	translations: Record<string, BatchProjectTranslationState>;
	style: BatchStyleState;
	export: BatchExportState;
}

/**
 * Indique si la segmentation d'un projet autorise les prochaines étapes Batch.
 * @param {BatchProjectItem} item Projet Batch à vérifier.
 * @returns {boolean} `true` après validation automatique ou manuelle.
 */
export function isBatchProjectSegmentationVerified(item: BatchProjectItem): boolean {
	return (
		item.segmentation.status === 'auto_verified' || item.segmentation.status === 'manually_verified'
	);
}

/** @param {BatchProjectItem} item Projet cible. @returns {boolean} Segmentation terminée, même si sa relecture reste à faire. */
export function canAddBatchEdition(item: BatchProjectItem): boolean {
	return isBatchProjectSegmentationVerified(item) || item.segmentation.status === 'needs_review';
}

export interface BatchDetail {
	kind?: 'recitation' | 'speech';
	id: number;
	name: string;
	createdAt: Date;
	updatedAt: Date;
	projectCount: number;
	reciter: string | null;
	importedMediaCount: number;
	status: Status;
}

export class Batch extends SerializableBase {
	static NAME_MAX_LENGTH = 80;

	version = 1 as const;
	kind: 'recitation' | 'speech' = 'recitation';
	variants: BatchVariant[] = [];
	sharedElements: Record<string, Record<number, number>> = {};
	id: number;
	name: string;
	createdAt: Date;
	updatedAt: Date;
	status: Status;
	projects: BatchProjectItem[];
	selectedProjectIds: number[] | null;

	/**
	 * Crée un manifeste de batch persistant.
	 * @param {string} name Nom du batch.
	 * @param {BatchProjectItem[]} projects Projets liés au batch dans leur ordre d'import.
	 * @param {number} id Identifiant du batch.
	 * @param {Date} createdAt Date de création.
	 * @param {Date} updatedAt Date de dernière modification.
	 * @param {number[] | null} selectedProjectIds Sélection sauvegardée, ou `null` sans sélection.
	 */
	constructor(
		name: string = '',
		projects: BatchProjectItem[] = [],
		id: number = Utilities.randomId(),
		createdAt: Date = new Date(),
		updatedAt: Date = createdAt,
		selectedProjectIds: number[] | null = null,
		status: Status = Status.NOT_SET
	) {
		super();
		this.id = id;
		this.name = name;
		this.createdAt = createdAt;
		this.updatedAt = updatedAt;
		this.status = status;
		this.projects = projects;
		this.selectedProjectIds = selectedProjectIds;
	}

	/**
	 * Produit les métadonnées légères nécessaires à la homepage.
	 * @returns {BatchDetail} Détails du batch sans charger ses projets complets.
	 */
	toDetail(): BatchDetail {
		const reciters = new Set(this.projects.map((project) => project.reciter));
		return {
			id: this.id,
			kind: this.kind,
			name: this.name,
			createdAt: this.createdAt,
			updatedAt: this.updatedAt,
			projectCount: this.projects.length,
			reciter: reciters.size === 1 ? (reciters.values().next().value ?? null) : null,
			importedMediaCount: this.projects.filter((project) => project.media.status === 'completed')
				.length,
			status: this.status
		};
	}

	/**
	 * Restaure un manifeste de batch depuis sa représentation JSON.
	 * @param {Record<string, unknown>} data Données sérialisées du batch.
	 * @returns {T} Batch restauré avec ses dates et états média.
	 */
	static override fromJSON<T extends SerializableBase>(
		this: unknown,
		data: Record<string, unknown>
	): T {
		if (data.version !== 1) {
			throw new Error(`Unsupported batch version: ${String(data.version)}`);
		}
		const projects = Array.isArray(data.projects)
			? data.projects.map((rawProject) => {
					const project = rawProject as Partial<BatchProjectItem>;
					const segmentation = project.segmentation ?? createDefaultBatchSegmentationState();
					const style = project.style ?? createDefaultBatchStyleState();
					const exportState = project.export ?? createDefaultBatchExportState();
					const translations = Object.fromEntries(
						Object.entries(project.translations ?? {}).map(([editionName, rawState]) => {
							const state = rawState as Partial<BatchProjectTranslationState>;
							return [
								editionName,
								{
									...createDefaultBatchTranslationState({
										editionName,
										editionAuthor: String(state.editionAuthor ?? ''),
										editionLanguage: String(state.editionLanguage ?? '')
									}),
									...state,
									review: {
										...createDefaultBatchTranslationState({
											editionName,
											editionAuthor: '',
											editionLanguage: ''
										}).review,
										...(state.review ?? {})
									},
									addedAt: state.addedAt ? new Date(state.addedAt) : null,
									fetchedAt: state.fetchedAt ? new Date(state.fetchedAt) : null,
									completedAt: state.completedAt ? new Date(state.completedAt) : null
								}
							];
						})
					);
					return {
						order: Number(project.order),
						durationMs: project.durationMs,
						preferredMode: project.preferredMode,
						catalog: project.catalog,
						projectId: Number(project.projectId),
						projectName: String(project.projectName ?? ''),
						reciter: String(project.reciter ?? ''),
						source: project.source as BatchSource,
						media: {
							status: project.media?.status ?? 'pending',
							progress: project.media?.progress ?? 0,
							error: project.media?.error ?? null,
							resolvedAssetPath: project.media?.resolvedAssetPath ?? null,
							mode: project.media?.mode ?? null,
							assetId: project.media?.assetId ?? null
						},
						segmentation: {
							...createDefaultBatchSegmentationState(),
							...segmentation,
							review: {
								...createDefaultBatchSegmentationState().review,
								...(segmentation.review ?? {})
							},
							startedAt: segmentation.startedAt ? new Date(segmentation.startedAt) : null,
							completedAt: segmentation.completedAt ? new Date(segmentation.completedAt) : null
						},
						translations,
						style: {
							...createDefaultBatchStyleState(),
							...style,
							appliedAt: style.appliedAt ? new Date(style.appliedAt) : null
						},
						export: {
							...createDefaultBatchExportState(),
							...exportState,
							exportedAt: exportState.exportedAt ? new Date(exportState.exportedAt) : null
						}
					};
				})
			: [];

		const batch = new Batch(
			String(data.name ?? ''),
			projects,
			Number(data.id),
			new Date(String(data.createdAt)),
			new Date(String(data.updatedAt)),
			Array.isArray(data.selectedProjectIds)
				? data.selectedProjectIds
						.map(Number)
						.filter(
							(projectId) =>
								Number.isFinite(projectId) &&
								projects.some((project) => project.projectId === projectId)
						)
				: null,
			data.status
				? (Status.fromJSON(data.status as Record<string, unknown>) as Status)
				: Status.NOT_SET
		);
		batch.kind = data.kind === 'speech' ? 'speech' : 'recitation';
		batch.sharedElements = (data.sharedElements ?? {}) as Batch['sharedElements'];
		if (Array.isArray(data.variants)) batch.variants = data.variants;
		return batch as unknown as T;
	}
}

SerializableBase.registerChildClass(Batch, 'status', Status);
