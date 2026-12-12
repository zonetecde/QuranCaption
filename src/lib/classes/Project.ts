import { ProjectContent } from './ProjectContent.svelte';
import { ProjectDetail } from './ProjectDetail.svelte';
import { ProjectEditorState } from './ProjectEditorState.svelte';
import { SerializableBase } from './misc/SerializableBase';

export class Project extends SerializableBase {
	readonly kind = 'recitation';
	detail: ProjectDetail;
	content: ProjectContent;
	projectEditorState: ProjectEditorState; // État de l'éditeur de projet

	/**
	 * Crée une nouvelle instance de projet
	 * @param detail Détails du projet
	 * @param content Contenu du projet, par défaut un contenu vide
	 */
	constructor(detail: ProjectDetail, content: ProjectContent = new ProjectContent()) {
		super();
		this.detail = detail;
		this.content = content;
		this.projectEditorState = new ProjectEditorState();
	}
}

// Enregistre les classes enfants pour la désérialisation automatique
SerializableBase.registerChildClass(Project, 'detail', ProjectDetail);
SerializableBase.registerChildClass(Project, 'content', ProjectContent);
SerializableBase.registerChildClass(Project, 'projectEditorState', ProjectEditorState);
