import { writable } from './taskLocks';
import { syncTextTrackStyles } from '../styles/textTrackStyles';
import { History, type Synchronous } from '$lib/core/History';
import type { Project } from '$lib/classes/project/Project';
import { ProjectSession } from '$lib/core/ProjectSession';

type Document = Pick<Project, 'content' | 'detail' | 'kind'>;
const owners = new WeakMap<History, Project>();
export type ProjectChange = 'clips' | 'replaced' | 'translation-review' | 'style';
type Editor = {
	lifetime: AbortController;
	onChange: (project: Project, change: ProjectChange) => void;
};
const editors = new WeakMap<Project, Editor>();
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
		let aligningNotes = false;
		session.history.guardInstance = (target) => {
			if (!('clips' in target) || !('locked' in target)) return;
			return (field, replay) => {
				if (
					field === 'clips' &&
					'type' in target &&
					(target.type === 'Subtitle' || target.type === 'Audio') &&
					!writable(project, undefined, target.type === 'Audio')
				)
					return false;
				return (
					!!replay ||
					!('isLocked' in target && typeof target.isLocked === 'function'
						? target.isLocked()
						: target.locked) ||
					(aligningNotes &&
						field === 'clips' &&
						'footnoteEdition' in target &&
						!!target.footnoteEdition) ||
					field === 'locked' ||
					field === 'hidden' ||
					field === 'collapsed' ||
					field === 'name' ||
					field === 'height'
				);
			};
		};
		// Les dictionnaires du clip sont modifiables par édition, indépendamment des autres traductions.
		session.history.guardChild = (parent, key) => {
			if (
				(key !== 'translations' && key !== 'visualMerges' && key !== 'verseNumberStyles') ||
				!('startTime' in parent)
			)
				return;
			return (edition, replay) => {
				const timeline = project.content.timeline;
				const track = timeline.getSubtitleTrack();
				return (
					(key !== 'translations' || writable(project, String(edition))) &&
					(!!replay || (!track.locked && !timeline.translations[String(edition)]?.locked))
				);
			};
		};
		const { history } = session;
		history.beforeCommit = (changes) => {
			syncTextTrackStyles(project, changes, history);
			if (project.kind === 'speech')
				project.content.projectTranslation?.reviewSpeechChanges?.(project, changes);
			if (project.kind === 'recitation') {
				// Seule la conséquence d'une commande déjà autorisée sur le parent traverse le verrou.
				aligningNotes = true;
				try {
					project.content.projectTranslation?.alignNotes?.(project, changes);
				} finally {
					aligningNotes = false;
				}
			}
		};
		owners.set(session.history, project);
		project.detail = session.document.detail;
		project.content = session.document.content;
		// Une commande peut conserver une référence de piste obtenue avant l'ouverture de l'éditeur.
		// Les dictionnaires de traduction et de style restent observés à la demande.
		for (const track of project.content?.timeline?.tracks ?? []) {
			session.history.observe(track);
			for (const clip of track.clips ?? []) session.history.observe(clip);
		}
		session.history.observe(project.content?.projectTranslation);
		session.history.observe(project.content?.videoStyle);
		for (const styles of project.content?.videoStyle?.styles ?? []) session.history.observe(styles);
		// Les plages d'export sont annulables, le zoom et la sélection restent indépendants.
		session.history.observe(project.projectEditorState?.export);
		sessions.set(project, session);
	}
	return session;
}

/**
 * @param {object} instance Piste, clip ou catalogue du document.
 * @returns {Project | undefined} Propriétaire de cette instance, indépendamment du projet affiché.
 */
export function projectOf(instance: object): Project | undefined {
	const history = History.ownerOf(instance);
	return history && owners.get(history);
}

/**
 * Résout les identifiants dans le seul projet cible, même après remplacement d'un clip.
 * @param {Project} project Document du traitement.
 * @param {Iterable<T>} clips Piste courante.
 * @returns {(clip: T) => T | undefined} Recherche excluant les clips d'un autre projet.
 */
export function taskTargets<T extends { id: number }>(project: Project, clips: Iterable<T>) {
	const current = new Map(Array.from(clips, (clip) => [clip.id, clip]));
	return (clip: T) => {
		const owner = projectOf(clip);
		return owner && owner !== project ? undefined : current.get(clip.id);
	};
}

/**
 * Les objets de préparation détachés restent modifiables sans créer de commande dans un autre document.
 * @param {object} instance Instance à modifier.
 * @param {string} label Libellé de l'opération.
 * @param {() => T} mutate Écritures synchrones.
 * @returns {T} Résultat de la commande.
 */
export function editDocument<T>(instance: object, label: string, mutate: Synchronous<T>): T {
	const history = History.ownerOf(instance);
	return history ? history.track(label, mutate) : mutate();
}

/**
 * La fermeture invalide les opérations lancées depuis cette vue, même après réouverture.
 * @param {Project} project Instance quittée.
 * @returns {void}
 */
export function detachEditor(project: Project): void {
	const history = sessions.get(project)?.history;
	if (history) history.onChange = undefined;
	editors.get(project)?.lifetime.abort();
	editors.delete(project);
}

/**
 * Lie la vue à son instance réactive, y compris si Svelte a créé un proxy.
 * @param {Project} project Instance affichée.
 * @param {Editor['onChange']} onChange Observation du document affiché.
 * @returns {void}
 */
export function attachEditor(project: Project, onChange: Editor['onChange']): void {
	editors.set(project, { lifetime: new AbortController(), onChange });
}

/**
 * @param {Project} project Document de départ.
 * @returns {AbortSignal | undefined} Durée de vie de l'ouverture courante, absente pour un document hors écran.
 */
export function editorSignal(project: Project): AbortSignal | undefined {
	return editors.get(project)?.lifetime.signal;
}

/**
 * @param {Project} project Document modifié.
 * @param {ProjectChange} change Nature de la modification.
 * @returns {void} Aucun effet pour un document sans vue.
 */
export function projectChanged(project: Project, change: ProjectChange): void {
	editors.get(project)?.onChange(project, change);
}
