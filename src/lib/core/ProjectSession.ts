import { History } from './History';

/** Une session par document, sans dépendance au projet affiché. */
export class ProjectSession<D extends object> {
	readonly history = new History();
	readonly document: D;

	/**
	 * @param {D} document Données métier, sans les sélections de l'éditeur.
	 */
	constructor(document: D) {
		this.document = this.history.observe(document);
	}
}
