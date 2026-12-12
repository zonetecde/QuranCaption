import { readProjectFile, type ProjectFile } from './document';
import type { ProjectSession } from './ProjectSession';

/** Accès à un répertoire de fichiers V4. L'adaptateur publie chaque écriture atomiquement. */
export interface ProjectFiles {
	exists(id: number): Promise<boolean>;
	read(id: number): Promise<string>;
	write(id: number, snapshot: string): Promise<void>;
	remove(id: number): Promise<void>;
}

/** L'adaptateur de chaque éditeur choisit son modèle et lui associe une session. */
export interface ProjectCodec<P extends object> {
	kind: string | readonly string[];
	encode(project: P): ProjectFile;
	decode(file: ProjectFile): P;
	session(project: P): ProjectSession<object>;
}

type Directory = {
	versions: Map<number, number>;
	pending: Map<number, Promise<void>>;
};

// Les adaptateurs de différents types de projets peuvent partager un même répertoire.
const directories = new WeakMap<ProjectFiles, Directory>();

/** Une file par fichier, partagée par les sessions ouvertes sur ce répertoire. */
export class ProjectStore<P extends object> {
	private readonly directory: Directory;
	private readonly loaded = new WeakMap<
		P,
		{ id: number; version: number; persisted: boolean; kind: string }
	>();

	/**
	 * @param {ProjectFiles} files Lecture et publication des fichiers.
	 * @param {ProjectCodec<P>} codec Adaptateur du modèle de l'éditeur.
	 */
	constructor(
		private readonly files: ProjectFiles,
		private readonly codec: ProjectCodec<P>
	) {
		this.directory = directories.get(files) ?? { versions: new Map(), pending: new Map() };
		directories.set(files, this.directory);
	}

	/**
	 * Réserve immédiatement la place de l'opération, y compris si la précédente échoue.
	 * @param {number} id Identifiant du fichier.
	 * @param {() => Promise<T>} operation Accès exclusif à ce fichier.
	 * @returns {Promise<T>} Résultat de cette opération.
	 */
	private async enqueue<T>(id: number, operation: () => Promise<T>): Promise<T> {
		if (!Number.isSafeInteger(id)) throw new TypeError('Invalid project ID');
		const task = (this.directory.pending.get(id) ?? Promise.resolve()).then(operation);
		const tail = task.then(
			() => {},
			() => {}
		);
		this.directory.pending.set(id, tail);
		try {
			return await task;
		} finally {
			if (this.directory.pending.get(id) === tail) this.directory.pending.delete(id);
		}
	}

	/**
	 * @param {number} id Identifiant attendu dans le fichier.
	 * @returns {Promise<ProjectFile>} Document validé avant hydratation.
	 */
	private async read(id: number): Promise<ProjectFile> {
		const file = readProjectFile(JSON.parse(await this.files.read(id)), this.codec.kind);
		if (file.detail.id !== id) throw new TypeError('Project ID mismatch');
		return file;
	}

	/**
	 * @param {number} id Identifiant du fichier.
	 * @returns {Promise<ProjectFile['detail']>} Résumé sans instancier l'éditeur.
	 */
	detail(id: number): Promise<ProjectFile['detail']> {
		return this.enqueue(id, async () => {
			const { detail, kind } = await this.read(id);
			return { ...detail, kind };
		});
	}

	/**
	 * @param {number} id Identifiant du fichier.
	 * @returns {Promise<P>} Nouvelle instance liée à la révision lue.
	 */
	load(id: number): Promise<P> {
		return this.enqueue(id, async () => {
			const file = await this.read(id);
			const project = this.codec.decode(file);
			this.loaded.set(project, {
				id,
				version: this.directory.versions.get(id) ?? 0,
				kind: file.kind,
				persisted: true
			});
			return project;
		});
	}

	/**
	 * Fige le document et son point de sauvegarde avant toute attente.
	 * @param {P} project Instance ouverte ou projet neuf.
	 * @returns {Promise<void>} Publication de cette révision uniquement.
	 */
	async save(project: P): Promise<void> {
		const { history } = this.codec.session(project);
		if (history.inTransaction)
			throw new Error('Cannot save a project during an active transaction');
		const file = readProjectFile(this.codec.encode(project), this.codec.kind);
		const id = file.detail.id;
		const snapshot = JSON.stringify(file);
		const revision = history.revision;
		const source = this.loaded.get(project) ?? {
			id,
			version: this.directory.versions.get(id) ?? 0,
			kind: file.kind,
			persisted: false
		};
		this.loaded.set(project, source);
		await this.enqueue(id, async () => {
			if (
				id !== source.id ||
				source.kind !== file.kind ||
				source.version !== (this.directory.versions.get(id) ?? 0)
			)
				throw new Error('Stale project revision');
			// Seules les instances chargées ici ou déjà publiées peuvent remplacer le fichier.
			if (!source.persisted && (await this.files.exists(id)))
				throw new Error('Project already exists');
			await this.files.write(id, snapshot);
			source.persisted = true;
			this.directory.versions.set(id, ++source.version);
			history.markSaved(revision);
		});
	}

	/**
	 * Invalide les anciennes sessions dès que le fichier est retiré.
	 * @param {number} id Identifiant du fichier.
	 * @param {(snapshot?: string) => Promise<void>} [cleanup] Nettoyage des ressources associées.
	 * @returns {Promise<void>} Retrait du projet et de ses ressources.
	 */
	delete(id: number, cleanup?: (snapshot?: string) => Promise<void>): Promise<void> {
		return this.enqueue(id, async () => {
			const snapshot = (await this.files.exists(id)) ? await this.files.read(id) : undefined;
			if (snapshot !== undefined) {
				const file = readProjectFile(JSON.parse(snapshot), this.codec.kind);
				if (file.detail.id !== id) throw new TypeError('Project ID mismatch');
				await this.files.remove(id);
			}
			this.directory.versions.set(id, (this.directory.versions.get(id) ?? 0) + 1);
			await cleanup?.(snapshot);
		});
	}
}
