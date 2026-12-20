import { getProjectSession } from '$lib/editor/session/projectSession';
import { ProjectContent } from './ProjectContent.svelte';
import { ProjectDetail } from './ProjectDetail.svelte';
import { ProjectEditorState } from './ProjectEditorState.svelte';
import { SerializableBase } from '../serialization/SerializableBase';

export type ProjectKind = 'recitation' | 'speech';

export class Project extends SerializableBase {
	static override __ignoredProperties = ['kind'] as const;

	/** @returns {ProjectKind} Nature indépendante de la catégorie choisie par l'utilisateur. */
	get kind(): ProjectKind {
		return this.detail.kind;
	}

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
		if (detail?.kind === 'speech')
			this.projectEditorState.translationsEditor.filters = {
				'to translate': true,
				'to review': true,
				'ai translated': true,
				'ai error': true,
				error: true,
				undefined: true,
				'completed by default': true,
				reviewed: true
			};
		// L'hydratation rattache la session une fois le graphe reconstitué.
		if (detail) getProjectSession(this);
	}
}

// Enregistre les classes enfants pour la désérialisation automatique
SerializableBase.registerChildClass(Project, 'detail', ProjectDetail);
SerializableBase.registerChildClass(Project, 'content', ProjectContent);
SerializableBase.registerChildClass(Project, 'projectEditorState', ProjectEditorState);
