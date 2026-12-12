import { History } from './History';

/** Une session par document, sans dépendance au projet affiché. */
export class ProjectSession<D extends object> {
	readonly history = new History();
	readonly document: D;
	private pending = Promise.resolve();

	/**
	 * @param {D} document Données métier, sans les sélections de l'éditeur.
	 */
	constructor(document: D) {
		this.document = this.history.observe(document);
	}

	/**
	 * Sérialise les écritures dans leur ordre de demande, même après un échec.
	 * @param {string} snapshot Données figées par le codec avant toute attente.
	 * @param {(snapshot: string) => Promise<void>} write Écriture atomique.
	 * @returns {Promise<void>} Résultat de cette seule sauvegarde.
	 */
	save(snapshot: string, write: (snapshot: string) => Promise<void>): Promise<void> {
		const revision = this.history.revision;
		const operation = this.pending.then(async () => {
			await write(snapshot);
			this.history.markSaved(revision);
		});
		this.pending = operation.catch(() => {});
		return operation;
	}
}
