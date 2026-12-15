import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Project } from '$lib/classes/project/Project';
import type { Synchronous } from '$lib/core/History';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { getProjectSession } from '../session/projectSession';

/**
 * Retourne les clips Quran d'un projet explicite.
 * @param {Project} project Projet à inspecter.
 * @returns {SubtitleClip[]} Clips Quran dans l'ordre de la piste.
 */
export function getProjectSubtitleClips(project: Project): SubtitleClip[] {
	if (project.kind !== 'recitation') return [];
	return project.content.timeline
		.getRecitationTrack()
		.clips.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip);
}

/**
 * Écarte tout le lot si une cible appartient à une autre copie ou a quitté la piste.
 * @param {Project} project Projet qui a fourni les candidats.
 * @param {string} label Libellé de la commande.
 * @param {readonly string[]} editions Éditions qui reçoivent le résultat.
 * @param {SubtitleClip[]} targets Segments concernés par le résultat.
 * @param {() => T} apply Application synchrone après validation du résultat.
 * @returns {T} Bilan de la commande.
 */
export function editTranslations<T>(
	project: Project,
	label: string,
	editions: readonly string[],
	targets: SubtitleClip[],
	apply: Synchronous<T>
): T {
	const { history } = getProjectSession(project);
	const clips = new Set(getProjectSubtitleClips(project));
	if (targets.some((clip) => !clips.has(clip))) throw new Error('Stale subtitle selection');
	const { timeline } = project.content;
	if (
		timeline.getSubtitleTrack().locked ||
		editions.some((id) => timeline.translations[id]?.locked)
	)
		throw new Error(get(LL).translations.aiTranslationSourceChanged());
	return history.track<T>(label, apply);
}
