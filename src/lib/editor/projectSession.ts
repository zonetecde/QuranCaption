import type { Project } from '$lib/classes/Project';
import { ProjectSession } from '$lib/core/ProjectSession';

type Document = Pick<Project, 'content' | 'detail' | 'kind'>;
const sessions = new WeakMap<Project, ProjectSession<Document>>();

/**
 * Associe la session à l'instance ouverte, y compris pour deux copies du même fichier.
 * @param {Project} project Projet réactif.
 * @returns {ProjectSession<Document>} Session dont l'éditeur partage les objets métier.
 */
export function getProjectSession(project: Project): ProjectSession<Document> {
	let session = sessions.get(project);
	if (!session) {
		session = new ProjectSession<Document>({
			kind: project.kind,
			detail: project.detail,
			content: project.content
		});
		project.detail = session.document.detail;
		project.content = session.document.content;
		// Une commande peut conserver une référence de piste obtenue avant l'ouverture de l'éditeur.
		// Les clips et leurs dictionnaires restent observés à la demande.
		for (const track of project.content?.timeline?.tracks ?? []) session.history.observe(track);
		// Les plages d'export sont annulables, le zoom et la sélection restent indépendants.
		session.history.observe(project.projectEditorState?.export);
		sessions.set(project, session);
	}
	return session;
}
