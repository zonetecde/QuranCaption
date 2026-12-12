import { globalState } from '$lib/runes/main.svelte';
import { ProjectService } from '$lib/services/ProjectService';
import { ProjectContent, ProjectDetail, ProjectEditorState } from '.';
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

	/**
	 * Sauvegarde le projet sur l'ordinateur
	 */
	async save(updateUpdateAt: boolean = true): Promise<void> {
		if (updateUpdateAt) this.detail.updateTimestamp();
		await ProjectService.save(this);
		const index = globalState.userProjectsDetails.findIndex((p) => p.id === this.detail.id);
		const summary = this.detail.clone();
		if (index < 0) globalState.userProjectsDetails.unshift(summary);
		else globalState.userProjectsDetails[index] = summary;
	}
}

// Enregistre les classes enfants pour la désérialisation automatique
SerializableBase.registerChildClass(Project, 'detail', ProjectDetail);
SerializableBase.registerChildClass(Project, 'content', ProjectContent);
SerializableBase.registerChildClass(Project, 'projectEditorState', ProjectEditorState);
