import { taskMessages } from '$lib/i18n/tasks';
import { retained, writable } from '$lib/editor/session/taskLocks';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { deleteThumbnail, scheduleThumbnail } from './projectThumbnail';
import { withMediaRemoval } from '$lib/platform/mediaRemoval';
import { type ProjectKind, Project } from '$lib/classes/project/Project';
import { editorSignal, getProjectSession } from '$lib/editor/session/projectSession';
import { readProjectFile, type ProjectFile } from '$lib/core/document';
import { decodeProject, encodeProject, editorCodec } from '$lib/editor/session/projectFile';
import { ProjectStore } from '$lib/core/ProjectStore';
import { projectFiles } from '$lib/platform/atomicWrite';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Utilities } from '$lib/core/Utilities';
import { readDir, remove, copyFile, exists, mkdir, rename } from '@tauri-apps/plugin-fs';
import { v4Path } from '$lib/platform/appData';
import { join } from '@tauri-apps/api/path';
import { invoke } from '@tauri-apps/api/core';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	projectJsonReferencesQuaCache,
	pruneOrphanedQuaCache
} from '$lib/services/quran/QuaAudioCache';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import type { ImportedProjectPayload } from '$lib/classes/project/importedProject';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { applySubtitleCreationLayout } from '$lib/classes/styles/VideoStyleFactory';

export type LibraryChange =
	| 'toggleStar'
	| { name: string }
	| { reciter: string }
	| { status: ProjectDetail['status'] };

export type ProjectVideoFormat = 'landscape' | 'portrait' | 'square';
export type ProjectVideoQuality = '720p' | '1080p' | '1440p' | '2160p';

/**
 * Résout les dimensions d'un format et d'une qualité vidéo prédéfinis.
 * @param {ProjectVideoFormat} format Format paysage, portrait ou carré.
 * @param {ProjectVideoQuality} quality Qualité vidéo sélectionnée.
 * @returns {{ width: number; height: number }} Dimensions correspondantes.
 */
export function getProjectVideoDimensions(
	format: ProjectVideoFormat,
	quality: ProjectVideoQuality
): { width: number; height: number } {
	const [width, height] = {
		'720p': [1280, 720],
		'1080p': [1920, 1080],
		'1440p': [2560, 1440],
		'2160p': [3840, 2160]
	}[quality];
	if (format === 'portrait') return { width: height, height: width };
	if (format === 'square') return { width: height, height };
	return { width, height };
}

export interface CreateEmptyProjectOptions {
	name: string;
	kind?: ProjectKind;
	speaker?: string;
	reciter?: string;
	batchId?: number | null;
	batchOrder?: number | null;
	videoDimensions?: { width: number; height: number };
}

/**
 * Applique les dimensions choisies et le preset texte adapté à l'orientation d'un nouveau projet.
 * @param {ProjectContent} content Contenu initial du projet.
 * @param {{ width: number; height: number }} videoDimensions Dimensions vidéo sélectionnées.
 * @returns {void}
 */
export function applyProjectCreationPreset(
	content: ProjectContent,
	videoDimensions: { width: number; height: number },
	kind: ProjectKind = 'recitation'
): void {
	const dimensionStyle = content.videoStyle
		.getStylesOfTarget('global')
		.findStyle('video-dimension');
	if (dimensionStyle) dimensionStyle.value = videoDimensions;
	const antiCollision = content.videoStyle.getStylesOfTarget('global').findStyle('anti-collision');
	if (antiCollision) antiCollision.value = false;
	const portrait = videoDimensions.width < videoDimensions.height;
	for (const styles of content.videoStyle.styles) {
		if (
			styles.target === 'arabic' ||
			(kind === 'speech' &&
				(styles.target === 'arabic-quran' || styles.target === 'arabic-citation'))
		)
			applySubtitleCreationLayout(styles, 'arabic', portrait, kind);
		else if (styles.target !== 'global')
			applySubtitleCreationLayout(styles, 'translation', portrait, kind);
	}
}

export interface ParsedProjectsBackup {
	projects: ImportedProjectPayload[];
	batches: Record<string, unknown>[];
}

interface ProjectPackageAssetDescriptor {
	id: number;
	sourcePath: string;
	fileName: string;
}

interface ProjectPackageAsset {
	id: number;
	fileName: string;
	size: number;
}

interface ProjectPackageStyleImageDescriptor {
	kind: 'style';
	styleId: 'ayah-container-image';
	sourcePath: string;
	fileName: string;
}

interface ProjectPackageStyleImage {
	kind: 'style';
	styleId: 'ayah-container-image';
	fileName: string;
	size: number;
}

interface ProjectPackageFontDescriptor {
	family: string;
	sourcePath: string;
	fileName: string;
}

interface ProjectPackageFont {
	family: string;
	fileName: string;
	size: number;
}

interface ProjectPackageManifest {
	version: number;
	project: ImportedProjectPayload;
	assets: ProjectPackageAsset[];
	linkedImages?: ProjectPackageStyleImage[];
	fonts?: ProjectPackageFont[];
}

/**
 * Valide la sauvegarde versionnée des projets et des lots.
 * @param {unknown} payload Contenu JSON brut de la sauvegarde.
 * @returns {ParsedProjectsBackup} Collections de projets et de batches à importer.
 */
export function parseProjectsBackup(payload: unknown): ParsedProjectsBackup {
	if (!payload || typeof payload !== 'object') throw new Error('Invalid backup file.');
	const backup = payload as Record<string, unknown>;
	if (backup.version !== 2 || !Array.isArray(backup.projects) || !Array.isArray(backup.batches))
		throw new Error('Unsupported backup format.');
	return {
		projects: backup.projects as ImportedProjectPayload[],
		batches: backup.batches as Record<string, unknown>[]
	};
}

/**
 * Service pour gérer les projets.
 * Gère le stockage privé des projets V4.
 */
export class ProjectService {
	private static projectsFolder: string = 'projects/';
	private static projectsPath?: string;
	private static assetsFolder: string = 'assets/';
	private static detailsLoadConcurrency = 16;
	// La réservation native des médias précède l'entrée de la suppression dans ProjectStore.
	private static readonly deletions = new Map<number, Promise<void>>();
	private static readonly store = new ProjectStore(
		projectFiles(() => this.getProjectsFolderPath()),
		editorCodec
	);

	private static async mapWithConcurrency<T, R>(
		items: T[],
		concurrency: number,
		mapper: (item: T, index: number) => Promise<R>
	): Promise<R[]> {
		if (items.length === 0) return [];

		// Préserve l'ordre final des résultats même si le traitement est parallèle.
		const results: R[] = new Array(items.length);
		let cursor = 0;
		const workerCount = Math.min(concurrency, items.length);

		// Pool de workers asynchrones avec concurrence bornée.
		const workers = Array.from({ length: workerCount }, async () => {
			while (true) {
				const index = cursor++;
				if (index >= items.length) break;
				results[index] = await mapper(items[index], index);
			}
		});

		await Promise.all(workers);
		return results;
	}

	/**
	 * @param {string} fileName Nom du fichier dans le dossier des projets.
	 * @returns {number | null} Identifiant si le nom correspond exactement à un fichier projet.
	 */
	private static projectIdFromFileName(fileName: string): number | null {
		const id = Number(fileName.slice(0, -5));
		return Number.isSafeInteger(id) && fileName === id + '.json' ? id : null;
	}

	/**
	 * @returns {Promise<Set<number>>} Projets connus et fichiers omis lors du chargement des résumés.
	 */
	static async getProjectIdsForBackup(): Promise<Set<number>> {
		// Conserver l'ordre de la bibliothèque et signaler aussi les projets devenus introuvables.
		const ids = new Set(globalState.userProjectsDetails.map((project) => project.id));
		const entries = await readDir(await this.getProjectsFolderPath());
		for (const entry of entries) {
			if (!entry.isFile || !entry.name) continue;
			const id = this.projectIdFromFileName(entry.name);
			if (id !== null) ids.add(id);
		}
		return ids;
	}

	/**
	 * Lit les détails d'un projet à partir d'un fichier.
	 * @param {string} fileName Nom du fichier.
	 * @returns {Promise<ProjectDetail | null>} Résumé des projets valides.
	 */
	private static async readProjectDetailFromFile(fileName: string): Promise<ProjectDetail | null> {
		const projectId = this.projectIdFromFileName(fileName);
		if (projectId === null) return null;
		try {
			const detail = await this.store.detail(projectId);
			return ProjectDetail.fromJSON(detail) as ProjectDetail;
		} catch (error) {
			console.warn(`Impossible de charger le projet ${projectId}:`, error);
			toast.error(`${get(LL).home.projectFileInvalid()} (${fileName})`);
			return null;
		}
	}

	/**
	 * S'assure que le dossier des projets existe
	 */
	static async ensureFolder(folder: string): Promise<string> {
		// Le chemin est stable, mais le répertoire peut être supprimé en cours de session.
		const folderPath =
			folder === this.projectsFolder
				? (this.projectsPath ??= await v4Path(folder))
				: await v4Path(folder);
		if (!(await exists(folderPath))) {
			await mkdir(folderPath, { recursive: true });
		}
		return folderPath;
	}

	static async getProjectsFolderPath(): Promise<string> {
		return this.ensureFolder(this.projectsFolder);
	}

	/**
	 * Crée et sauvegarde un projet vide sans l'ouvrir.
	 * @param {CreateEmptyProjectOptions} options Métadonnées du nouveau projet.
	 * @returns {Promise<Project>} Projet créé et sauvegardé.
	 */
	static async createEmptyProject(options: CreateEmptyProjectOptions): Promise<Project> {
		const [content, projectsPath] = await Promise.all([
			ProjectContent.getDefaultProjectContent(options.kind),
			this.getProjectsFolderPath()
		]);
		const project = new Project(
			new ProjectDetail(
				options.name.trim(),
				(options.kind === 'speech' ? options.speaker : options.reciter)?.trim() ?? '',
				undefined,
				undefined,
				options.batchId ?? null,
				options.batchOrder ?? null,
				options.kind
			),
			content
		);
		applyProjectCreationPreset(
			project.content,
			options.videoDimensions ?? { width: 1920, height: 1080 },
			project.kind
		);
		while (await exists(await join(projectsPath, `${project.detail.id}.json`))) {
			project.detail.id = Utilities.randomId();
		}

		await ProjectService.saveAndIndex(project);
		return project;
	}

	/**
	 * @param {Project} project Projet à sauvegarder.
	 * @returns {Promise<void>} Publication du fichier de la révision demandée.
	 */
	static save(project: Project): Promise<void> {
		const shared = retained(project.detail.id);
		if (shared && shared !== project)
			return Promise.reject(new Error(taskMessages(get(LL).editor).taskLocked()));
		return this.store.save(project);
	}

	/**
	 * Publie le résumé dans la bibliothèque uniquement après l'écriture du document correspondant.
	 * @param {Project} project Projet à enregistrer.
	 * @param {boolean} [updateTimestamp=true] Actualiser la date hors historique.
	 * @returns {Promise<void>} Persistance et actualisation de la bibliothèque.
	 */
	static async saveAndIndex(project: Project, updateTimestamp = true): Promise<void> {
		if (updateTimestamp)
			getProjectSession(project).history.ignore(() => project.detail.updateTimestamp());
		const summary = project.detail.clone();
		await this.save(project);
		this.index(summary);
	}

	/** Publie seulement après relecture du fichier temporaire par le lecteur natif.
	 * @param {number} id Destination réservée. @returns {Promise<void>} Fin de publication. */
	static async publishMigration(id: number): Promise<void> {
		const project = await this.load(id, false, 'migration/staging');
		const target = await join(await this.getProjectsFolderPath(), id + '.json');
		if (await exists(target)) throw Error('Project ID collision');
		await rename(await v4Path('migration', 'staging', id + '.json'), target);
		this.index(project.detail.clone());
	}

	/** @param {ProjectDetail} summary Résumé publié. @returns {void} */
	private static index(summary: ProjectDetail): void {
		const index = globalState.userProjectsDetails.findIndex((p) => p.id === summary.id);
		if (index < 0) globalState.userProjectsDetails.unshift(summary);
		else globalState.userProjectsDetails[index] = summary;
	}

	/**
	 * Applique uniquement le champ demandé à la dernière version persistée.
	 * @param {number} id Projet de la bibliothèque.
	 * @param {LibraryChange} change Action demandée depuis l'accueil.
	 * @returns {Promise<void>} Mise à jour du fichier puis de la bibliothèque.
	 */
	static async updateLibrary(id: number, change: LibraryChange): Promise<void> {
		const active = retained(id) ?? globalState.currentProject;
		if (active?.detail.id === id) {
			const { history } = getProjectSession(active);
			// La modification de la bibliothèque ne fait pas partie du geste en cours.
			if (history.inTransaction) {
				await history.whenIdle(editorSignal(active) ?? new AbortController().signal);
				return this.updateLibrary(id, change);
			}
			// Une saisie terminée après l'ouverture doit partager la révision de l'autosauvegarde.
			if (change === 'toggleStar') active.detail.starred = !active.detail.starred;
			else {
				if ('reciter' in change && active.detail.reciter !== change.reciter)
					active.detail.reciterCalligraphy = null;
				Object.assign(active.detail, change);
			}
			return this.saveAndIndex(active, false);
		}
		const data = await this.store.updateDetail(id, (detail, kind) => {
			if (change === 'toggleStar') detail.starred = !detail.starred;
			else if ('reciter' in change) {
				if (kind === 'recitation' && detail.reciter !== change.reciter)
					detail.reciterCalligraphy = null;
				detail[kind === 'speech' ? 'speaker' : 'reciter'] = change.reciter;
			} else if ('name' in change) detail.name = change.name;
			else detail.status = { status: change.status.status, color: change.status.color };
		});
		this.index(ProjectDetail.fromJSON<ProjectDetail>(data));
	}

	/** @param {Project} project Projet en cours d'ouverture. @returns {boolean} Lecture à renouveler. */
	static needsReload(project: Project): boolean {
		return (
			retained(project.detail.id) !== project &&
			(this.deletions.has(project.detail.id) || this.store.needsReload(project))
		);
	}

	/**
	 * Charge un projet complet depuis le stockage.
	 * @param projectId L'id du projet
	 * @param onlyDetail Si true, ne charge que les détails du projet
	 * @returns Le projet
	 */
	static async load(
		projectId: number,
		onlyDetail: boolean = false,
		customFolder?: string
	): Promise<Project> {
		const shared = !customFolder && !onlyDetail && retained(projectId);
		if (shared) return shared;
		if (!customFolder && this.deletions.has(projectId)) await this.deletions.get(projectId);
		const store = customFolder
			? new ProjectStore(
					projectFiles(() => this.ensureFolder(customFolder)),
					editorCodec
				)
			: this.store;
		if (onlyDetail)
			return new Project(ProjectDetail.fromJSON<ProjectDetail>(await store.detail(projectId)));
		return store.load(projectId);
	}

	/**
	 * Supprime un projet de l'ordinateur.
	 * @param projectId L'id du projet à supprimer
	 * @returns {Promise<void>} Fin de la suppression.
	 */
	static async delete(projectId: number): Promise<void> {
		const pending = this.deletions.get(projectId);
		if (pending) return pending;
		const deletion = this.deleteMany([projectId]);
		this.deletions.set(projectId, deletion);
		try {
			await deletion;
		} finally {
			this.deletions.delete(projectId);
		}
	}

	/**
	 * Vérifie les dossiers de tout le lot avant de supprimer ses fichiers.
	 * @param {number[]} ids Projets à supprimer.
	 * @param {boolean} [sweepQuaCache] Nettoyer le cache après l'ensemble des suppressions.
	 * @param {number} [batchId] Restreindre la suppression aux membres actuels du lot.
	 * @returns {Promise<void>} Fin des suppressions et libération des réservations.
	 */
	static async deleteMany(ids: number[], sweepQuaCache = true, batchId?: number): Promise<void> {
		for (const id of ids) {
			const active = retained(id);
			if (active && !writable(active)) throw new Error(taskMessages(get(LL).editor).taskLocked());
		}
		const paths = await Promise.all(ids.map((id) => this.getAssetFolderForProject(id)));
		let referencedQuaCache = false;
		await withMediaRemoval(paths, async () => {
			const results = await Promise.allSettled(
				ids.map((projectId, i) =>
					this.store.delete(
						projectId,
						async (snapshot) => {
							await deleteThumbnail(projectId).catch(console.warn);
							if (snapshot) referencedQuaCache ||= projectJsonReferencesQuaCache(snapshot);
							globalState.userProjectsDetails = globalState.userProjectsDetails.filter(
								(p) => p.id !== projectId
							);
							if (await exists(paths[i])) await remove(paths[i], { recursive: true });
						},
						batchId === undefined ? undefined : (file) => file.detail.batchId === batchId
					)
				)
			);
			for (const result of results) if (result.status === 'rejected') throw result.reason;
		});
		if (sweepQuaCache && referencedQuaCache) await pruneOrphanedQuaCache();
	}

	/**
	 * Récupère tous les détails des projets existants.
	 * Met à jour la liste des projets de l'utilisateur dans le globalState.
	 */
	static async loadUserProjectsDetails() {
		const before = new Map(globalState.userProjectsDetails.map((p) => [p.id, p]));
		try {
			// Récupère le chemin absolu vers le dossier contenant les projets
			const projectsPath = await v4Path(this.projectsFolder);

			// Vérifie que le dossier existe
			if (!(await exists(projectsPath))) {
				// Si le dossier n'existe pas, c'est que l'utilisateur n'a
				// pas encore créer de projet
				return [];
			}

			// Récupère tout les fichiers projets
			const entries = await readDir(projectsPath);
			const projectFiles = entries
				// Conserve uniquement les fichiers JSON de projet.
				.filter((entry) => entry.isFile && !!entry.name && entry.name.endsWith('.json'))
				.map((entry) => entry.name as string);

			// Charge les détails en parallèle (au lieu d'un await séquentiel par fichier).
			const loaded = await this.mapWithConcurrency(
				projectFiles,
				this.detailsLoadConcurrency,
				(fileName) => this.readProjectDetailFromFile(fileName)
			);
			// Les publications terminées pendant le parcours priment sur les lectures antérieures.
			const byId = new Map<number, ProjectDetail>();
			for (const project of loaded) if (project) byId.set(project.id, project);
			for (const project of globalState.userProjectsDetails) {
				if (before.get(project.id) !== project) byId.set(project.id, project);
				before.delete(project.id);
			}
			for (const removed of before.keys()) byId.delete(removed);
			const projects = [...byId.values()];

			// Trie les projets par date de création décroissante
			projects.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

			globalState.userProjectsDetails = projects;
		} catch (_error) {
			return [];
		}
	}

	/**
	 * Récupère le chemin du dossier des assets téléchargés.
	 * @returns Le chemin du dossier des assets
	 */
	static async getAssetFolderForProject(projectId: number): Promise<string> {
		return await v4Path(this.assetsFolder, projectId.toString());
	}

	/**
	 * Réserve un identifiant sans collision avec un projet ou son dossier de médias.
	 * @returns {Promise<number>} Identifiant disponible.
	 */
	static async freshId(): Promise<number> {
		const projects = await this.getProjectsFolderPath();
		let id = Utilities.randomId();
		while (
			(await exists(await join(projects, id + '.json'))) ||
			(await exists(await this.getAssetFolderForProject(id)))
		) {
			id = Utilities.randomId();
		}
		return id;
	}

	/**
	 * Duplicate a project completely (JSON files and asset folder) with a new ID.
	 * @param projectId The ID of the project to duplicate
	 * @returns The exact duplicated project instance
	 */
	static async duplicate(projectId: number): Promise<Project> {
		if (this.deletions.has(projectId)) await this.deletions.get(projectId);
		return this.store.withFile(projectId, (file) => this.copyProject(file));
	}

	/**
	 * @param {ProjectFile} file Document privé de la copie, lu sous réservation du projet source.
	 * @returns {Promise<Project>} Copie autonome avec ses propres médias.
	 */
	private static async copyProject(file: ProjectFile): Promise<Project> {
		const projectId = file.detail.id;
		const id = await this.freshId();
		Object.assign(file.detail, {
			id,
			batchId: null,
			batchOrder: null,
			name: (file.detail.name + ' (Copy)').slice(0, ProjectDetail.NAME_MAX_LENGTH),
			createdAt: new Date().toISOString(),
			updatedAt: new Date().toISOString()
		});
		const source = await this.getAssetFolderForProject(projectId);
		const destination = await this.getAssetFolderForProject(id);
		const copies = new Map<string, string>();
		try {
			if (await exists(source)) {
				await mkdir(destination, { recursive: true });
				for (const entry of await readDir(source)) {
					if (!entry.isFile) continue;
					const from = await join(source, entry.name);
					const to = await join(destination, entry.name);
					await copyFile(from, to);
					copies.set(from.replaceAll('\\', '/'), to.replaceAll('\\', '/'));
				}
			}
			// Les images de style peuvent aussi référencer un fichier privé.
			const data = JSON.stringify(file, (_, value) =>
				typeof value === 'string' ? (copies.get(value.replaceAll('\\', '/')) ?? value) : value
			);
			const duplicate = decodeProject(JSON.parse(data));
			// La carte lit sa miniature dès son insertion dans la bibliothèque.
			const preview = await v4Path('projects', projectId + '.preview');
			let copied = false;
			if (await exists(preview)) {
				try {
					await copyFile(preview, await v4Path('projects', id + '.preview'));
					copied = true;
				} catch (error) {
					console.warn(error);
				}
			}
			await this.saveAndIndex(duplicate, false);
			if (!copied) scheduleThumbnail(duplicate);
			return duplicate;
		} catch (error) {
			await deleteThumbnail(id).catch(console.warn);
			if (await exists(destination)) await remove(destination, { recursive: true });
			throw error;
		}
	}

	/**
	 * Construit un nom de fichier sûr et unique dans un paquet de projet.
	 * @param {string} fileName Nom original de l'asset.
	 * @param {number} assetId Identifiant de l'asset.
	 * @param {number} index Position de l'asset dans le projet.
	 * @param {string} [prefix='asset'] Préfixe du nom généré.
	 * @returns {string} Nom de fichier utilisable dans le paquet.
	 */
	private static getProjectPackageAssetFileName(
		fileName: string,
		assetId: number,
		index: number,
		prefix: string = 'asset'
	): string {
		const safeFileName =
			fileName
				.replace(/[\\/:*?"<>|]/g, '_')
				.split('')
				.map((character) => (character.charCodeAt(0) <= 31 ? '_' : character))
				.join('')
				.trim() || 'asset';
		return `${prefix}-${assetId}-${index}-${safeFileName}`;
	}

	/**
	 * Extrait les familles de polices importées utilisées dans un projet sérialisé.
	 * @param {unknown} value Données sérialisées du projet.
	 * @returns {Set<string>} Familles `QCImported-...` utilisées par le projet.
	 */
	private static collectProjectPackageFontFamilies(value: unknown): Set<string> {
		const families = new Set<string>();
		const pending: unknown[] = [value];

		while (pending.length > 0) {
			const current = pending.pop();
			if (typeof current === 'string') {
				for (const family of current.match(/\bQCImported-[A-Za-z0-9-]+\b/g) ?? []) {
					families.add(family);
				}
				continue;
			}
			if (Array.isArray(current)) {
				pending.push(...current);
				continue;
			}
			if (current && typeof current === 'object') {
				pending.push(...Object.values(current as Record<string, unknown>));
			}
		}

		return families;
	}

	/**
	 * Recense les fichiers du paquet pour son aperçu et son écriture.
	 * @param {Project} project Projet à empaqueter.
	 * @param {unknown} projectPayload Données sérialisées à parcourir pour les polices.
	 * @returns {Promise<object>} Médias, images de style et polices importées.
	 */
	static async getProjectPackageFiles(
		project: Project,
		projectPayload: unknown = encodeProject(project)
	) {
		const assets: ProjectPackageAssetDescriptor[] = project.content.assets.map((asset, index) => ({
			id: asset.id,
			sourcePath: asset.filePath,
			fileName: this.getProjectPackageAssetFileName(asset.fileName, asset.id, index)
		}));
		const linkedImages: ProjectPackageStyleImageDescriptor[] = [];
		const bannerPath = project.content.videoStyle
			.getStylesOfTarget('global')
			.findStyle('ayah-container-image')?.value;
		if (
			typeof bannerPath === 'string' &&
			bannerPath.trim().length > 0 &&
			(bannerPath.includes('/') || bannerPath.includes('\\'))
		) {
			const sourceFileName = bannerPath.split(/[\\/]/).pop() || 'ayah-container-image';
			linkedImages.push({
				kind: 'style',
				styleId: 'ayah-container-image',
				sourcePath: bannerPath,
				fileName: this.getProjectPackageAssetFileName(sourceFileName, 0, 0, 'style-image')
			});
		}

		const importedFonts = await QPCFontProvider.loadImportedFonts();
		const importedFontsByFamily = new Map(importedFonts.map((font) => [font.family, font]));
		const fonts: ProjectPackageFontDescriptor[] = [];
		for (const family of this.collectProjectPackageFontFamilies(projectPayload)) {
			const font = importedFontsByFamily.get(family);
			if (!font) {
				throw new Error(`The project uses an unavailable imported font: ${family}`);
			}
			const fileName = font.path.split(/[\\/]/).pop();
			if (!fileName) throw new Error(`The imported font has no valid file name: ${family}`);
			fonts.push({ family, sourcePath: font.path, fileName });
		}

		return { assets, linkedImages, fonts };
	}

	/**
	 * Exporte un projet et tous ses assets locaux dans un fichier `.qc`.
	 * @param {Project} project Projet à empaqueter.
	 * @param {string} destination Chemin du fichier `.qc` à créer.
	 * @param {boolean} overwrite Remplacement confirmé.
	 * @returns {Promise<void>} Promesse résolue lorsque le paquet est écrit.
	 */
	static async exportProjectPackage(
		project: Project,
		destination: string,
		overwrite = false
	): Promise<void> {
		const projectPayload = encodeProject(project);
		const { assets, linkedImages, fonts } = await this.getProjectPackageFiles(
			project,
			projectPayload
		);
		await invoke('pack_project_archive', {
			overwrite,
			destination,
			projectJson: JSON.stringify(projectPayload),
			assets,
			linkedImages,
			fonts
		});
	}

	/**
	 * Importe un paquet `.qc`, extrait ses assets et réécrit leurs chemins dans le projet.
	 * @param {string} filePath Chemin du paquet `.qc`.
	 * @returns {Promise<void>} Promesse résolue lorsque le projet est enregistré.
	 */
	static async importProjectPackage(filePath: string): Promise<void> {
		const projectId = await this.freshId();
		const assetsPath = await this.getAssetFolderForProject(projectId);
		const assetsPathExisted = await exists(assetsPath);
		try {
			const packageData = await invoke<ProjectPackageManifest>('unpack_project_archive', {
				source: filePath,
				destination: assetsPath
			});
			const rawProject = readProjectFile(packageData?.project, editorCodec.kind);
			if (
				!rawProject ||
				typeof rawProject !== 'object' ||
				!rawProject.detail ||
				typeof rawProject.detail !== 'object'
			) {
				throw new Error('Invalid project package content.');
			}

			const rawContent = rawProject.content;
			const rawAssets =
				rawContent && typeof rawContent === 'object' && 'assets' in rawContent
					? (rawContent as { assets?: unknown }).assets
					: undefined;
			if (
				!Array.isArray(packageData?.assets) ||
				!Array.isArray(rawAssets) ||
				rawAssets.length !== packageData.assets.length
			) {
				throw new Error('Project package assets do not match the project.');
			}

			const packagedAssets = new Map<number, ProjectPackageAsset>();
			for (const packagedAsset of packageData.assets) {
				if (
					!Number.isFinite(packagedAsset.id) ||
					typeof packagedAsset.fileName !== 'string' ||
					packagedAssets.has(packagedAsset.id)
				) {
					throw new Error('Invalid project package asset manifest.');
				}
				packagedAssets.set(packagedAsset.id, packagedAsset);
			}

			const projectAssetIds = new Set<number>();
			for (const rawAsset of rawAssets) {
				if (
					!rawAsset ||
					typeof rawAsset !== 'object' ||
					typeof rawAsset.id !== 'number' ||
					!Number.isFinite(rawAsset.id) ||
					projectAssetIds.has(rawAsset.id)
				) {
					throw new Error('Invalid project package asset.');
				}
				projectAssetIds.add(rawAsset.id);
				const packagedAsset = packagedAssets.get(rawAsset.id);
				if (!packagedAsset) {
					throw new Error('Project package asset manifest does not match the project.');
				}
				const writableAsset = rawAsset as Record<string, unknown>;
				writableAsset.filePath = await join(assetsPath, packagedAsset.fileName);
				writableAsset.exists = true;
			}
			if (projectAssetIds.size !== packagedAssets.size) {
				throw new Error('Project package asset manifest does not match the project.');
			}

			const styleImages = packageData?.linkedImages;
			if (styleImages !== undefined && (!Array.isArray(styleImages) || styleImages.length > 1)) {
				throw new Error('Invalid project package style image manifest.');
			}
			for (const image of styleImages ?? []) {
				if (
					!image ||
					image.kind !== 'style' ||
					image.styleId !== 'ayah-container-image' ||
					typeof image.fileName !== 'string'
				) {
					throw new Error('Invalid project package style image manifest.');
				}

				const rawVideoStyle =
					rawContent && typeof rawContent === 'object' && 'videoStyle' in rawContent
						? (rawContent as { videoStyle?: unknown }).videoStyle
						: undefined;
				const rawStyleGroups =
					rawVideoStyle && typeof rawVideoStyle === 'object' && 'styles' in rawVideoStyle
						? (rawVideoStyle as { styles?: unknown }).styles
						: undefined;
				const rawGlobalStyleGroup = (Array.isArray(rawStyleGroups) ? rawStyleGroups : []).find(
					(group) =>
						group &&
						typeof group === 'object' &&
						(group as Record<string, unknown>).target === 'global'
				);
				const values = rawGlobalStyleGroup?.values;
				if (values && typeof values === 'object' && typeof values[image.styleId] === 'string') {
					values[image.styleId] = await join(assetsPath, image.fileName);
					continue;
				}
				throw new Error('Project package style image is missing its style.');
			}

			const packagedFonts = packageData?.fonts;
			if (packagedFonts !== undefined && !Array.isArray(packagedFonts)) {
				throw new Error('Invalid project package font manifest.');
			}
			const projectFontFamilies = this.collectProjectPackageFontFamilies(rawProject);
			const packagedFontFamilies = new Set<string>();
			for (const packagedFont of packagedFonts ?? []) {
				if (
					!packagedFont ||
					typeof packagedFont.family !== 'string' ||
					!packagedFont.family.startsWith('QCImported-') ||
					typeof packagedFont.fileName !== 'string' ||
					packagedFont.fileName.length === 0 ||
					packagedFontFamilies.has(packagedFont.family)
				) {
					throw new Error('Invalid project package font manifest.');
				}
				packagedFontFamilies.add(packagedFont.family);
			}
			if (
				packagedFonts !== undefined &&
				(projectFontFamilies.size !== packagedFontFamilies.size ||
					[...projectFontFamilies].some((family) => !packagedFontFamilies.has(family)))
			) {
				throw new Error('Project package font manifest does not match the project.');
			}
			for (const packagedFont of packagedFonts ?? []) {
				await QPCFontProvider.restoreImportedFontFile(
					await join(assetsPath, 'fonts', packagedFont.fileName),
					packagedFont.fileName,
					packagedFont.family
				);
			}

			await this.importStandalone(rawProject, projectId);
		} catch (error) {
			AnalyticsService.diagnose('project', 'import', error);
			if (!assetsPathExisted && (await exists(assetsPath))) {
				await remove(assetsPath, { recursive: true });
			}
			throw error;
		}
	}

	/**
	 * Importe un projet à partir d'un fichier JSON.
	 * @param json Le contenu JSON du projet
	 */
	static async importProject(json: ImportedProjectPayload) {
		await this.importStandalone(json);
	}

	/**
	 * @param {ImportedProjectPayload} json Document individuel, sans manifeste de lot.
	 * @param {number} [id] Identifiant réservé pour les médias du paquet.
	 * @returns {Promise<void>} Projet autonome enregistré et indexé.
	 */
	private static async importStandalone(json: ImportedProjectPayload, id?: number): Promise<void> {
		const projectObject = decodeProject(json);
		Object.assign(projectObject.detail, {
			id: id ?? (await this.freshId()),
			batchId: null,
			batchOrder: null
		});
		await ProjectService.saveAndIndex(projectObject);
		AnalyticsService.trackProjectImported(projectObject.detail.kind);
		scheduleThumbnail(projectObject);
	}

	/**
	 * @param {number} id Projet restauré.
	 * @param {number} batchId Manifeste écrit durant la même restauration.
	 * @param {number} order Position dans ce manifeste.
	 * @returns {Promise<void>} Rattachement après publication du lot.
	 */
	static async attachRestoredProject(id: number, batchId: number, order: number): Promise<void> {
		await this.store.updateDetail(id, (detail) => {
			detail.batchId = batchId;
			detail.batchOrder = order;
		});
	}

	/**
	 * Import projects from a backup.
	 * @param projects The list of projects to import
	 * @returns An object containing the import results
	 */
	static async importProjectsBackup(projects: ImportedProjectPayload[]): Promise<{
		members: Map<number, number>;
		imported: number;
		skipped: number;
		invalid: number;
	}> {
		if (!Array.isArray(projects)) {
			throw new Error('Backup file must contain an array of projects.');
		}

		// Valider la version de toute l'archive avant d'importer ses lots.
		for (const project of projects) readProjectFile(project, editorCodec.kind);
		const projectsPath = await this.ensureFolder(this.projectsFolder);
		const existingEntries = await readDir(projectsPath);
		const existingIds = new Set<number>(
			existingEntries
				.filter((entry) => entry.isFile && !!entry.name && entry.name.endsWith('.json'))
				.map((entry) => Number.parseInt((entry.name as string).replace('.json', ''), 10))
				.filter((id) => Number.isFinite(id))
		);

		let imported = 0;
		let skipped = 0;
		let invalid = 0;
		const members = new Map<number, number>();

		for (const rawProject of projects) {
			const projectId = rawProject?.detail?.id;

			if (typeof projectId !== 'number' || !Number.isFinite(projectId)) {
				invalid++;
				continue;
			}

			if (existingIds.has(projectId)) {
				skipped++;
				continue;
			}

			try {
				const projectObject = decodeProject(rawProject);
				// Un manifeste refusé ou déjà présent ne doit pas masquer le projet restauré.
				const { batchId } = projectObject.detail;
				projectObject.detail.batchId = projectObject.detail.batchOrder = null;
				await this.save(projectObject);
				existingIds.add(projectId);
				if (batchId !== null) members.set(projectId, batchId);
				imported++;
			} catch (error) {
				AnalyticsService.diagnose('backup', 'import', error);
				console.warn(`Failed to import backup project ${projectId}:`, error);
				invalid++;
			}
		}

		return { imported, skipped, invalid, members };
	}
}
