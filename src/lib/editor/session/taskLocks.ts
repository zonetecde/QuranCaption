import { SvelteSet } from 'svelte/reactivity';
import type { Project } from '$lib/classes/project/Project';

export type Reservation = {
	project: Project;
	editions?: readonly string[];
	audio?: boolean;
	blocked: () => void;
};

const reservations = new SvelteSet<Reservation>();
let writing: Project | undefined;

/** @param {number} id Identifiant du projet. @returns {Project | undefined} Document partagé avec le traitement. */
export function retained(id: number) {
	for (const r of reservations) if (r.project.detail.id === id) return r.project;
}

/** @param {Reservation} task Ressources visées. @returns {boolean} Réservation exclusive des écritures. */
export function reserve(task: Reservation) {
	for (const r of reservations) {
		if (r.project.detail.id !== task.project.detail.id) continue;
		if (
			r.project !== task.project ||
			!r.editions ||
			!task.editions ||
			task.editions.some((e) => r.editions!.includes(e))
		) {
			r.blocked();
			return false;
		}
	}
	reservations.add(task);
	return true;
}

/** @param {Reservation} task Traitement terminé. @returns {void} Libère ses ressources. */
export function release(task: Reservation) {
	reservations.delete(task);
}

/** @param {Project} project Projet propriétaire. @param {string} [edition] Piste écrite.
 * @param {boolean} [audio] Modification audio. @param {boolean} [silent] Lecture UI. @returns {boolean} Accès aux ressources réservées. */
export function writable(project: Project, edition?: string, audio = false, silent = false) {
	if (writing === project) return true;
	for (const task of reservations) {
		if (task.project.detail.id !== project.detail.id) continue;
		if (audio ? task.audio : !edition || !task.editions || task.editions.includes(edition)) {
			if (!silent) task.blocked();
			return false;
		}
	}
	return true;
}

/** @param {Project} project Projet destinataire. @param {() => T} apply Transaction synchrone validée.
 * @returns {T} Résultat sans contourner les verrous explicites. */
export function applyTask<T>(project: Project, apply: () => T): T {
	const previous = writing;
	writing = project;
	try {
		return apply();
	} finally {
		writing = previous;
	}
}
